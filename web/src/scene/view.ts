import { isHistory } from "../parse.ts";
import * as THREE from "three";
import type { MapControls } from "three/addons/controls/MapControls.js";
import { FIRE_COLUMN_CAP, GIBS_CLOSE_MAX_ZOOM, GIBS_CLOSE_TILES, SATELLITE_VIEW_MAX_ZOOM } from "../config.ts";
import { columnHeightMeters, columnIntensity } from "../map/columns.ts";
import { HEAT_LEVELS, heatLevel } from "../plain.ts";
import type { CameraTarget, LayerFlags, MapViewState } from "../map/adapter.ts";
import { configureFireControls, createFireControls } from "./controls.ts";
import { PHONE_MEDIA } from "../phone.ts";
import { cameraAngles, distanceFromZoom, zoomFromDistance } from "./gesture-math.ts";
import { emptyDem, loadDem, sampleDem, suppressSeaSpecks, type DemGrid } from "./dem.ts";
import { hotspotLabel } from "./hotspot-label.ts";
import { provinceAt, provinceFirePills, provinceLabel } from "./labels.ts";
import { clusterSpots, growRing, type FireEvent, type Spot } from "./events.ts";
import { FireBloom, GLOW_LAYER, OCCLUDER_LAYER, haloMaterial, pickQuality, type SceneQuality } from "./glow.ts";
import { createFireUniforms, flameGeometry, flameMaterial, frontGeometry, frontMaterial, leadingEdge, pathMaterial, smokeGeometry, smokeMaterial } from "./fire.ts";
import {
  LOOK,
  TERRAIN_FRAG,
  TERRAIN_VERT,
  createLookUniforms,
  createSeaMaterial,
  createSky,
  burnTexture,
  heatTexture,
  reliefTexture,
  type LookUniforms,
} from "./look.ts";
import { bakeRelief, rankWeights, splatHeat } from "./relief.ts";
import {
  DEM_EAST,
  DEM_NORTH,
  DEM_SOUTH,
  DEM_WEST,
  easeInOutCubic,
  pointInRing,
  project,
  tileBounds,
  tileUrl,
  tileXY,
  unproject,
} from "./geo.ts";
import { bindScenePointer } from "./pointer.ts";
import { clippedConeMetres } from "../spread/screen.ts";
import { edgeWeight, type OpenEdges } from "./edges.ts";
import type { DemTiles } from "./tiles.ts";

type CloseTerrain = typeof import("./tiles.ts");

/** Base-terrain cut-outs, one per drawn patch. At least the high tier's patch budget. */
const MAX_HOLES = 16;

/** Metres are tiny next to a country-sized map, so ridges are stretched to read. */
const EXAG = 16;
/** Oblique enough that hazy far ridges and a strip of sky frame the land, as in the reference clip. */
const RAISED_PITCH = 58;
/** Flames on the low tier; every other spot still gets its glow. */
const LOW_FLAME_CAP = 400;

export type SceneDetail = "low" | "high";

export type SceneOptions = {
  imageryTemplate: string;
  imageryMaxZoom: number;
  terrainTemplate: string | null;
  terrainMaxZoom: number;
  detail: SceneDetail;
  reducedMotion: boolean;
};

type Cam = { lon: number; lat: number; zoom: number; pitch: number; bearing: number };

/** `arc` lifts the camera mid-flight by that many zoom levels, so a long hop reads as travel. */
type Flight = { from: Cam; to: Cam; start: number; duration: number; arc?: number; intro?: boolean };

type TileRect = { west: number; east: number; north: number; south: number };

type Patch = {
  key: string;
  z: number;
  x: number;
  y: number;
  mesh: THREE.Mesh;
  bounds: TileRect;
  seg: number;
  /** Ground metres per vertex, rows north to south: what marks and lines drape on. */
  metres: Float32Array;
  /** Open edges and which elevation tiles had settled when the heights were last set. */
  shape: string;
  relief: boolean;
};

type ColumnSpot = {
  lon: number;
  lat: number;
  frp: number | null;
  frpMax: number | null;
  count: number;
  provinceCode: string;
  id?: string;
  verified?: boolean;
};

const EMPTY_LAYERS: LayerFlags = {
  imagery: true,
  burn: true,
  progression: true,
  front: true,
  contours: true,
  labels: true,
  hotspots: true,
  provinces: true,
};

export class FireScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly scene = new THREE.Scene();
  private readonly terrain = new THREE.Group();
  private readonly fireRoot = new THREE.Group();
  private readonly materials: THREE.ShaderMaterial[] = [];
  private readonly pills: HTMLDivElement;
  private base: THREE.Mesh | null = null;
  private patches = new Map<string, Patch>();
  private columnMesh: THREE.InstancedMesh | null = null;
  private haloMesh: THREE.InstancedMesh | null = null;
  private smokeMesh: THREE.InstancedMesh | null = null;
  private smokeFires: number[] = [];
  /** Kept across rebuilds: disposing the last user of a program deletes it, and every selection would recompile. */
  private readonly fire = createFireUniforms();
  private readonly markMaterials = {
    flame: flameMaterial(this.fire),
    flameOver: flameMaterial(this.fire, true),
    halo: haloMaterial(),
    haloOver: haloMaterial(true),
    smoke: smokeMaterial(this.fire),
    front: frontMaterial(this.fire),
    frontOver: frontMaterial(this.fire, true),
    path: pathMaterial(this.fire),
  };
  /** Island outlines are rebuilt on most moving frames; the materials stay so the program is not recompiled each time. */
  private readonly ribbonMaterials = { light: ribbonMaterial(0xf7fbff), dark: ribbonMaterial(0x1c1917) };
  private glowing = false;
  private readonly look: LookUniforms = createLookUniforms();
  private readonly burnCanvas = document.createElement("canvas");
  private readonly sky = createSky();
  private readonly quality: SceneQuality;
  private readonly software: boolean;
  private bloom: FireBloom | null = null;
  private degradeStep = 0;
  private frameTimes: number[] = [];
  private lastTick = 0;
  private introDone = false;
  private heatData: Uint8Array | null = null;
  /** Every shown spot or bin gets a glow; the hottest, up to the tier's cap, also get a flame. */
  private markSpots: ColumnSpot[] = [];
  private markRank: number[] = [];
  private flameOf: number[] = [];
  private readonly discDummy = new THREE.Object3D();
  private readonly discColor = new THREE.Color();
  private readonly labelPoint = new THREE.Vector3();
  private islandRings: number[][][] = [];
  private ribbonZoom = Number.NaN;
  private sea: THREE.Mesh | null = null;
  private columnSpots: ColumnSpot[] = [];
  private readonly images = new Map<string, Promise<ImageBitmap | null>>();
  private readonly openIslandLabels = new Set<string>();
  private grid: DemGrid = emptyDem();
  private view: MapViewState | null = null;
  private cam: Cam = { lon: 107.6, lat: 15.8, zoom: 4.62, pitch: RAISED_PITCH, bearing: -16 };
  private flight: Flight | null = null;
  private flatten = 1;
  private flattenFrom = 1;
  private flattenGoal = 1;
  private flattenStart = 0;
  private events: FireEvent[] = [];
  private selectProvince: (code: string) => void = () => {};
  private selectFire: (fire: { lon: number; lat: number; provinceCode: string; id?: string }) => void = () => {};
  private raf = 0;
  /** Flames, smoke and the front flicker on their own throttled loop that repaints without counting as a settled frame. */
  private animRaf = 0;
  private animLast = 0;
  private frames = 0;
  private disposed = false;
  private clock = 0;
  private patchTimer = 0;
  /** The regional mosaic on screen, and the one being fetched. */
  private mid: { key: string; z: number; x0: number; y0: number; n: number } | null = null;
  private midLoading = "";
  private midFade = { from: 0, goal: 0, start: 0 };
  private readonly atlasZ: number;
  private readonly stride: number;
  private readonly maxPatches: number;
  private readonly patchSeg: number;
  /** Imagery for close patches: 30 m Landsat on GIBS, else the configured basemap. */
  private readonly closeImagery: { template: string; maxZoom: number };
  /** Copernicus elevation tiles for close patches, when the site hosts them. */
  private readonly closeDem: string | null;
  private close: CloseTerrain | null = null;
  private closeLoading = false;
  private dem: DemTiles | null = null;
  private patchesDirty = false;
  private patchesShown = false;
  private patchesShownKey = "";
  private groundTimer = 0;
  /** Keeps "3 giờ trước" on the pills true while the map sits idle. */
  private readonly labelClock = window.setInterval(() => {
    if (!this.disposed) this.syncLabels();
  }, 60_000);
  /** The spread overlay repaints after the scene frame, so labels move again once its caption lands. */
  private readonly captionWatch = new MutationObserver((records) => {
    if (records.some(touchesCaption)) this.scheduleLabels();
  });
  private labelRaf = 0;
  private atlas: THREE.Texture | null = null;
  private baseMetres: Float32Array | null = null;
  private baseCols = 0;
  private baseRows = 0;
  private readonly onClick: (event: MouseEvent) => void;
  private readonly onResize = () => this.resize();
  private readonly onPointerDown = (event: PointerEvent) => {
    this.pointerDown = { x: event.clientX, y: event.clientY };
    // A finger down stops the fly-in where it is, so a pinch that has not moved yet holds the zoom.
    if (!this.phoneQuery.matches || !this.flight) return;
    this.flight = null;
    this.needsSync = true;
    this.settleControls();
  };
  private controls: MapControls | null = null;
  private interacting = false;
  private aligning = false;
  private dragged = false;
  private pointerDown: { x: number; y: number } | null = null;
  private needsSync = false;
  private readonly phoneQuery = window.matchMedia(PHONE_MEDIA);
  private readonly onPhoneChange = () => {
    this.syncGestureMode();
    this.needsSync = true;
    this.requestDraw();
  };
  private unbindPointer: (() => void) | null = null;
  private skipClick = false;
  private readyResolve = () => {};
  private readonly readyPromise: Promise<void>;

  constructor(
    private readonly container: HTMLElement,
    private readonly options: SceneOptions,
  ) {
    this.readyPromise = new Promise<void>((resolve) => {
      this.readyResolve = resolve;
    });
    const software = softwareRenderer();
    this.software = software;
    this.quality = pickQuality(options.detail, software);
    this.burnCanvas.width = this.burnCanvas.height = this.quality.heatSize * 2;
    this.look.uBurn.value.dispose();
    this.look.uBurn.value = burnTexture(this.burnCanvas);
    this.atlasZ = atlasZoom(options.imageryMaxZoom);
    this.stride = options.detail === "low" ? 3 : software ? 2 : 1;
    this.maxPatches = options.detail === "low" || software ? 9 : MAX_HOLES;
    this.patchSeg = options.detail === "low" || software ? 32 : 64;
    this.closeImagery = options.imageryTemplate.includes("gibs.earthdata.nasa.gov")
      ? { template: GIBS_CLOSE_TILES, maxZoom: GIBS_CLOSE_MAX_ZOOM }
      : { template: options.imageryTemplate, maxZoom: options.imageryMaxZoom };
    const terrain = options.terrainTemplate;
    this.closeDem = terrain && (terrain.startsWith("/tiles/terrain/") || /copernicus|glo-30|cop-dem/i.test(terrain)) ? terrain : null;
    this.renderer = new THREE.WebGLRenderer({
      antialias: options.detail === "high" && !software,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setPixelRatio(this.quality.pixelRatio);
    this.renderer.setClearColor(displayColor(0x1c4a66), 1);
    this.camera = new THREE.PerspectiveCamera(38, 1, 40, 8_000_000);
    if (this.quality.bloom) this.bloom = new FireBloom(this.renderer, this.quality.bloomScale, this.quality.bloomPasses);
    this.look.uDetail.value.anisotropy = this.software ? 1 : Math.min(this.renderer.capabilities.getMaxAnisotropy(), 4);
    container.dataset.quality = this.quality.tier;
    this.container.appendChild(this.renderer.domElement);
    this.pills = document.createElement("div");
    this.pills.className = "pills";
    this.container.appendChild(this.pills);
    this.captionWatch.observe(this.container, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
    this.sky.visible = false;
    this.scene.add(this.sky, this.terrain, this.fireRoot);
    this.flatten = 1;
    this.terrain.scale.y = 1;
    this.resize();
    this.applyCam(this.cam);
    this.installControls();
    this.phoneQuery.addEventListener("change", this.onPhoneChange);
    this.markFrame(23.5);
    this.onClick = (event) => this.pick(event);
    this.container.addEventListener("click", this.onClick);
    this.container.addEventListener("pointerdown", this.onPointerDown, true);
    this.unbindPointer = bindScenePointer({
      element: this.container,
      dom: this.renderer.domElement,
      camera: this.camera,
      enabled: () => !this.phoneQuery.matches,
      isFlat: () => Boolean(this.view?.flat) || this.flattenGoal === 0,
      getCam: () => this.cam,
      setCam: (cam) => {
        this.cam = cam;
        this.applyCam(this.cam);
      },
      cancelFlight: () => {
        this.flight = null;
        this.introDone = true;
      },
      redraw: () => this.requestDraw(),
      onDrag: () => {
        this.skipClick = true;
      },
      maxZoom: () => (this.view?.mode === "satellite" ? SATELLITE_VIEW_MAX_ZOOM : 12),
    });
    window.addEventListener("resize", this.onResize);
    void this.boot();
    this.requestDraw();
    void document.fonts?.ready.then(() => {
      if (!this.disposed) this.requestDraw();
    });
  }

  whenReady(): Promise<void> {
    return this.readyPromise;
  }

  hasRelief(): boolean {
    return true;
  }

  setReducedMotion(reduced: boolean): void {
    this.options.reducedMotion = reduced;
    if (reduced) this.fire.uTime.value = 0;
    this.requestDraw();
  }

  onSelectProvince(handler: (code: string) => void): void {
    this.selectProvince = handler;
  }

  onSelectFire(handler: (fire: { lon: number; lat: number; provinceCode: string; id?: string }) => void): void {
    this.selectFire = handler;
  }

  setState(state: MapViewState): void {
    const first = this.view == null;
    const flatChanged = this.view != null && this.view.flat !== state.flat;
    this.view = state;
    this.container.dataset.mode = state.mode;
    this.flattenGoal = state.flat ? 0 : 1;
    if (first) {
      this.flatten = this.flattenGoal;
      this.flattenFrom = this.flattenGoal;
      this.cam.pitch = state.flat ? 0 : RAISED_PITCH;
      this.applyCam(this.cam);
    } else if (flatChanged) {
      this.flattenFrom = this.flatten;
      this.flattenStart = performance.now();
      // Interrupting the fly-in (or any flight) still lands where that flight was going.
      const goal = this.flight?.to ?? this.cam;
      this.flight = {
        from: { ...this.cam },
        to: { ...goal, pitch: state.flat ? 0 : RAISED_PITCH, bearing: this.options.reducedMotion ? 0 : goal.bearing },
        start: performance.now(),
        duration: this.options.reducedMotion ? 0 : 1100,
      };
    }
    this.events = clusterSpots(toSpots(state)).sort((a, b) => b.frpMax - a.frpMax);
    this.syncColumns();
    this.syncOverlays();
    this.syncProvinceLines();
    this.styleTerrain();
    this.settleControls();
    this.requestDraw();
  }

  flyTo(target: CameraTarget): void {
    document.documentElement.dataset.camera = this.options.reducedMotion ? "jump" : "fly";
    const next: Cam = {
      lon: target.center[0],
      lat: target.center[1],
      zoom: target.zoom,
      pitch: this.view?.flat ? 0 : RAISED_PITCH,
      bearing: this.options.reducedMotion ? 0 : -18,
    };
    this.introDone = true;
    const hop = Math.hypot((next.lon - this.cam.lon) * Math.cos((next.lat * Math.PI) / 180), next.lat - this.cam.lat);
    this.flight = {
      from: { ...this.cam },
      to: next,
      start: performance.now(),
      duration: this.options.reducedMotion ? 0 : 1500 + Math.min(900, hop * 140),
      arc: Math.min(1.3, hop / 3.5),
    };
    if (this.options.reducedMotion) this.stepFlight(performance.now());
    this.warmTiles(next);
    this.settleControls();
    this.requestDraw();
  }

  resize(): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(width, height, false);
    this.bloom?.setSize(this.renderer.domElement.width, this.renderer.domElement.height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.requestDraw();
  }

  destroy(): void {
    this.disposed = true;
    clearTimeout(this.groundTimer);
    clearInterval(this.labelClock);
    this.captionWatch.disconnect();
    cancelAnimationFrame(this.labelRaf);
    cancelAnimationFrame(this.raf);
    this.phoneQuery.removeEventListener("change", this.onPhoneChange);
    this.controls?.dispose();
    this.controls = null;
    cancelAnimationFrame(this.animRaf);
    this.container.removeEventListener("click", this.onClick);
    this.container.removeEventListener("pointerdown", this.onPointerDown, true);
    this.unbindPointer?.();
    this.unbindPointer = null;
    window.removeEventListener("resize", this.onResize);
    this.pills.remove();
    this.bloom?.dispose();
    for (const material of [...Object.values(this.markMaterials), ...Object.values(this.ribbonMaterials)]) material.dispose();
    this.look.uRelief.value.dispose();
    this.look.uHeat.value.dispose();
    this.look.uBurn.value.dispose();
    this.look.uDetail.value.dispose();
    this.look.uMid.value.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      mesh.geometry?.dispose();
      const material = mesh.material;
      if (Array.isArray(material)) material.forEach((item) => item.dispose());
      else material?.dispose();
    });
  }

  private async boot(): Promise<void> {
    try {
      this.grid = await loadDem();
      suppressSeaSpecks(this.grid);
    } catch (error) {
      console.warn(error);
    }
    if (this.disposed) return;
    // Tiles first: the bake below is synchronous, and the atlas only resolves after buildBase has run.
    const atlas = this.loadAtlas();
    this.bakeRelief();
    this.buildBase();
    this.container.dataset.relief = "ready";
    this.syncColumns();
    this.syncOverlays();
    this.syncProvinceLines();
    this.readyResolve();
    if (!tourIsOpen()) this.playIntro();
    this.requestDraw();
    await atlas;
  }

  private bakeRelief(): void {
    if (this.grid.width < 8) return;
    const bake = bakeRelief(this.grid, this.quality.reliefScale);
    this.look.uRelief.value.dispose();
    this.look.uRelief.value = reliefTexture(bake.data, bake.width, bake.height);
    this.look.uReliefSize.value.set(bake.width, bake.height);
    this.look.uBounds.value.set(this.grid.west, this.grid.east, this.grid.south, this.grid.north);
    this.look.uHasRelief.value = 1;
  }

  /**
   * Fly in from a low, wide angle to the raised overview. Only on first paint of the raised
   * satellite view, never after the user or the app has moved the camera.
   */
  playIntro(): void {
    if (this.introDone) return;
    this.introDone = true;
    const view = this.view;
    if (this.options.reducedMotion || !view || view.flat || view.mode === "artistic" || this.flight) return;
    const to = { ...this.cam };
    const from: Cam = { lon: to.lon + 0.9, lat: to.lat - 3.1, zoom: to.zoom - 0.75, pitch: 22, bearing: to.bearing - 38 };
    this.cam = { ...from };
    this.applyCam(this.cam);
    this.flight = { from, to, start: performance.now(), duration: 2800, intro: true };
    this.requestDraw();
  }

  private buildBase(): void {
    const grid = this.grid;
    const step = this.stride;
    const cols = Math.floor((grid.width - 1) / step);
    const rows = Math.floor((grid.height - 1) / step);
    const positions = new Float32Array((cols + 1) * (rows + 1) * 3);
    const normals = new Float32Array(positions.length);
    const uvs = new Float32Array((cols + 1) * (rows + 1) * 2);
    const elev = new Float32Array((cols + 1) * (rows + 1));
    const rim = new Float32Array((cols + 1) * (rows + 1));
    const index: number[] = [];
    const vert = (c: number, r: number) => r * (cols + 1) + c;
    for (let r = 0; r <= rows; r += 1) {
      for (let c = 0; c <= cols; c += 1) {
        const gx = Math.min(grid.width - 1, c * step);
        const gy = Math.min(grid.height - 1, r * step);
        const lon = grid.west + (gx / (grid.width - 1)) * (grid.east - grid.west);
        const lat = grid.north - (gy / (grid.height - 1)) * (grid.north - grid.south);
        const metres = smoothLand(grid, gx, gy);
        const p = project(lon, lat, metres * EXAG);
        const i = vert(c, r);
        positions[i * 3] = p.x;
        positions[i * 3 + 1] = p.y;
        positions[i * 3 + 2] = p.z;
        elev[i] = metres;
        const edge = Math.min(c / cols, (cols - c) / cols, r / rows, (rows - r) / rows);
        rim[i] = Math.min(1, edge / 0.06);
        const uv = atlasUv(lon, lat, this.atlasZ);
        uvs[i * 2] = uv.u;
        uvs[i * 2 + 1] = uv.v;
      }
    }
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const a = vert(c, r);
        const b = vert(c + 1, r);
        const d = vert(c, r + 1);
        const e = vert(c + 1, r + 1);
        index.push(a, d, b, b, d, e);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geometry.setAttribute("elev", new THREE.BufferAttribute(elev, 1));
    geometry.setAttribute("rim", new THREE.BufferAttribute(rim, 1));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, this.terrainMaterial("base"));
    mesh.frustumCulled = false;
    mesh.layers.enable(OCCLUDER_LAYER);
    this.base = mesh;
    this.baseMetres = elev;
    this.baseCols = cols;
    this.baseRows = rows;
    this.terrain.add(mesh);
    const sea = new THREE.Mesh(seaFrame(grid), createSeaMaterial(this.look));
    sea.position.y = -30;
    sea.frustumCulled = false;
    // After the terrain, so the ground it hides is never shaded. 30 m under the coast is below depth
    // precision at country scale, so a polygon offset keeps it behind instead.
    sea.renderOrder = 50;
    const seaMaterial = sea.material as THREE.Material;
    seaMaterial.polygonOffset = true;
    seaMaterial.polygonOffsetFactor = 4;
    seaMaterial.polygonOffsetUnits = 4;
    this.sea = sea;
    this.scene.add(sea);
  }

  private terrainMaterial(kind: "base" | "patch"): THREE.ShaderMaterial {
    // Phones skip the unsharp pass and the second grain octave: two fewer texture reads per pixel.
    const defines: Record<string, number> = this.quality.tier === "low" ? { TERRAIN_LOW: 1 } : {};
    const extra: Record<string, THREE.IUniform> = {};
    if (kind === "base") {
      defines.TERRAIN_HOLES = MAX_HOLES;
      extra.uHoles = { value: Array.from({ length: MAX_HOLES }, () => new THREE.Vector4()) };
      extra.uHoleCount = { value: 0 };
    } else {
      defines.TERRAIN_PATCH = 1;
      extra.uPatchRelief = { value: WHITE };
      extra.uPatchHasRelief = { value: 0 };
      extra.uAtlas = { value: this.atlas ?? WHITE };
      extra.uPatchFade = { value: 0 };
    }
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...this.look,
        uMap: { value: WHITE },
        uImagery: { value: 0 },
        uArtistic: { value: this.view?.mode === "artistic" ? 1 : 0 },
        uContours: { value: this.view?.layers.contours === false ? 0 : 1 },
        uTopo: { value: this.view?.mode === "artistic" ? 1 : 0 },
        uFlatten: { value: this.flatten },
        ...extra,
      },
      vertexShader: TERRAIN_VERT,
      fragmentShader: TERRAIN_FRAG,
      defines,
    });
    material.toneMapped = false;
    material.userData.photo = false;
    this.materials.push(material);
    return material;
  }

  private async loadAtlas(): Promise<void> {
    const zoom = this.atlasZ;
    const nw = tileXY(DEM_WEST, DEM_NORTH, zoom);
    const se = tileXY(DEM_EAST, DEM_SOUTH, zoom);
    const width = (se.x - nw.x + 1) * 256;
    const height = (se.y - nw.y + 1) * 256;
    if (width < 16 || height < 16 || width > 4096) {
      this.container.dataset.imagery = "ready";
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    // CPU-backed: uploading a GPU canvas this size to WebGL forces a pixel readback that can stall a frame for 300+ ms.
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      this.container.dataset.imagery = "ready";
      return;
    }
    ctx.fillStyle = "#1c4a66";
    ctx.fillRect(0, 0, width, height);
    const jobs: Promise<void>[] = [];
    for (let y = nw.y; y <= se.y; y += 1) {
      for (let x = nw.x; x <= se.x; x += 1) {
        const url = tileUrl(this.options.imageryTemplate, zoom, x, y);
        jobs.push(
          loadImage(url)
            .then((img) => {
              ctx.drawImage(img, (x - nw.x) * 256, (y - nw.y) * 256, 256, 256);
            })
            .catch(() => undefined),
        );
      }
    }
    await Promise.all(jobs);
    await this.betweenMoves();
    if (this.disposed || !this.base) return;
    const texture = new THREE.CanvasTexture(canvas);
    // atlasUv puts v = 0 at the northern edge, the canvas's top row. The patches' ImageBitmaps are not flipped either.
    texture.flipY = false;
    texture.colorSpace = THREE.NoColorSpace;
    this.sharpen(texture);
    texture.needsUpdate = true;
    this.atlas = texture;
    for (const patch of this.patches.values()) (patch.mesh.material as THREE.ShaderMaterial).uniforms.uAtlas.value = texture;
    const material = this.base.material as THREE.ShaderMaterial;
    material.userData.photo = true;
    material.uniforms.uMap.value = texture;
    material.uniforms.uImagery.value = this.view?.layers.imagery === false ? 0 : 1;
    this.container.dataset.imagery = "ready";
    this.requestDraw();
  }

  /**
   * The atlas upload can hold the GPU for a few hundred ms on weak devices. Keep it out of
   * camera moves, except the fly-in, which should not play over bare terrain.
   */
  private async betweenMoves(): Promise<void> {
    const moving = () => (this.flight && !this.flight.intro) || Math.abs(this.flatten - this.flattenGoal) > 0.001;
    while (!this.disposed && moving()) await new Promise((resolve) => setTimeout(resolve, 100));
  }

  /**
   * The raised camera sees most of the map at a grazing angle, where plain bilinear sampling
   * smears the imagery. Mipmaps plus anisotropic filtering keep the far slopes crisp.
   * Software GL pays twice per read for trilinear filtering, so it keeps plain bilinear.
   */
  private sharpen(texture: THREE.Texture): void {
    if (this.software) {
      texture.generateMipmaps = false;
      texture.minFilter = THREE.LinearFilter;
      return;
    }
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = Math.min(this.renderer.capabilities.getMaxAnisotropy(), this.options.detail === "low" ? 4 : 8);
  }

  private styleTerrain(): void {
    const artistic = this.view?.mode === "artistic" ? 1 : 0;
    const contours = this.view?.layers.contours === false ? 0 : 1;
    const imagery = this.view?.layers.imagery === false ? 0 : 1;
    for (const material of this.materials) {
      material.uniforms.uArtistic.value = artistic;
      material.uniforms.uContours.value = contours;
      material.uniforms.uFlatten.value = this.flatten;
      if (material.uniforms.uTopo) material.uniforms.uTopo.value = artistic;
      if (imagery === 0) material.uniforms.uImagery.value = 0;
      else if (material.userData.photo) material.uniforms.uImagery.value = 1;
    }
    const pale = this.view?.mode === "artistic";
    this.renderer.setClearColor(displayColor(pale ? LOOK.seaPale : LOOK.haze), 1);
    const seaMaterial = this.sea?.material;
    if (seaMaterial instanceof THREE.ShaderMaterial) seaMaterial.uniforms.uPale.value = pale ? 1 : 0;
    this.sky.visible = !pale;
    const raised = pale ? 0 : Math.min(1, Math.max(0, this.flatten));
    const distance = 1_520_000 * 2 ** (5 - this.cam.zoom);
    this.look.uFog.value.set(distance * 2.2, distance * 7);
    this.look.uFogMax.value = 0.42 * raised;
    // Ground light and scars are baked into country-wide textures a few kilometres a texel. Up close
    // one texel spans tens of pixels and the soft splats turn into flat polygons, so they hand over
    // to the screen-sized glows and the fire front.
    this.look.uHeatGlow.value = this.glowing ? raised * (1 - smoothstep01((this.cam.zoom - 7) / 1.5)) : 0;
    this.look.uBurnMix.value = Math.min(1, Math.max(0, this.flatten)) * (1 - smoothstep01((this.cam.zoom - 8) / 1.5));
  }

  private syncColumns(): void {
    const show = this.view?.layers.hotspots !== false;
    const spots = show ? columnSpots(this.view) : [];
    this.disposeInstances(this.columnMesh);
    this.columnMesh = null;
    this.disposeInstances(this.haloMesh);
    this.haloMesh = null;
    this.disposeInstances(this.smokeMesh);
    this.smokeMesh = null;
    const glowing = this.glowMode();
    this.glowing = glowing && spots.length > 0;
    this.markSpots = spots;
    this.markRank = rankWeights(spots.map((spot) => columnIntensity({ frp: spot.frp, frpMax: spot.frpMax, count: spot.count }) ?? 0));
    // Heat bins are a regular grid of cells, not fires: a flame on every one reads as a lattice and
    // the glows fuse along the rows, so only the hottest third burn and the rest glow.
    const tierCap = this.quality.tier === "low" ? LOW_FLAME_CAP : FIRE_COLUMN_CAP;
    const cap = this.view?.heat?.length ? Math.min(tierCap, Math.ceil(spots.length / 3)) : tierCap;
    this.flameOf =
      spots.length <= cap
        ? spots.map((_, index) => index)
        : this.markRank
            .map((rank, index) => ({ rank, index }))
            .sort((a, b) => b.rank - a.rank)
            .slice(0, cap)
            .map((item) => item.index)
            .sort((a, b) => a - b);
    const history = isHistory(this.view?.preset);
    if (history) {
      for (let index = 0; index < spots.length; index += 1) {
        if (spots[index]?.verified && !this.flameOf.includes(index)) this.flameOf.push(index);
      }
      this.flameOf.sort((a, b) => a - b);
    }
    this.columnSpots = this.flameOf.map((index) => spots[index]);
    // A grid cell aggregates detections. Do not paint a burn scar at its centre.
    this.splatGround(glowing && !this.view?.heat?.length ? spots : []);
    this.container.dataset.flames = String(this.flameOf.length);
    this.container.dataset.embers = String(spots.length);
    if (!spots.length) return;
    const flames = new THREE.InstancedMesh(flameGeometry(), glowing ? this.markMaterials.flame : this.markMaterials.flameOver, this.flameOf.length);
    flames.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    flames.frustumCulled = false;
    flames.renderOrder = 6;
    const halo = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2), glowing ? this.markMaterials.halo : this.markMaterials.haloOver, spots.length);
    halo.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    halo.frustumCulled = false;
    // Added light can go on top of the flames; painted glow has to go under them.
    halo.renderOrder = glowing ? 7 : 4;
    if (glowing) {
      flames.layers.enable(GLOW_LAYER);
      halo.layers.enable(GLOW_LAYER);
    }
    this.fireRoot.add(halo, flames);
    this.columnMesh = flames;
    this.haloMesh = halo;
    this.smokeMesh = this.makeSmoke();
    this.placeColumns();
  }

  /** Smoke rises from the hottest fires, three puffs each, so it reads as fire without muddying the map. */
  private makeSmoke(): THREE.InstancedMesh | null {
    const limit = this.quality.tier === "low" ? 48 : 120;
    this.smokeFires = this.flameOf
      .map((index) => ({ rank: this.markRank[index] ?? 0, index }))
      .sort((a, b) => b.rank - a.rank)
      .slice(0, limit)
      .map((item) => item.index);
    if (!this.smokeFires.length) return null;
    const mesh = new THREE.InstancedMesh(smokeGeometry(), this.markMaterials.smoke, this.smokeFires.length * 3);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    const seed = new THREE.Color();
    this.smokeFires.forEach((fire, i) => {
      const heat = this.markRank[fire] ?? 0.5;
      for (let puff = 0; puff < 3; puff += 1) {
        seed.setRGB(((fire * 0.618) % 1 + puff / 3) % 1, heat, 0, THREE.LinearSRGBColorSpace);
        mesh.setColorAt(i * 3 + puff, seed);
      }
    });
    this.fireRoot.add(mesh);
    return mesh;
  }

  /**
   * Vertical scale of the relief. EXAG reads well for the whole country, but the DEM is about
   * 5 km a sample, so at province zoom the same stretch turns ridges into spikes. Closer still,
   * patches carry 30 m relief, which still needs several times true height to read as hills
   * under the tilted camera.
   */
  private lift(zoom = this.cam.zoom): number {
    const t = Math.min(1, Math.max(0, (zoom - 6) / 3));
    const c = Math.min(1, Math.max(0, (zoom - 8.5) / 1.5));
    return this.flatten * (1 - 0.4 * t * t * (3 - 2 * t)) * (1 - 0.3 * c * c * (3 - 2 * c));
  }

  /** Satellite imagery: fire marks add light, and the raised view adds ground light and bloom. The pale drawn map paints them over instead. */
  private glowMode(): boolean {
    const state = this.view;
    return Boolean(state && state.mode !== "artistic");
  }

  /** Bake the light each fire throws on the ground. Only when the fires change, never per frame. */
  private splatGround(spots: ColumnSpot[]): void {
    const size = this.quality.heatSize;
    const grid = this.grid;
    const splats = spots.map((spot, index) => {
      const rank = this.markRank[index] ?? 0.5;
      return { lon: spot.lon, lat: spot.lat, weight: 0.18 + 0.5 * rank, radiusM: 4_000 + 4_500 * rank };
    });
    const data = splats.length ? splatHeat(splats, grid, size, size) : new Uint8Array(size * size);
    const current = this.look.uHeat.value;
    if (this.heatData && this.heatData.length === data.length && current instanceof THREE.DataTexture) {
      this.heatData.set(data);
      current.needsUpdate = true;
      return;
    }
    current.dispose();
    this.heatData = data;
    this.look.uHeat.value = heatTexture(data, size, size);
  }

  /** Ground metres under one CSS pixel at the camera target. */
  private metresPerPixel(zoom = this.cam.zoom): number {
    const distance = 1_520_000 * 2 ** (5 - zoom);
    const fov = (this.camera.fov * Math.PI) / 180;
    return (2 * distance * Math.tan(fov / 2)) / Math.max(1, this.container.clientHeight || 560);
  }

  private placeHalo(index: number, lon: number, lat: number, lift: number, size: number, color: THREE.Color): void {
    const halo = this.haloMesh;
    if (!halo) return;
    const dummy = this.discDummy;
    const p = project(lon, lat, lift);
    dummy.position.set(p.x, p.y, p.z);
    dummy.scale.setScalar(size);
    dummy.updateMatrix();
    halo.setMatrixAt(index, dummy.matrix);
    halo.setColorAt(index, color);
  }

  private finishHalos(): void {
    const halo = this.haloMesh;
    if (!halo) return;
    halo.instanceMatrix.needsUpdate = true;
    if (halo.instanceColor) halo.instanceColor.needsUpdate = true;
  }

  private disposeInstances(mesh: THREE.InstancedMesh | null): void {
    mesh?.removeFromParent();
    mesh?.geometry.dispose();
    const material = mesh?.material as THREE.Material | undefined;
    if (material && !Object.values(this.markMaterials).includes(material as THREE.ShaderMaterial)) material.dispose();
  }

  /**
   * Flames, glows, and smoke are sized in screen pixels every frame, so a fire reads at the
   * country overview and stays a flame, never a swollen disc, up close.
   */
  private placeColumns(): void {
    const mesh = this.columnMesh;
    if (!mesh) return;
    const dummy = this.discDummy;
    const color = this.discColor;
    const mpp = this.metresPerPixel();
    const near = Math.min(1, Math.max(0, (this.cam.zoom - 6) / 3));
    const lift = Math.max(0.012, this.lift());
    let flame = 0;
    let widest = 0;
    // Estimate raw-mark coverage with a typical 9 px overview symbol. Sparse views keep their glow.
    const canvasArea = Math.max(1, this.container.clientWidth * this.container.clientHeight);
    const grid = Boolean(this.view?.heat?.length);
    const crowding = grid ? 0 : Math.min(1, this.markSpots.length * 81 / canvasArea);
    // In a tilted overview adjacent heat cells project onto one another.
    // Keep raw detections, flat discs and close views at their original size.
    const gridScale = grid ? 1 - 0.22 * this.flatten * (1 - near) : 1;
    this.markSpots.forEach((spot, index) => {
      const ground = this.groundAt(spot.lon, spot.lat) * EXAG * lift;
      const intensity = columnIntensity({ frp: spot.frp, frpMax: spot.frpMax, count: spot.count });
      const rank = this.markRank[index] ?? 0.5;
      writeDisplay(color, levelHex(intensity));
      let glow = (3 + 3.5 * rank) * (1 + 0.35 * near) * mpp * gridScale;
      let base = ground;
      if (this.flameOf[flame] === index) {
        const width = (5 + 4 * rank + 26 * near) * mpp * gridScale;
        // Shorter at the country view, where rows of fires crowd together under the tilt and tall flames would fuse.
        const height = Math.min(Math.max(width * 1.4, columnHeightMeters(intensity) * 0.1), width * (1.7 + 0.5 * near));
        const p = project(spot.lon, spot.lat, ground);
        dummy.position.set(p.x, p.y, p.z);
        dummy.scale.set(width, height, width);
        dummy.updateMatrix();
        mesh.setMatrixAt(flame, dummy.matrix);
        mesh.setColorAt(flame, color);
        // In a flat overview the bright rims of strong neighbouring detections can merge.
        // Keep the flame core intact and narrow only its surrounding halo.
        const flatOverview = (1 - this.flatten) * (1 - near);
        glow = Math.max(width * (1.1 - 0.24 * rank * flatOverview * crowding), glow);
        base = ground + width * 0.3;
        widest = Math.max(widest, width / mpp);
        flame += 1;
      }
      const history = isHistory(this.view?.preset);
      if (history && spot.verified) glow *= 1.7;
      this.placeHalo(index, spot.lon, spot.lat, base, glow, color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.finishHalos();
    this.placeSmoke(mpp, near, lift);
    this.container.dataset.flamePx = String(Math.round(widest));
  }

  private placeSmoke(mpp: number, near: number, lift: number): void {
    const smoke = this.smokeMesh;
    if (!smoke) return;
    const dummy = this.discDummy;
    // Faded in from regional zoom: at the country view the puffs read as bubbles, not smoke.
    const fade = Math.min(1, Math.max(0, (this.cam.zoom - 5.2) / 1));
    this.smokeFires.forEach((fire, i) => {
      const spot = this.markSpots[fire];
      const rank = this.markRank[fire] ?? 0.5;
      const size = (8 + 8 * rank + 24 * near) * mpp * fade;
      const ground = spot ? this.groundAt(spot.lon, spot.lat) * EXAG * lift : 0;
      const p = spot ? project(spot.lon, spot.lat, ground + size * 0.9) : { x: 0, y: 0, z: 0 };
      dummy.position.set(p.x, p.y, p.z);
      dummy.scale.setScalar(spot && size > 0 ? size : 0);
      dummy.updateMatrix();
      for (let puff = 0; puff < 3; puff += 1) smoke.setMatrixAt(i * 3 + puff, dummy.matrix);
    });
    smoke.instanceMatrix.needsUpdate = true;
  }

  private syncOverlays(): void {
    for (const child of [...this.terrain.children]) {
      if (child.userData.kind === "burn" || child.userData.kind === "path" || child.userData.kind === "front") {
        child.removeFromParent();
        const mesh = child as THREE.Mesh;
        mesh.geometry?.dispose();
        const material = mesh.material as THREE.Material | undefined;
        if (material !== this.markMaterials.front && material !== this.markMaterials.frontOver && material !== this.markMaterials.path) material?.dispose();
      }
    }
    const layers = this.view?.layers ?? EMPTY_LAYERS;
    const selected = this.view?.selected;
    const burn = this.burnCanvas.getContext("2d");
    burn?.clearRect(0, 0, this.burnCanvas.width, this.burnCanvas.height);
    // The largest events nationwide, or the selected province's own, even when none of them rank nationally.
    const shown = selected ? this.events.filter((event) => event.provinceCode === selected) : this.events;
    for (const event of shown.slice(0, 8)) {
      if (layers.burn) this.addBurn(event, burn);
      if (layers.progression && event.spots.length > 1) this.addPath(event);
      if (layers.front && event.spots.length > 1) this.addFront(event);
    }
    this.look.uBurn.value.needsUpdate = true;
  }

  private addBurn(event: FireEvent, burn: CanvasRenderingContext2D | null): void {
    const override = this.view?.scar && this.view.scar.code === event.provinceCode ? this.view.scar.ring : null;
    const ring = override ?? growRing(event.spots.map((spot) => ({ lon: spot.lon, lat: spot.lat })));
    if (ring.length < 3) return;
    const body = ring.slice(0, -1);
    const flat = (this.view?.flat ?? false) || this.flattenGoal === 0;
    if (!flat && burn) {
      // Painted under the terrain shader instead of a floating fan, so the scar drapes over ridges with a soft edge.
      const bounds = this.look.uBounds.value;
      const { width, height } = this.burnCanvas;
      burn.filter = "blur(1.5px)";
      burn.fillStyle = "#ff0000";
      burn.beginPath();
      body.forEach((pair, i) => {
        const x = ((pair[0] - bounds.x) / (bounds.y - bounds.x)) * width;
        const y = ((bounds.w - pair[1]) / (bounds.w - bounds.z)) * height;
        if (i === 0) burn.moveTo(x, y);
        else burn.lineTo(x, y);
      });
      burn.closePath();
      burn.fill();
    }
    if (flat) {
      const loop = new THREE.BufferGeometry().setFromPoints(
        [...body, body[0]].map((pair) => {
          const p = project(pair[0], pair[1], sampleDem(this.grid, pair[0], pair[1]) * EXAG + 80);
          return new THREE.Vector3(p.x, p.y, p.z);
        }),
      );
      const line = new THREE.Line(
        loop,
        new THREE.LineBasicMaterial({ color: displayColor(0x3d342c) }),
      );
      line.userData.kind = "burn";
      this.terrain.add(line);
    }
  }

  /**
   * One convex ellipse on the newest detection, a few kilometres along the last step.
   * A ribbon through every spot folds into a sawtooth that crosses the province.
   */
  private addPath(event: FireEvent): void {
    const spots = [...event.spots].filter((spot) => Number.isFinite(spot.time)).sort((a, b) => a.time - b.time);
    const newest = spots[spots.length - 1];
    const older = spots[spots.length - 2];
    if (!newest || !older) return;
    if (newest.time - (spots[0]?.time ?? newest.time) < 60_000) return;
    const east = (newest.lon - older.lon) * 111_320 * Math.cos((newest.lat * Math.PI) / 180);
    const north = (newest.lat - older.lat) * 110_540;
    const length = clippedConeMetres(Math.hypot(east, north));
    if (length == null) return;
    const heading = Math.atan2(east, north);
    const y = this.groundAt(newest.lon, newest.lat) * EXAG * this.lift() + 160;
    const origin = project(newest.lon, newest.lat, y);
    const geometry = coneGeometry(new THREE.Vector3(origin.x, origin.y, origin.z), heading, length);
    if (!geometry) return;
    const material = new THREE.MeshBasicMaterial({
      color: displayColor(0x9a3412),
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    material.toneMapped = false;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.kind = "path";
    mesh.renderOrder = 3;
    this.terrain.add(mesh);
  }

  /**
   * The burning edge: the arc of the burn ring that faces the newest detections, draped on the
   * terrain and drawn a constant few pixels wide so it reads at any zoom.
   */
  private addFront(event: FireEvent): void {
    const spots = [...event.spots].filter((spot) => Number.isFinite(spot.time)).sort((a, b) => a.time - b.time);
    const span = (spots[spots.length - 1]?.time ?? 0) - (spots[0]?.time ?? 0);
    if (spots.length < 2 || span < 60_000) return;
    const override = this.view?.scar && this.view.scar.code === event.provinceCode ? this.view.scar.ring : null;
    const ring = override ?? growRing(spots.map((spot) => ({ lon: spot.lon, lat: spot.lat })));
    const recent = spots.slice(Math.floor(spots.length * 0.75));
    const mean = (list: { lon: number; lat: number }[]) => ({
      lon: list.reduce((sum, item) => sum + item.lon, 0) / list.length,
      lat: list.reduce((sum, item) => sum + item.lat, 0) / list.length,
    });
    const arc = leadingEdge(ring, mean(recent), mean(spots));
    if (!arc) return;
    const points: THREE.Vector3[] = [];
    const spacing = Math.min(0.006, this.fineGround()?.step ?? 0.006);
    for (let i = 0; i < arc.length; i += 1) {
      const [lon, lat] = arc[i];
      const next = arc[i + 1];
      const steps = next ? Math.max(1, Math.ceil(Math.hypot(next[0] - lon, next[1] - lat) / spacing)) : 1;
      for (let s = 0; s < steps; s += 1) {
        const t = s / steps;
        const x = next ? lon + (next[0] - lon) * t : lon;
        const y = next ? lat + (next[1] - lat) * t : lat;
        const p = project(x, y, this.groundAt(x, y) * EXAG + 120);
        points.push(new THREE.Vector3(p.x, p.y, p.z));
      }
    }
    const geometry = frontGeometry(points);
    if (!geometry) return;
    const glowing = this.glowMode();
    const mesh = new THREE.Mesh(geometry, glowing ? this.markMaterials.front : this.markMaterials.frontOver);
    mesh.userData.kind = "front";
    mesh.renderOrder = 4;
    if (glowing) mesh.layers.enable(GLOW_LAYER);
    this.terrain.add(mesh);
  }

  private syncProvinceLines(): void {
    for (const child of [...this.terrain.children]) {
      if (child.userData.kind !== "provinces") continue;
      child.removeFromParent();
      const mesh = child as THREE.Mesh;
      mesh.geometry?.dispose();
      if (child.userData.ribbon === 1) continue;
      const material = mesh.material;
      if (Array.isArray(material)) material.forEach((item) => item.dispose());
      else material?.dispose();
    }
    if (this.view?.layers.provinces === false) {
      this.islandRings = [];
      this.drawIslandRibbons();
      return;
    }
    const segments: number[] = [];
    const offshore: number[][][] = [];
    const fine = this.fineGround();
    for (const feature of this.view?.provinces.features ?? []) {
      for (const ring of outerRings(feature.geometry)) {
        if (ring.every((pair) => (pair?.[0] ?? 0) > 110)) offshore.push(ring);
        for (let i = 1; i < ring.length; i += 1) {
          const a = ring[i - 1];
          const b = ring[i];
          if (!a || !b) continue;
          // Split where 30 m patches are drawn, so a border follows the ridges instead of tunnelling through them.
          const box = fine?.box;
          const crosses =
            fine && box && Math.max(a[0], b[0]) >= box.west && Math.min(a[0], b[0]) <= box.east && Math.max(a[1], b[1]) >= box.south && Math.min(a[1], b[1]) <= box.north;
          const steps = crosses ? Math.min(64, Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) / fine.step))) : 1;
          let prev = project(a[0], a[1], this.groundAt(a[0], a[1]) * EXAG + 30);
          for (let s = 1; s <= steps; s += 1) {
            const lon = a[0] + ((b[0] - a[0]) * s) / steps;
            const lat = a[1] + ((b[1] - a[1]) * s) / steps;
            const next = project(lon, lat, this.groundAt(lon, lat) * EXAG + 30);
            segments.push(prev.x, prev.y, prev.z, next.x, next.y, next.z);
            prev = next;
          }
        }
      }
    }
    this.islandRings = offshore;
    this.drawIslandRibbons();
    if (!segments.length) return;
    const satellite = this.view?.mode !== "artistic";
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(segments, 3));
    const selected = this.view?.selected;
    const line = new THREE.LineSegments(
      geometry,
      new THREE.LineBasicMaterial({
        color: displayColor(satellite ? 0xf7fbff : selected ? 0x7c2d12 : 0x3a2e26),
        transparent: true,
        opacity: 1,
      }),
    );
    line.userData.kind = "provinces";
    this.terrain.add(line);
  }

  /** About two screen pixels, so Hoàng Sa and Trường Sa stay a hairline when the camera zooms. */
  private islandStrokeMetres(): number {
    const distance = 1_520_000 * 2 ** (5 - this.cam.zoom);
    const fov = (this.camera.fov * Math.PI) / 180;
    const height = Math.max(1, this.renderer.domElement.clientHeight || this.container.clientHeight);
    const metresPerPixel = (2 * distance * Math.tan(fov / 2)) / height;
    return Math.min(2_200, Math.max(90, metresPerPixel * 1.15));
  }

  private drawIslandRibbons(): void {
    for (const child of [...this.terrain.children]) {
      if (child.userData.ribbon !== 1) continue;
      child.removeFromParent();
      (child as THREE.Mesh).geometry?.dispose();
    }
    this.ribbonZoom = this.cam.zoom;
    if (!this.islandRings.length) return;
    const satellite = this.view?.mode !== "artistic";
    const half = this.islandStrokeMetres();
    for (const ring of this.islandRings) {
      const points = ring.map((pair) => {
        const lon = pair?.[0] ?? 0;
        const lat = pair?.[1] ?? 0;
        const placed = project(lon, lat, 90);
        return new THREE.Vector3(placed.x, placed.y, placed.z);
      });
      const geometry = ribbonGeometry(points, half);
      if (!geometry) continue;
      const mesh = new THREE.Mesh(geometry, satellite ? this.ribbonMaterials.light : this.ribbonMaterials.dark);
      mesh.userData.kind = "provinces";
      mesh.userData.ribbon = 1;
      mesh.renderOrder = 5;
      this.terrain.add(mesh);
    }
  }

  private tileHasLand(bounds: { west: number; east: number; north: number; south: number }): boolean {
    for (const u of [0.2, 0.5, 0.8]) {
      for (const v of [0.2, 0.5, 0.8]) {
        const lon = bounds.west + (bounds.east - bounds.west) * u;
        const lat = bounds.north - (bounds.north - bounds.south) * v;
        if (sampleDem(this.grid, lon, lat) > 2) return true;
      }
    }
    return false;
  }

  private dropPatches(): void {
    if (!this.patches.size) return;
    for (const patch of this.patches.values()) this.disposePatch(patch);
    this.patches.clear();
    this.patchesDirty = true;
  }

  private disposePatch(patch: Patch): void {
    patch.mesh.removeFromParent();
    patch.mesh.geometry.dispose();
    const material = patch.mesh.material as THREE.ShaderMaterial;
    const index = this.materials.indexOf(material);
    if (index >= 0) this.materials.splice(index, 1);
    for (const name of ["uMap", "uPatchRelief"]) {
      const texture = material.uniforms[name]?.value as THREE.Texture | undefined;
      if (texture && texture !== WHITE) texture.dispose();
    }
    material.dispose();
  }

  private syncPatches(now: number): void {
    // Detail only pays off at rest: each patch shades its ground again, and mid-flight nobody sees it.
    const show = !this.flight;
    let fading = false;
    for (const patch of this.patches.values()) {
      const mesh = patch.mesh;
      mesh.visible = show && mesh.userData.ready === true;
      if (!mesh.visible) continue;
      // The sharper imagery fades in over the coarser level instead of popping in tile by tile.
      mesh.userData.shownAt ??= now;
      const fade = this.options.reducedMotion ? 1 : Math.min(1, Math.max(0, (now - mesh.userData.shownAt) / 450));
      (mesh.material as THREE.ShaderMaterial).uniforms.uPatchFade.value = fade;
      if (fade < 1) fading = true;
    }
    if (this.patchZoom(this.cam) == null) this.fadeMid(0, now);
    if (this.stepMid(now) || fading) this.requestDraw();
    if (show !== this.patchesShown) {
      this.patchesShown = show;
      this.patchesDirty = true;
    }
    if (show) this.pickPatches(now);
    if (this.patchesDirty) this.refreshPatches();
  }

  /** Tile zoom whose imagery matches the screen at `cam`, or null while the base atlas is as sharp. */
  private patchZoom(cam: Cam): number | null {
    const mpp = this.metresPerPixel(cam.zoom);
    const ideal = Math.round(Math.log2((156_543 * Math.cos((cam.lat * Math.PI) / 180)) / mpp) + 0.25);
    const zoom = Math.min(this.closeImagery.maxZoom, ideal);
    return zoom > this.atlasZ ? zoom : null;
  }

  /**
   * Imagery template for one patch. Landsat WELD has no data over Hoàng Sa and Trường Sa, so
   * patches out there keep the basemap, and only to its own maximum zoom.
   */
  private patchImagery(bounds: TileRect, zoom: number): string | null {
    if (bounds.west < 110 || this.closeImagery.template === this.options.imageryTemplate) return this.closeImagery.template;
    return zoom <= this.options.imageryMaxZoom ? this.options.imageryTemplate : null;
  }

  private pickPatches(now: number): void {
    const zoom = this.patchZoom(this.cam);
    if (zoom == null) {
      this.dropPatches();
      this.fadeMid(0, now);
      return;
    }
    if (now - this.patchTimer < 500) return;
    this.patchTimer = now;
    this.pickMid(zoom, now);
    const n = 2 ** zoom;
    const fx = ((this.cam.lon + 180) / 360) * n;
    const fy = ((1 - Math.asinh(Math.tan((this.cam.lat * Math.PI) / 180)) / Math.PI) / 2) * n;
    const radius = this.options.detail === "low" ? 1 : 2;
    // Each patch shades its ground a second time over the base, so the budget goes to the tiles nearest the view centre.
    const near: { x: number; y: number; d: number }[] = [];
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        const x = Math.floor(fx) + dx;
        const y = Math.floor(fy) + dy;
        if (x < 0 || y < 0 || x >= n || y >= n) continue;
        const bounds = tileBounds(x, y, zoom);
        if (!this.patchImagery(bounds, zoom) || !this.tileHasLand(bounds)) continue;
        near.push({ x, y, d: Math.hypot(x + 0.5 - fx, y + 0.5 - fy) });
      }
    }
    near.sort((a, b) => a.d - b.d);
    const keys = new Set(near.slice(0, this.maxPatches).map((item) => `${zoom}/${item.x}/${item.y}`));
    for (const [key, patch] of this.patches) {
      if (keys.has(key)) continue;
      this.disposePatch(patch);
      this.patches.delete(key);
      this.patchesDirty = true;
    }
    for (const key of keys) {
      if (this.patches.has(key)) continue;
      const [z, x, y] = key.split("/").map(Number);
      this.patches.set(key, this.makePatch(z, x, y));
    }
  }

  /**
   * Close patches only reach a few tiles from the view centre, and past them the country atlas
   * is a 600 m blur in different colours. A mosaic of the same close imagery, two zooms coarser,
   * covers the rest of the ground in view so the levels meet without a patchwork.
   */
  private pickMid(patchZoom: number, now: number): void {
    if (this.software) return;
    const z = Math.min(patchZoom, Math.max(this.atlasZ + 1, patchZoom - 2));
    const n = this.options.detail === "low" ? 4 : 6;
    const pitch = (this.cam.pitch * Math.PI) / 180;
    const bearing = (this.cam.bearing * Math.PI) / 180;
    // Most of a tilted view lies beyond the target, so the mosaic is centred ahead of it.
    const ahead = 1_520_000 * 2 ** (5 - this.cam.zoom) * Math.sin(pitch) * 0.6;
    const target = project(this.cam.lon, this.cam.lat);
    const centre = unproject(target.x - Math.sin(bearing) * ahead, target.z - Math.cos(bearing) * ahead);
    const scale = 2 ** z;
    const fx = ((centre.lon + 180) / 360) * scale;
    const fy = ((1 - Math.asinh(Math.tan((centre.lat * Math.PI) / 180)) / Math.PI) / 2) * scale;
    const current = this.mid;
    const inside = (m: { z: number; x0: number; y0: number; n: number }) =>
      m.z === z && fx > m.x0 + m.n * 0.25 && fx < m.x0 + m.n * 0.75 && fy > m.y0 + m.n * 0.25 && fy < m.y0 + m.n * 0.75;
    if (current && inside(current)) {
      this.fadeMid(1, now);
      return;
    }
    const x0 = Math.round(fx - n / 2);
    const y0 = Math.round(fy - n / 2);
    const key = `${z}/${x0}/${y0}/${n}`;
    if (key === this.midLoading) return;
    this.midLoading = key;
    void this.loadMid({ key, z, x0, y0, n });
  }

  private async loadMid(want: { key: string; z: number; x0: number; y0: number; n: number }): Promise<void> {
    const { z, x0, y0, n } = want;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = n * 256;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    // Tiles with no close imagery, at sea or off the islands, keep what the base atlas shows there.
    const atlas = this.atlas?.image as CanvasImageSource | undefined;
    if (atlas) {
      const k = 2 ** (z - this.atlasZ);
      const origin = tileXY(DEM_WEST, DEM_NORTH, this.atlasZ);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(atlas, (x0 / k - origin.x) * 256, (y0 / k - origin.y) * 256, (n / k) * 256, (n / k) * 256, 0, 0, n * 256, n * 256);
    }
    const jobs: Promise<void>[] = [];
    const limit = 2 ** z;
    for (let dy = 0; dy < n; dy += 1) {
      for (let dx = 0; dx < n; dx += 1) {
        const x = x0 + dx;
        const y = y0 + dy;
        if (x < 0 || y < 0 || x >= limit || y >= limit) continue;
        const bounds = tileBounds(x, y, z);
        const template = this.patchImagery(bounds, z);
        if (!template || !this.tileHasLand(bounds)) continue;
        jobs.push(
          this.loadTile(tileUrl(template, z, x, y)).then((img) => {
            if (img) ctx.drawImage(img, dx * 256, dy * 256, 256, 256);
          }),
        );
      }
    }
    await Promise.all(jobs);
    await this.betweenMoves();
    if (this.disposed || this.midLoading !== want.key) return;
    this.midLoading = "";
    const texture = new THREE.CanvasTexture(canvas);
    texture.flipY = false;
    texture.colorSpace = THREE.NoColorSpace;
    this.sharpen(texture);
    texture.needsUpdate = true;
    const nw = tileBounds(x0, y0, z);
    const se = tileBounds(x0 + n - 1, y0 + n - 1, z);
    const a = project(nw.west, nw.north);
    const b = project(se.east, se.south);
    this.look.uMidRect.value.set(a.x, a.z, b.x - a.x, b.z - a.z);
    this.look.uMid.value.dispose();
    this.look.uMid.value = texture;
    const fresh = !this.mid;
    this.mid = want;
    this.container.dataset.mid = want.key;
    if (fresh) this.look.uMidMix.value = this.midFade.from = 0;
    this.fadeMid(1, performance.now());
    this.requestDraw();
  }

  private fadeMid(goal: number, now: number): void {
    if (this.midFade.goal === goal) return;
    this.midFade = { from: this.look.uMidMix.value, goal, start: now };
    this.requestDraw();
  }

  /** True while the mosaic is still fading in or out. */
  private stepMid(now: number): boolean {
    const { from, goal, start } = this.midFade;
    const t = this.options.reducedMotion ? 1 : Math.min(1, Math.max(0, (now - start) / 450));
    this.look.uMidMix.value = from + (goal - from) * t;
    return t < 1;
  }

  private makePatch(z: number, x: number, y: number): Patch {
    const bounds = tileBounds(x, y, z);
    const seg = this.patchSeg;
    const count = (seg + 1) * (seg + 1);
    const uvs = new Float32Array(count * 2);
    const atlasUvs = new Float32Array(count * 2);
    const metres = new Float32Array(count);
    const index: number[] = [];
    const n = 2 ** z;
    for (let r = 0; r <= seg; r += 1) {
      const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + r / seg)) / n))) * 180) / Math.PI;
      for (let c = 0; c <= seg; c += 1) {
        const i = r * (seg + 1) + c;
        uvs[i * 2] = c / seg;
        uvs[i * 2 + 1] = r / seg;
        const atlas = atlasUv(bounds.west + ((bounds.east - bounds.west) * c) / seg, lat, this.atlasZ);
        atlasUvs[i * 2] = atlas.u;
        atlasUvs[i * 2 + 1] = atlas.v;
        if (r === seg || c === seg) continue;
        index.push(i, i + seg + 1, i + 1, i + 1, i + seg + 1, i + seg + 2);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geometry.setAttribute("elev", new THREE.BufferAttribute(metres, 1));
    geometry.setAttribute("rim", new THREE.BufferAttribute(new Float32Array(count).fill(1), 1));
    geometry.setAttribute("blend", new THREE.BufferAttribute(new Float32Array(count), 1));
    geometry.setAttribute("auv", new THREE.BufferAttribute(atlasUvs, 2));
    geometry.setIndex(index);
    const material = this.terrainMaterial("patch");
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.layers.enable(OCCLUDER_LAYER);
    // Before the base mesh: the offset still wins the depth test where the two meet at an open edge.
    mesh.renderOrder = -1;
    mesh.visible = false;
    material.polygonOffset = true;
    material.polygonOffsetFactor = -1;
    material.polygonOffsetUnits = -1;
    const patch: Patch = { key: `${z}/${x}/${y}`, z, x, y, mesh, bounds, seg, metres, shape: "", relief: false };
    this.shapePatch(patch, null, null);
    this.terrain.add(mesh);
    void this.loadTile(tileUrl(this.patchImagery(bounds, z) ?? this.options.imageryTemplate, z, x, y)).then((img) => {
      if (this.disposed || !img || this.patches.get(patch.key) !== patch) return;
      const texture = new THREE.Texture(img);
      texture.colorSpace = THREE.NoColorSpace;
      this.sharpen(texture);
      texture.needsUpdate = true;
      material.userData.photo = true;
      material.uniforms.uMap.value = texture;
      material.uniforms.uImagery.value = this.view?.layers.imagery === false ? 0 : 1;
      mesh.userData.ready = true;
      this.patchesDirty = true;
      this.requestDraw();
    });
    this.ensureClose();
    return patch;
  }

  /** The Copernicus tile reader is only fetched once the camera first comes close. */
  private ensureClose(): void {
    if (this.close || this.closeLoading || !this.closeDem) return;
    this.closeLoading = true;
    const template = this.closeDem;
    import("./tiles.ts").then(
      (module) => {
        if (this.disposed) return;
        this.close = module;
        this.dem = new module.DemTiles(template, () => {
          this.patchesDirty = true;
          this.requestDraw();
        });
        this.patchesDirty = true;
        this.requestDraw();
      },
      () => {
        this.closeLoading = false;
      },
    );
  }

  /** Elevation tile behind a patch: its own tile, or its parent past the deepest generated zoom. */
  private demTile(patch: Patch): { z: number; x: number; y: number } {
    const z = Math.min(patch.z, this.options.terrainMaxZoom);
    const shift = patch.z - z;
    return { z, x: patch.x >> shift, y: patch.y >> shift };
  }

  /**
   * Fit every patch to its neighbours and the elevation that has arrived, then cut the base
   * where patches are drawn. Heights are only recomputed when that picture changes.
   */
  private refreshPatches(): void {
    this.patchesDirty = false;
    const live = new Set<string>();
    for (const patch of this.patches.values()) if (patch.mesh.visible) live.add(patch.key);
    const shown = [...live].sort().join(",");
    let moved = shown !== this.patchesShownKey;
    this.patchesShownKey = shown;
    const close = this.close;
    let bakes = 2;
    if (this.patchesShown) {
      for (const patch of this.patches.values()) {
        const has = (dx: number, dy: number) => live.has(`${patch.z}/${patch.x + dx}/${patch.y + dy}`);
        const open: OpenEdges = {
          west: !has(-1, 0),
          east: !has(1, 0),
          north: !has(0, -1),
          south: !has(0, 1),
          northWest: !has(-1, -1),
          northEast: !has(1, -1),
          southWest: !has(-1, 1),
          southEast: !has(1, 1),
        };
        const tile = this.demTile(patch);
        const lookup = close && this.dem ? this.dem.lookup(tile.z) : null;
        if (lookup) this.dem?.request(tile.z, tile.x, tile.y);
        let settled = "-";
        if (lookup) {
          settled = "";
          for (let dy = -1; dy <= 1; dy += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              const data = lookup(tile.x + dx, tile.y + dy);
              settled += data === undefined ? "u" : data === null ? "n" : "d";
            }
          }
        }
        const shape = `${Object.values(open).map(Number).join("")}|${settled}`;
        if (shape === patch.shape) continue;
        const wantsRelief = Boolean(close && lookup && tile.z === patch.z && lookup(tile.x, tile.y));
        const reliefStale = wantsRelief && (!patch.relief || patch.shape.split("|")[1] !== settled);
        if (reliefStale && bakes <= 0) {
          this.patchesDirty = true;
          continue;
        }
        this.shapePatch(patch, open, lookup);
        if (reliefStale && close && lookup) {
          bakes -= 1;
          const texture = close.patchRelief(lookup, tile.z, tile.x, tile.y, patch.bounds);
          const material = patch.mesh.material as THREE.ShaderMaterial;
          const old = material.uniforms.uPatchRelief.value as THREE.Texture;
          if (old !== WHITE) old.dispose();
          material.uniforms.uPatchRelief.value = texture ?? WHITE;
          material.uniforms.uPatchHasRelief.value = texture ? 1 : 0;
          patch.relief = Boolean(texture);
        }
        patch.shape = shape;
        if (patch.mesh.visible) moved = true;
      }
    }
    this.updateHoles();
    if (moved) this.scheduleGround();
    if (this.patchesDirty) this.requestDraw();
  }

  /**
   * Heights and look for one patch: the base surface and atlas at open sides, blending to the
   * fine elevation, imagery and relief inside, so the patch meets the base without a seam.
   */
  private shapePatch(patch: Patch, open: OpenEdges | null, lookup: ReturnType<DemTiles["lookup"]> | null): void {
    const { bounds, seg, metres } = patch;
    const close = this.close;
    const tile = this.demTile(patch);
    const geometry = patch.mesh.geometry;
    const position = geometry.getAttribute("position") as THREE.BufferAttribute;
    const blend = geometry.getAttribute("blend") as THREE.BufferAttribute;
    const n = 2 ** patch.z;
    for (let r = 0; r <= seg; r += 1) {
      const v = r / seg;
      const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (patch.y + v)) / n))) * 180) / Math.PI;
      for (let c = 0; c <= seg; c += 1) {
        const u = c / seg;
        const lon = bounds.west + (bounds.east - bounds.west) * u;
        const w = open ? edgeWeight(u, v, open) : 0;
        let h = this.baseAt(lon, lat);
        if (close && lookup && w > 0) {
          const fine = close.demHeight(lookup, tile.z, tile.x, tile.y, lon, lat);
          if (fine != null) h += (fine - h) * w;
        }
        const i = r * (seg + 1) + c;
        metres[i] = h;
        blend.setX(i, w);
        const p = project(lon, lat, h * EXAG);
        position.setXYZ(i, p.x, p.y, p.z);
      }
    }
    position.needsUpdate = true;
    blend.needsUpdate = true;
    geometry.getAttribute("elev").needsUpdate = true;
    geometry.computeVertexNormals();
  }

  /** Cut the base under every drawn patch, inset a little so the two overlap at the seam. */
  private updateHoles(): void {
    const base = this.base;
    if (!base) return;
    const uniforms = (base.material as THREE.ShaderMaterial).uniforms;
    const holes = uniforms.uHoles.value as THREE.Vector4[];
    const b = this.look.uBounds.value;
    let count = 0;
    for (const patch of this.patches.values()) {
      if (!patch.mesh.visible || count >= MAX_HOLES) continue;
      const { west, east, north, south } = patch.bounds;
      const du = (east - west) * 0.004;
      const dv = (north - south) * 0.004;
      holes[count]?.set(
        (west + du - b.x) / (b.y - b.x),
        (b.w - (north - dv)) / (b.w - b.z),
        (east - du - b.x) / (b.y - b.x),
        (b.w - (south + dv)) / (b.w - b.z),
      );
      count += 1;
    }
    uniforms.uHoleCount.value = count;
    // The occluder pass has no holes: a base left in it would hide flames in valleys the patches cut deeper.
    if (count) base.layers.disable(OCCLUDER_LAYER);
    else base.layers.enable(OCCLUDER_LAYER);
  }

  /** Lines and fronts are draped once, so they follow the patches a moment after the patches settle. */
  private scheduleGround(): void {
    clearTimeout(this.groundTimer);
    this.groundTimer = window.setTimeout(() => {
      this.groundTimer = 0;
      if (this.disposed) return;
      this.syncOverlays();
      this.syncProvinceLines();
      this.requestDraw();
    }, 250);
  }

  /** Ground metres of the base mesh itself: the same triangles the GPU draws. */
  private baseAt(lon: number, lat: number): number {
    const metres = this.baseMetres;
    const grid = this.grid;
    if (!metres) return sampleDem(grid, lon, lat);
    const gx = (((lon - grid.west) / (grid.east - grid.west)) * (grid.width - 1)) / this.stride;
    const gy = (((grid.north - lat) / (grid.north - grid.south)) * (grid.height - 1)) / this.stride;
    return cellHeight(metres, this.baseCols, this.baseRows, gx, gy);
  }

  /** Ground metres under marks and lines: the patch drawn over a point, else the DEM as before. */
  private groundAt(lon: number, lat: number): number {
    for (const patch of this.patches.values()) {
      if (!patch.mesh.visible) continue;
      const b = patch.bounds;
      if (lon < b.west || lon > b.east || lat < b.south || lat > b.north) continue;
      const n = 2 ** patch.z;
      const fy = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n - patch.y;
      return cellHeight(patch.metres, patch.seg, patch.seg, ((lon - b.west) / (b.east - b.west)) * patch.seg, fy * patch.seg);
    }
    return sampleDem(this.grid, lon, lat);
  }

  /** Union of the drawn patches, and their vertex spacing in degrees of longitude. */
  private fineGround(): { box: TileRect; step: number } | null {
    let box: TileRect | null = null;
    let step = Infinity;
    for (const patch of this.patches.values()) {
      if (!patch.mesh.visible) continue;
      const b = patch.bounds;
      box = box
        ? { west: Math.min(box.west, b.west), east: Math.max(box.east, b.east), north: Math.max(box.north, b.north), south: Math.min(box.south, b.south) }
        : { ...b };
      step = Math.min(step, (b.east - b.west) / patch.seg);
    }
    return box ? { box, step } : null;
  }

  private scheduleLabels(): void {
    if (this.labelRaf || this.disposed) return;
    this.labelRaf = requestAnimationFrame(() => {
      this.labelRaf = 0;
      if (!this.disposed) this.syncLabels();
    });
  }

  private syncLabels(): void {
    if (this.view?.layers.labels === false) {
      this.pills.replaceChildren();
      return;
    }
    const items: { key: string; lon: number; lat: number; text: string; title: string; code: string; fire: boolean }[] = [];
    const narrow = window.innerWidth <= 760;
    const lang = this.view?.lang ?? "vi";
    const limit = narrow ? 3 : 6;
    const timed = !this.view?.heat?.length;
    const counted = this.events.flatMap((event) => event.spots).map((spot) => (timed ? spot : { ...spot, time: undefined }));
    const ranked = provinceFirePills(counted, 400);
    const now = Date.now();
    const byCode = new Map(ranked.map((pill) => [pill.code, pill]));
    const labels = this.view?.labels ?? [];
    const islandCodes = new Set(labels.map((label) => label.code));
    for (const label of labels) {
      const fullName = label.title || label.text;
      const shortName = label.text;
      const open = !narrow || this.openIslandLabels.has(label.code);
      const shownName = open ? fullName : shortName;
      const fires = byCode.get(label.code);
      const text = fires ? hotspotLabel({ name: shownName, count: fires.count, lang, latest: fires.latest, now }) : shownName;
      const title = fires ? hotspotLabel({ name: fullName, count: fires.count, lang, latest: fires.latest, now }) : fullName;
      items.push({
        key: label.code,
        lon: label.lon,
        lat: label.lat,
        text,
        title,
        code: label.code,
        fire: false,
      });
    }
    let firesShown = 0;
    for (const pill of ranked) {
      if (islandCodes.has(pill.code)) continue;
      if (firesShown >= limit) break;
      firesShown += 1;
      const name = provinceLabel(this.view?.provinces, pill.code, lang);
      const text = hotspotLabel({ name, count: pill.count, lang, latest: pill.latest, now });
      items.push({
        key: `f-${pill.code}`,
        lon: pill.lon,
        lat: pill.lat,
        text,
        title: text,
        code: pill.code,
        fire: true,
      });
    }
    while (this.pills.children.length > items.length) this.pills.lastElementChild?.remove();
    const blockers = pillBlockers(this.container);
    const placed: DOMRect[] = [];
    let topFire = true;
    items.slice(0, 14).forEach((item, index) => {
      let node = this.pills.children[index] as HTMLButtonElement | undefined;
      if (!node) {
        node = document.createElement("button");
        node.type = "button";
        node.className = "pill";
        node.tabIndex = -1;
        node.setAttribute("aria-hidden", "true");
        this.pills.append(node);
      }
      node.textContent = item.text;
      node.title = item.title;
      node.dataset.full = item.title;
      node.dataset.province = item.code;
      node.dataset.lon = String(item.lon);
      node.dataset.lat = String(item.lat);
      node.dataset.fire = item.fire ? "1" : "0";
      node.classList.toggle("selected", this.view?.selected === item.code);
      const metres = this.groundAt(item.lon, item.lat);
      const p = project(item.lon, item.lat, metres * EXAG * this.lift());
      const vector = this.labelPoint.set(p.x, p.y, p.z).project(this.camera);
      const x = (vector.x * 0.5 + 0.5) * this.container.clientWidth;
      const y = (-vector.y * 0.5 + 0.5) * this.container.clientHeight;
      if (vector.z >= 1 || x < -360 || y < -140 || x > this.container.clientWidth + 360 || y > this.container.clientHeight + 180) {
        node.hidden = true;
        return;
      }
      const protect = item.fire && topFire;
      if (item.fire) topFire = false;
      placeInView(node, x, y, this.container, blockers, placed, protect);
      if (node.hidden) return;
      const box = node.getBoundingClientRect();
      placed.push(new DOMRect(box.x - PILL_GAP, box.y - PILL_GAP, box.width + PILL_GAP * 2, box.height + PILL_GAP * 2));
    });
  }

  private installControls(): void {
    const controls = createFireControls(this.camera, this.renderer.domElement);
    controls.addEventListener("start", () => {
      this.interacting = true;
      this.dragged = false;
    });
    controls.addEventListener("end", () => {
      this.interacting = false;
      this.requestDraw();
    });
    controls.addEventListener("change", () => {
      if (this.aligning || this.disposed) return;
      if (this.interacting) this.dragged = true;
      this.pullCam();
      this.requestDraw();
    });
    this.controls = controls;
    this.needsSync = true;
    this.settleControls();
  }

  private gestureBusy(): boolean {
    return this.flight != null || Math.abs(this.flatten - this.flattenGoal) > 0.002;
  }

  /** Keep MapControls on the same target as the scripted camera, except while a finger is down. */
  private settleControls(): void {
    const controls = this.controls;
    if (!controls) return;
    if (this.gestureBusy()) {
      controls.enabled = false;
      this.needsSync = true;
      return;
    }
    controls.enabled = this.phoneQuery.matches;
    if (this.interacting) {
      // Keep draining the gesture while the finger is down so a held pan finishes.
      controls.update();
      return;
    }
    if (this.needsSync) this.pointControls();
    else controls.update();
  }

  private syncGestureMode(): void {
    const controls = this.controls;
    if (!controls) return;
    configureFireControls(controls, this.phoneQuery.matches, Boolean(this.view?.flat));
  }

  private pointControls(): void {
    const controls = this.controls;
    if (!controls || this.gestureBusy()) return;
    this.aligning = true;
    const metres = sampleDem(this.grid, this.cam.lon, this.cam.lat);
    const target = project(this.cam.lon, this.cam.lat, metres * EXAG * this.flatten);
    controls.target.set(target.x, target.y, target.z);
    this.syncGestureMode();
    controls.update();
    this.aligning = false;
    this.needsSync = false;
  }

  /** The last pill in the DOM is painted on top, so it wins a stacked tap. */
  private pillUnder(x: number, y: number): HTMLElement | null {
    const nodes = this.pills.querySelectorAll<HTMLElement>(".pill");
    for (let index = nodes.length - 1; index >= 0; index -= 1) {
      const node = nodes[index];
      if (!node || node.hidden) continue;
      const box = node.getBoundingClientRect();
      if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) return node;
    }
    return null;
  }

  private pullCam(): void {
    const controls = this.controls;
    if (!controls) return;
    const target = controls.target;
    const angles = cameraAngles(
      this.camera.position.x - target.x,
      this.camera.position.y - target.y,
      this.camera.position.z - target.z,
    );
    if (!(angles.distance > 0)) return;
    const geo = unproject(target.x, target.z);
    this.cam.lon = geo.lon;
    this.cam.lat = geo.lat;
    this.cam.zoom = zoomFromDistance(angles.distance);
    this.cam.pitch = angles.pitch;
    this.cam.bearing = angles.bearing;
  }

  private pick(event: MouseEvent): void {
    const down = this.pointerDown;
    const travel = down ? Math.hypot(event.clientX - down.x, event.clientY - down.y) : 0;
    const dragged = this.dragged;
    const skipped = this.skipClick;
    this.dragged = false;
    this.skipClick = false;
    this.pointerDown = null;
    // A finger that travelled past this slop was panning, even if it ends on a label.
    if (dragged || skipped || travel > 8) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const pill = this.pillUnder(event.clientX, event.clientY);
    if (pill?.dataset.province) {
      const lon = Number(pill.dataset.lon);
      const lat = Number(pill.dataset.lat);
      if (pill.dataset.fire === "1" && Number.isFinite(lon)) {
        this.selectFire({ lon, lat, provinceCode: pill.dataset.province });
      } else {
        this.openIslandLabels.add(pill.dataset.province);
        if (pill.dataset.full) pill.textContent = pill.dataset.full;
        this.selectProvince(pill.dataset.province);
      }
      return;
    }
    if (target.closest("button, input, a, .dock, .compare")) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    if (this.columnMesh) {
      const hit = ray.intersectObject(this.columnMesh, false)[0];
      const spot = hit && hit.instanceId != null ? this.columnSpots[hit.instanceId] : undefined;
      if (spot) {
        this.selectFire({ lon: spot.lon, lat: spot.lat, provinceCode: spot.provinceCode, id: spot.id });
        return;
      }
    }
    const ground = this.base ? ray.intersectObject(this.base, false)[0] : undefined;
    if (!ground) return;
    const geo = unproject(ground.point.x, ground.point.z);
    const code = this.provinceAt(geo.lon, geo.lat);
    if (code) this.selectProvince(code);
  }

  private provinceAt(lon: number, lat: number): string | null {
    for (const feature of this.view?.provinces.features ?? []) {
      const code = String(feature.properties.code ?? "");
      if (!code) continue;
      for (const ring of outerRings(feature.geometry)) {
        if (pointInRing(lon, lat, ring)) return code;
      }
    }
    return null;
  }

  /** Fetch the patch imagery around a flight's destination while the camera is still travelling. */
  private warmTiles(cam: Cam): void {
    const zoom = this.patchZoom(cam);
    if (zoom == null) return;
    const tile = tileXY(cam.lon, cam.lat, zoom);
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const x = tile.x + dx;
        const y = tile.y + dy;
        if (x < 0 || y < 0) continue;
        const template = this.patchImagery(tileBounds(x, y, zoom), zoom);
        if (template) void this.loadTile(tileUrl(template, zoom, x, y));
      }
    }
  }

  private loadTile(url: string): Promise<ImageBitmap | null> {
    const cached = this.images.get(url);
    if (cached) {
      this.images.delete(url);
      this.images.set(url, cached);
      return cached;
    }
    const job = loadImage(url).then(
      (img) => img,
      () => null,
    );
    this.images.set(url, job);
    // 30 m imagery means many small tiles over a session; drop the least recently used. Live textures keep their own reference.
    while (this.images.size > 96) {
      const oldest = this.images.keys().next().value;
      if (oldest === undefined) break;
      this.images.delete(oldest);
    }
    return job;
  }

  private requestDraw(): void {
    if (this.disposed || this.raf) return;
    this.raf = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number) => {
    this.raf = 0;
    if (this.disposed) return;
    const moving = this.stepFlight(now) || this.stepFlatten(now);
    this.settleControls();
    if (moving && !this.options.reducedMotion) this.clock = now / 1000;
    this.terrain.scale.y = Math.max(0.012, this.lift());
    if (this.animates()) this.fire.uTime.value = (now / 1000) % 3600;
    this.fire.uHalfWidth.value = 4.4 * this.metresPerPixel();
    this.styleTerrain();
    if (moving) {
      for (const child of this.terrain.children) {
        const material = child.userData.time as THREE.ShaderMaterial | undefined;
        if (material && !this.options.reducedMotion) material.uniforms.uTime.value = this.clock;
      }
    }
    this.placeColumns();
    if (moving || Math.abs(this.cam.zoom - this.ribbonZoom) > 0.04) this.drawIslandRibbons();
    this.syncLabels();
    this.syncPatches(now);
    this.paint();
    this.sampleFrame(now, moving);
    this.frames += 1;
    this.container.dataset.frames = String(this.frames);
    // A slow GPU can leave long gaps between frames mid-flight; this says whether more are coming.
    this.container.dataset.moving = moving ? "1" : "0";
    this.markFrame(this.northLat());
    if (moving || this.interacting) this.requestDraw();
    this.scheduleAnim();
  };

  /** Software GL takes ~100 ms a frame at desktop size, so it keeps still flames like reduced motion. */
  private animates(): boolean {
    if (this.software || this.options.reducedMotion) return false;
    return this.columnMesh != null || this.terrain.children.some((child) => child.userData.kind === "front" || child.userData.kind === "path");
  }

  private scheduleAnim(): void {
    if (this.disposed || this.animRaf || !this.animates()) return;
    this.animRaf = requestAnimationFrame(this.animTick);
  }

  private readonly animTick = (now: number) => {
    this.animRaf = 0;
    if (this.disposed || !this.animates()) return;
    // A pending full frame paints anyway; otherwise repaint at about 30 fps (20 on phones) for the flicker alone.
    if (!this.raf && now - this.animLast >= (this.quality.tier === "low" ? 48 : 32)) {
      this.animLast = now;
      this.fire.uTime.value = (now / 1000) % 3600;
      this.paint();
    }
    this.scheduleAnim();
  };

  private paint(): void {
    if (this.sky.visible) {
      this.sky.position.copy(this.camera.position);
      this.sky.scale.setScalar(this.camera.far * 0.5);
    }
    this.renderer.render(this.scene, this.camera);
    const strength = this.glowing ? Math.min(1, Math.max(0, this.flatten)) : 0;
    if (this.bloom && strength > 0.05) this.bloom.render(this.scene, this.camera, 0.6 * strength);
  }

  /**
   * Time camera-move frames on real GPUs in windows of 30. A window that ran under 45 fps steps
   * the quality down once: device pixel ratio first, then a smaller bloom, then no bloom.
   * Windows span flights, so short or interrupted moves still count, and a slow device steps
   * down mid-flight instead of after it. Software GL is already on the low tier and is not stepped further.
   */
  private sampleFrame(now: number, moving: boolean): void {
    const last = this.lastTick;
    this.lastTick = moving ? now : 0;
    if (!moving || last <= 0) return;
    this.frameTimes.push(now - last);
    if (this.software || this.frameTimes.length < 30) return;
    const samples = this.frameTimes.sort((a, b) => a - b);
    this.frameTimes = [];
    if ((samples[15] ?? 0) > 1000 / 45) this.degrade();
  }

  private degrade(): void {
    this.degradeStep += 1;
    const ratio = this.renderer.getPixelRatio();
    if (this.degradeStep === 1 && ratio > 1) {
      this.renderer.setPixelRatio(1);
    } else if (this.degradeStep <= 2 && this.bloom) {
      this.degradeStep = 2;
      this.bloom.configure(Math.min(0.2, this.quality.bloomScale), 2);
    } else if (this.degradeStep <= 3 && this.bloom) {
      this.degradeStep = 3;
      this.bloom.dispose();
      this.bloom = null;
    } else if (ratio > 0.75) {
      this.degradeStep = 4;
      this.renderer.setPixelRatio(0.75);
    } else {
      return;
    }
    this.container.dataset.quality = `${this.quality.tier}-${this.degradeStep}`;
    this.resize();
  }

  private stepFlight(now: number): boolean {
    const flight = this.flight;
    if (!flight) return false;
    const t = flight.duration <= 0 ? 1 : Math.min(1, (now - flight.start) / flight.duration);
    const e = easeInOutCubic(t);
    const lift = (flight.arc ?? 0) * Math.sin(Math.PI * e);
    this.cam = {
      lon: flight.from.lon + (flight.to.lon - flight.from.lon) * e,
      lat: flight.from.lat + (flight.to.lat - flight.from.lat) * e,
      zoom: flight.from.zoom + (flight.to.zoom - flight.from.zoom) * e - lift,
      pitch: flight.from.pitch + (flight.to.pitch - flight.from.pitch) * e,
      bearing: flight.from.bearing + (flight.to.bearing - flight.from.bearing) * e,
    };
    this.applyCam(this.cam);
    if (t >= 1) {
      this.flight = null;
      return false;
    }
    return true;
  }

  private stepFlatten(now: number): boolean {
    if (Math.abs(this.flatten - this.flattenGoal) < 0.001 && !this.flight) {
      this.flatten = this.flattenGoal;
      return false;
    }
    const duration = this.options.reducedMotion ? 0 : 1100;
    const t = duration <= 0 ? 1 : Math.min(1, (now - this.flattenStart) / duration);
    this.flatten = this.flattenFrom + (this.flattenGoal - this.flattenFrom) * easeInOutCubic(t);
    return t < 1;
  }

  private applyCam(cam: Cam): void {
    const metres = sampleDem(this.grid, cam.lon, cam.lat);
    const target = project(cam.lon, cam.lat, metres * EXAG * this.lift(cam.zoom));
    const pitch = (cam.pitch * Math.PI) / 180;
    const bearing = (cam.bearing * Math.PI) / 180;
    const distance = distanceFromZoom(cam.zoom);
    const horizontal = distance * Math.sin(pitch);
    this.camera.position.set(
      target.x + Math.sin(bearing) * horizontal,
      target.y + distance * Math.cos(pitch),
      target.z + Math.cos(bearing) * horizontal,
    );
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(target.x, target.y, target.z);
    this.camera.near = Math.max(40, distance / 90);
    this.camera.far = Math.max(2_500_000, distance * 40);
    this.camera.updateProjectionMatrix();
    if (this.controls) this.needsSync = true;
    this.container.dataset.lon = cam.lon.toFixed(3);
    this.container.dataset.lat = cam.lat.toFixed(3);
    this.container.dataset.zoom = cam.zoom.toFixed(2);
    this.container.dataset.bearing = cam.bearing.toFixed(1);
    this.container.dataset.mode = this.view?.mode ?? "satellite";
  }

  private northLat(): number {
    const origin = this.camera.position.clone();
    const ndc = new THREE.Vector3(0, 0.82, 0.5).unproject(this.camera).sub(origin).normalize();
    if (ndc.y >= -0.02) return DEM_NORTH;
    const t = -origin.y / ndc.y;
    if (t <= 0) return DEM_NORTH;
    const hit = origin.add(ndc.multiplyScalar(t));
    return unproject(hit.x, hit.z).lat;
  }

  private markFrame(north: number): void {
    const maxZoom = this.view?.mode === "satellite" ? String(SATELLITE_VIEW_MAX_ZOOM) : "12";
    this.container.dataset.viewMaxZoom = maxZoom;
    this.container.dataset.engine = "three";
    this.container.dataset.pitch = this.cam.pitch.toFixed(0);
    this.container.dataset.north = (Number.isFinite(north) ? north : DEM_NORTH).toFixed(2);
    this.container.dataset.zoom = this.cam.zoom.toFixed(2);
    this.container.dataset.lon = this.cam.lon.toFixed(2);
    this.container.dataset.lat = this.cam.lat.toFixed(2);
    this.container.dataset.bearing = this.cam.bearing.toFixed(1);
    this.container.dataset.gestures = this.controls ? "map" : "none";
    const canvas = this.renderer.domElement;
    const label = this.container.getAttribute("aria-label");
    if (label) canvas.setAttribute("aria-label", label);
    canvas.tabIndex = 0;
  }
}

/** The largest zoom whose tiles over the DEM fit a 2048 px atlas: z7, about 600 m a pixel. */
function atlasZoom(maxZoom: number): number {
  const cap = 2048;
  for (let zoom = Math.min(8, maxZoom); zoom >= 5; zoom -= 1) {
    const nw = tileXY(DEM_WEST, DEM_NORTH, zoom);
    const se = tileXY(DEM_EAST, DEM_SOUTH, zoom);
    const width = (se.x - nw.x + 1) * 256;
    const height = (se.y - nw.y + 1) * 256;
    if (width <= cap && height <= cap && width > 16 && height > 16) return zoom;
  }
  return Math.min(5, maxZoom);
}

function smoothLand(grid: DemGrid, gx: number, gy: number): number {
  const raw = Math.max(0, grid.meters[gy * grid.width + gx] ?? 0);
  if (raw <= 0) return 0;
  const reach = raw < 40 ? 2 : 1;
  let sum = 0;
  let weight = 0;
  for (let dy = -reach; dy <= reach; dy += 1) {
    for (let dx = -reach; dx <= reach; dx += 1) {
      const yy = gy + dy;
      const xx = gx + dx;
      if (yy < 0 || xx < 0 || yy >= grid.height || xx >= grid.width) continue;
      const value = Math.max(0, grid.meters[yy * grid.width + xx] ?? 0);
      if (value <= 0) continue;
      const sampleWeight = dx === 0 && dy === 0 ? 6 : 1;
      sum += value * sampleWeight;
      weight += sampleWeight;
    }
  }
  return weight ? sum / weight : raw;
}

/**
 * Height inside a grid of `cols` x `rows` cells at fractional cell coordinates, on the same two
 * triangles per cell the meshes are indexed with (diagonal from the top-right to the bottom-left corner).
 */
function cellHeight(values: Float32Array, cols: number, rows: number, gx: number, gy: number): number {
  const x = Math.min(cols, Math.max(0, gx));
  const y = Math.min(rows, Math.max(0, gy));
  const c = Math.min(cols - 1, Math.floor(x));
  const r = Math.min(rows - 1, Math.floor(y));
  const fx = x - c;
  const fy = y - r;
  const a = r * (cols + 1) + c;
  const va = values[a] ?? 0;
  const vb = values[a + 1] ?? 0;
  const vd = values[a + cols + 1] ?? 0;
  const ve = values[a + cols + 2] ?? 0;
  if (fx + fy <= 1) return va + (vb - va) * fx + (vd - va) * fy;
  return ve + (vd - ve) * (1 - fx) + (vb - ve) * (1 - fy);
}

function columnSpots(state: MapViewState | null): ColumnSpot[] {
  if (!state) return [];
  const history = isHistory(state.preset);
  const marks = state.fires
    .filter((fire) => Number.isFinite(fire.lon) && Number.isFinite(fire.lat))
    .map((fire) => ({
      lon: fire.lon,
      lat: fire.lat,
      frp: fire.frp,
      frpMax: null,
      count: 1,
      provinceCode: fire.provinceCode,
      id: fire.id,
      verified: fire.verified === true,
    }));
  if (state.heat?.length) {
    const bins = state.heat
      .filter((bin) => Number.isFinite(bin.lon) && Number.isFinite(bin.lat))
      .map((bin) => ({
        lon: bin.lon,
        lat: bin.lat,
        frp: bin.frp,
        frpMax: bin.frpMax ?? null,
        count: bin.count,
        provinceCode: "",
        verified: false,
      }));
    return history ? [...bins, ...marks.filter((mark) => mark.verified)] : bins;
  }
  if (!history) return marks;
  return [...marks.filter((mark) => !mark.verified), ...marks.filter((mark) => mark.verified)];
}

function toSpots(state: MapViewState): Spot[] {
  const fires = state.heat?.length
    ? state.heat.map((bin) => ({
        lon: bin.lon,
        lat: bin.lat,
        frp: bin.frp ?? bin.count,
        time: Date.now(),
        provinceCode: provinceAt(state.provinces, bin.lon, bin.lat),
        count: bin.count,
      }))
    : state.fires.map((fire) => ({
        lon: fire.lon,
        lat: fire.lat,
        frp: fire.frp,
        time: Date.parse(fire.time ?? ""),
        provinceCode: fire.provinceCode,
        count: 1,
      }));
  return fires.filter((spot) => Number.isFinite(spot.lon) && Number.isFinite(spot.lat));
}

/** Clear space between neighbouring pills, in px. Wider than the 5 px tail each pill hangs below its box. */
const PILL_GAP = 8;

/** Map captions drawn by other layers, such as the spread overlay's model-estimate text, block labels too. */
const CAPTION_BLOCKERS = [".spread-overlay text", ".spread-map-label"];
const PILL_BLOCKERS = [".dock", ".compare", ".map-credit", ".panel", ".topbar", ".firms-row", ".disclaimer", ".legend", ...CAPTION_BLOCKERS];

function touchesCaption(record: MutationRecord): boolean {
  const caption = CAPTION_BLOCKERS.join(",");
  const inside = (node: Node) => node instanceof Element && (node.matches(caption) || node.closest(".spread-overlay") !== null);
  return inside(record.target) || [...record.addedNodes].some(inside) || [...record.removedNodes].some(inside);
}

function pillBlockers(container: HTMLElement): DOMRect[] {
  const map = container.getBoundingClientRect();
  const rects: DOMRect[] = [];
  for (const node of document.querySelectorAll(PILL_BLOCKERS.join(","))) {
    if (!(node instanceof HTMLElement || node instanceof SVGElement) || node.closest("[hidden]")) continue;
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") continue;
    const rect = node.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;
    if (rect.right < map.left || rect.left > map.right || rect.bottom < map.top || rect.top > map.bottom) continue;
    rects.push(new DOMRect(rect.x - 4, rect.y - 4, rect.width + 8, rect.height + 8));
  }
  return rects;
}

/**
 * Draw a label inside the map and off the header, notice, compare card, dock, and panel.
 * Flip the anchor toward the open side, then slide the box into the free rect.
 * Hide it when the point is off the map or no clear spot remains.
 */
function placeInView(
  node: HTMLElement,
  x: number,
  y: number,
  container: HTMLElement,
  blockers: DOMRect[],
  placed: DOMRect[],
  protect: boolean,
): void {
  node.dataset.anchorX = String(Math.round(x));
  node.dataset.anchorY = String(Math.round(y));
  const width = container.clientWidth;
  const height = container.clientHeight;
  if (x < -320 || y < -120 || x > width + 320 || y > height + 160) {
    node.hidden = true;
    return;
  }
  const map = container.getBoundingClientRect();
  const horizontal = x > width * 0.62 ? (["-100%", "-50%", "0%"] as const) : x < width * 0.38 ? (["0%", "-50%", "-100%"] as const) : (["-50%", "-100%", "0%"] as const);
  const vertical = y > height * 0.62 ? (["-120%", "12px"] as const) : y < 96 ? (["12px", "-120%"] as const) : (["-120%", "12px"] as const);
  const driftCap = protect ? 300 : 240;
  node.hidden = false;
  for (const ay of vertical) {
    for (const ax of horizontal) {
      node.style.transform = `translate(${x}px, ${y}px) translate(${ax}, ${ay})`;
      const box = node.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      let dx = 0;
      let dy = 0;
      if (box.left < map.left + 2) dx += map.left + 2 - box.left;
      if (box.right > map.right - 2) dx += map.right - 2 - box.right;
      if (box.top < map.top + 2) dy += map.top + 2 - box.top;
      if (box.bottom > map.bottom - 2) dy += map.bottom - 2 - box.bottom;
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const shifted = new DOMRect(box.x + dx, box.y + dy, box.width, box.height);
        const hit = blockers.find((block) => rectsOverlap(shifted, block)) ?? placed.find((pill) => rectsOverlap(shifted, pill));
        if (!hit) break;
        const push = separateBox(shifted, hit, map);
        dx += push.dx;
        dy += push.dy;
      }
      const shifted = new DOMRect(box.x + dx, box.y + dy, box.width, box.height);
      if (shifted.left < map.left + 2) dx += map.left + 2 - shifted.left;
      if (shifted.right > map.right - 2) dx += map.right - 2 - shifted.right;
      if (shifted.top < map.top + 2) dy += map.top + 2 - shifted.top;
      if (shifted.bottom > map.bottom - 2) dy += map.bottom - 2 - shifted.bottom;
      if (Math.hypot(dx, dy) > driftCap) continue;
      node.style.transform = `translate(${x + dx}px, ${y + dy}px) translate(${ax}, ${ay})`;
      const final = node.getBoundingClientRect();
      const inside = final.left >= map.left - 1 && final.top >= map.top - 1 && final.right <= map.right + 1 && final.bottom <= map.bottom + 1;
      const clear = !blockers.some((block) => rectsOverlap(final, block)) && !placed.some((pill) => rectsOverlap(final, pill));
      if (inside && clear && final.width > 2) return;
    }
  }
  if (protect) {
    let bestX = 0;
    let bestY = 0;
    let bestDist = Infinity;
    for (let py = 56; py < height - 28; py += 32) {
      for (let px = 28; px < width - 28; px += 40) {
        node.hidden = false;
        node.style.transform = `translate(${px}px, ${py}px) translate(-50%, -120%)`;
        const final = node.getBoundingClientRect();
        const inside = final.width > 2 && final.left >= map.left - 1 && final.top >= map.top - 1 && final.right <= map.right + 1 && final.bottom <= map.bottom + 1;
        const clear = inside && !blockers.some((block) => rectsOverlap(final, block)) && !placed.some((pill) => rectsOverlap(final, pill));
        if (!clear) continue;
        const dist = Math.hypot(px - x, py - y);
        if (dist < bestDist) {
          bestDist = dist;
          bestX = px;
          bestY = py;
        }
      }
    }
    if (bestDist < Infinity) {
      node.hidden = false;
      node.style.transform = `translate(${bestX}px, ${bestY}px) translate(-50%, -120%)`;
      return;
    }
  }
  node.hidden = true;
}

function separateBox(box: DOMRect, block: DOMRect, map: DOMRect): { dx: number; dy: number } {
  const options = [
    { dx: block.left - box.right - 2, dy: 0 },
    { dx: block.right - box.left + 2, dy: 0 },
    { dx: 0, dy: block.top - box.bottom - 2 },
    { dx: 0, dy: block.bottom - box.top + 2 },
  ];
  options.sort((a, b) => {
    const aInside = staysInside(box, a, map) ? 0 : 1;
    const bInside = staysInside(box, b, map) ? 0 : 1;
    return aInside - bInside || Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy);
  });
  return options[0] ?? { dx: 0, dy: 0 };
}

function staysInside(box: DOMRect, push: { dx: number; dy: number }, map: DOMRect): boolean {
  const left = box.left + push.dx;
  const top = box.top + push.dy;
  return left >= map.left + 1 && top >= map.top + 1 && left + box.width <= map.right - 1 && top + box.height <= map.bottom - 1;
}

function rectsOverlap(a: DOMRect, b: DOMRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function outerRings(geometry: { type: string; coordinates: unknown }): number[][][] {
  if (geometry.type === "Polygon" && Array.isArray(geometry.coordinates)) {
    const ring = geometry.coordinates[0];
    return Array.isArray(ring) ? [ring as number[][]] : [];
  }
  if (geometry.type === "MultiPolygon" && Array.isArray(geometry.coordinates)) {
    return (geometry.coordinates as unknown[]).flatMap((part) => {
      if (!Array.isArray(part) || !Array.isArray(part[0])) return [];
      return [part[0] as number[][]];
    });
  }
  return [];
}

function ribbonGeometry(points: THREE.Vector3[], halfWidth: number): THREE.BufferGeometry | null {
  if (points.length < 2) return null;
  const positions: number[] = [];
  const along: number[] = [];
  const index: number[] = [];
  const lengths = [0];
  for (let i = 1; i < points.length; i += 1) lengths.push(lengths[i - 1] + points[i].distanceTo(points[i - 1]));
  const total = lengths[lengths.length - 1] || 1;
  let previousSide: THREE.Vector3 | null = null;
  for (let i = 0; i < points.length; i += 1) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const dir = next.clone().sub(prev);
    dir.y = 0;
    if (dir.lengthSq() < 1) dir.set(1, 0, 0);
    dir.normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    if (previousSide && side.dot(previousSide) < 0) side.negate();
    previousSide = side.clone();
    side.multiplyScalar(halfWidth);
    const left = points[i].clone().add(side);
    const right = points[i].clone().sub(side);
    positions.push(left.x, left.y, left.z, right.x, right.y, right.z);
    const t = lengths[i] / total;
    along.push(t, t);
  }
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("along", new THREE.Float32BufferAttribute(along, 1));
  geometry.setIndex(index);
  return geometry;
}

const WHITE = whiteTexture();

function atlasUv(lon: number, lat: number, zoom: number): { u: number; v: number } {
  const n = 2 ** zoom;
  const x = ((lon + 180) / 360) * n;
  const rad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  const origin = tileXY(DEM_WEST, DEM_NORTH, zoom);
  const end = tileXY(DEM_EAST, DEM_SOUTH, zoom);
  return {
    u: (x - origin.x) / (end.x - origin.x + 1),
    v: (y - origin.y) / (end.y - origin.y + 1),
  };
}

function whiteTexture(): THREE.Texture {
  const data = new Uint8Array([232, 228, 216, 255]);
  const texture = new THREE.DataTexture(data, 1, 1);
  texture.needsUpdate = true;
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

function softwareRenderer(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl");
    // Chrome reports RENDERER as "WebKit WebGL"; only the debug extension names SwiftShader.
    const debug = gl?.getExtension("WEBGL_debug_renderer_info");
    const renderer = String((debug && gl?.getParameter(debug.UNMASKED_RENDERER_WEBGL)) || (gl?.getParameter(gl.RENDERER) ?? ""));
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return /swiftshader|llvmpipe|software/i.test(renderer);
  } catch {
    return false;
  }
}

/**
 * Open water and far ground around the elevation grid, 4000 km out. The terrain mesh already
 * draws the sea inside the grid, so the frame leaves a hole there instead of shading every pixel twice.
 * The hole is inset a little: the coarse mesh strides stop up to one cell short of the east and south edges.
 */
function seaFrame(grid: DemGrid): THREE.BufferGeometry {
  const inset = 0.2;
  const reach = 4_000_000;
  const nw = project(grid.west + inset, grid.north - inset);
  const se = project(grid.east - inset, grid.south + inset);
  const xs = [-reach, nw.x, se.x, reach];
  const zs = [-reach, nw.z, se.z, reach];
  const positions: number[] = [];
  for (const z of zs) for (const x of xs) positions.push(x, 0, z);
  const index: number[] = [];
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      if (r === 1 && c === 1) continue;
      const a = r * 4 + c;
      const b = a + 4;
      index.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  return geometry;
}

function ribbonMaterial(hex: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: displayColor(hex),
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

/** Convex ground ellipse. `length` is already clipped to a few kilometres. */
function coneGeometry(origin: THREE.Vector3, heading: number, length: number): THREE.BufferGeometry | null {
  if (length < 80) return null;
  const head = length * 0.62;
  const back = length * 0.38;
  const flank = Math.max(160, length * 0.28);
  const semiMajor = (head + back) / 2;
  const center = (head - back) / 2;
  const forward = new THREE.Vector3(Math.sin(heading), 0, -Math.cos(heading));
  const side = new THREE.Vector3(Math.cos(heading), 0, Math.sin(heading));
  const steps = 22;
  const positions = [origin.x, origin.y, origin.z];
  for (let i = 0; i <= steps; i += 1) {
    const theta = (i / steps) * Math.PI * 2;
    const along = center + semiMajor * Math.cos(theta);
    const across = flank * Math.sin(theta);
    const point = origin.clone().addScaledVector(forward, along).addScaledVector(side, across);
    positions.push(point.x, point.y, point.z);
  }
  const index: number[] = [];
  for (let i = 1; i <= steps; i += 1) index.push(0, i, i + 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  return geometry;
}

/** The first-visit tour sits on top of the map. The fly-in waits until it is closed. */
function tourIsOpen(): boolean {
  const tour = document.querySelector("[data-testid='tour']");
  return tour instanceof HTMLElement && !tour.hidden;
}

function smoothstep01(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

/** Absolute heat level, the same three colours as the legend. */
function levelHex(frp: number | null): number {
  const level = heatLevel(frp) ?? "low";
  return Number.parseInt(HEAT_LEVELS[level].color.slice(1), 16);
}

/** Hex is the colour we want on screen. The renderer writes linear values through unchanged. */
function writeDisplay(color: THREE.Color, hex: number): void {
  color.setRGB(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255, THREE.LinearSRGBColorSpace);
}

function displayColor(hex: number): THREE.Color {
  const color = new THREE.Color();
  writeDisplay(color, hex);
  return color;
}

function loadImage(url: string): Promise<ImageBitmap> {
  return fetch(url)
    .then((response) => {
      if (!response.ok) throw new Error(url);
      return response.blob();
    })
    .then((blob) => createImageBitmap(blob));
}
