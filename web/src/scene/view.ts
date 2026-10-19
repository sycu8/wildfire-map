import * as THREE from "three";
import { SATELLITE_VIEW_MAX_ZOOM } from "../config.ts";
import { columnHeightMeters, columnIntensity, withinColumnCap } from "../map/columns.ts";
import type { CameraTarget, LayerFlags, MapViewState } from "../map/adapter.ts";
import { emptyDem, loadDem, sampleDem, suppressSeaSpecks, type DemGrid } from "./dem.ts";
import { fireDiscRadius, rawDiscRadii, separatedHeatRadius } from "./heat.ts";
import { hotspotLabel, provinceAt, provinceFirePills, provinceLabel } from "./labels.ts";
import { clusterSpots, growRing, type FireEvent, type Spot } from "./events.ts";
import { FireBloom, GLOW_LAYER, OCCLUDER_LAYER, haloMaterial, pickQuality, poolMaterial, type SceneQuality } from "./glow.ts";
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

/** Metres are tiny next to a country-sized map, so ridges are stretched to read. */
const EXAG = 16;
/** Oblique enough that hazy far ridges and a strip of sky frame the land, as in the reference clip. */
const RAISED_PITCH = 62;

const RIBBON_VERT = `
attribute float along;
varying float vAlong;
void main() {
  vAlong = along;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const RIBBON_FRAG = `
precision highp float;
varying float vAlong;
uniform float uTime;
uniform vec3 uColor;
uniform float uAlpha;
uniform float uChevrons;
void main() {
  float chevron = fract(vAlong * 14.0 - uTime * 0.35);
  float mark = smoothstep(0.08, 0.28, chevron) * smoothstep(0.62, 0.4, chevron);
  vec3 color = mix(uColor, vec3(1.0, 0.86, 0.45), mark * uChevrons);
  gl_FragColor = vec4(color, uAlpha);
}
`;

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

type Patch = { key: string; mesh: THREE.Mesh };

type ColumnSpot = {
  lon: number;
  lat: number;
  frp: number | null;
  frpMax: number | null;
  count: number;
  provinceCode: string;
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
  private heatMesh: THREE.InstancedMesh | null = null;
  private haloMesh: THREE.InstancedMesh | null = null;
  private smokeMesh: THREE.InstancedMesh | null = null;
  private smokeFires: number[] = [];
  /** Kept across rebuilds: disposing the last user of a program deletes it, and every selection would recompile. */
  private readonly fire = createFireUniforms();
  private readonly markMaterials = { flame: flameMaterial(this.fire), halo: haloMaterial(), pool: poolMaterial(), smoke: smokeMaterial(this.fire), front: frontMaterial(this.fire), path: pathMaterial(this.fire) };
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
  private markRank: number[] = [];
  private heatSpots: ColumnSpot[] = [];
  private heatRadius = 0;
  private discRadii: number[] = [];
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
  private selectFire: (fire: { lon: number; lat: number; provinceCode: string }) => void = () => {};
  private raf = 0;
  /** Flames, smoke and the front flicker on their own throttled loop that repaints without counting as a settled frame. */
  private animRaf = 0;
  private animLast = 0;
  private frames = 0;
  private disposed = false;
  private clock = 0;
  private patchTimer = 0;
  private readonly atlasZ: number;
  private readonly stride: number;
  private readonly maxPatches: number;
  private readonly onClick: (event: MouseEvent) => void;
  private readonly onResize = () => this.resize();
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
    this.maxPatches = options.detail === "low" ? 4 : 12;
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
    this.sky.visible = false;
    this.scene.add(this.sky, this.terrain, this.fireRoot);
    this.flatten = 1;
    this.terrain.scale.y = 1;
    this.resize();
    this.applyCam(this.cam);
    this.markFrame(23.5);
    this.onClick = (event) => this.pick(event);
    this.container.addEventListener("click", this.onClick);
    this.unbindPointer = bindScenePointer({
      element: this.container,
      dom: this.renderer.domElement,
      camera: this.camera,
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

  onSelectFire(handler: (fire: { lon: number; lat: number; provinceCode: string }) => void): void {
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
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this.animRaf);
    this.container.removeEventListener("click", this.onClick);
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
    const mesh = new THREE.Mesh(geometry, this.terrainMaterial(null));
    mesh.frustumCulled = false;
    mesh.layers.enable(OCCLUDER_LAYER);
    this.base = mesh;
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

  private terrainMaterial(map: THREE.Texture | null): THREE.ShaderMaterial {
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...this.look,
        uMap: { value: map ?? WHITE },
        uImagery: { value: map ? 1 : 0 },
        uArtistic: { value: this.view?.mode === "artistic" ? 1 : 0 },
        uContours: { value: this.view?.layers.contours === false ? 0 : 1 },
        uTopo: { value: this.view?.mode === "artistic" ? 1 : 0 },
        uFlatten: { value: this.flatten },
      },
      vertexShader: TERRAIN_VERT,
      fragmentShader: TERRAIN_FRAG,
      // Phones skip the unsharp pass and the second grain octave: two fewer texture reads per pixel.
      defines: this.quality.tier === "low" ? { TERRAIN_LOW: 1 } : {},
    });
    material.toneMapped = false;
    material.userData.photo = Boolean(map);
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
    this.look.uFog.value.set(distance * 1.2, distance * 5.5);
    this.look.uFogMax.value = 0.5 * raised;
    this.look.uHeatGlow.value = this.glowing ? raised : 0;
    this.look.uBurnMix.value = Math.min(1, Math.max(0, this.flatten));
  }

  private syncColumns(): void {
    const show = this.view?.layers.hotspots !== false;
    const spots = show ? columnSpots(this.view) : [];
    const columns = this.drawsColumns(spots);
    this.columnSpots = columns ? spots : [];
    this.heatSpots = columns ? [] : spots;
    const binned = Boolean(this.view?.heat?.length) && !columns;
    const height = this.container.clientHeight || 560;
    this.heatRadius = binned ? separatedHeatRadius(spots) : 0;
    this.discRadii = binned
      ? []
      : rawDiscRadii(
          spots.map((spot) => ({
            lon: spot.lon,
            lat: spot.lat,
            intensity: columnIntensity({ frp: spot.frp, frpMax: spot.frpMax, count: spot.count }) ?? 0.4,
          })),
          height,
        );
    this.disposeInstances(this.columnMesh);
    this.columnMesh = null;
    this.disposeInstances(this.heatMesh);
    this.heatMesh = null;
    this.disposeInstances(this.haloMesh);
    this.haloMesh = null;
    this.disposeInstances(this.smokeMesh);
    this.smokeMesh = null;
    const glowing = this.glowMode();
    this.glowing = glowing && spots.length > 0;
    this.markRank = rankWeights(spots.map((spot) => columnIntensity({ frp: spot.frp, frpMax: spot.frpMax, count: spot.count }) ?? 0));
    this.splatGround(glowing ? spots : []);
    if (!spots.length) return;
    const segments = this.options.detail === "low" ? 12 : 16;
    let geometry: THREE.BufferGeometry;
    let material: THREE.Material;
    if (columns) {
      geometry = flameGeometry();
      material = this.markMaterials.flame;
    } else if (glowing) {
      geometry = new THREE.CylinderGeometry(1, 1, 1, segments);
      material = this.markMaterials.pool;
    } else {
      geometry = new THREE.CylinderGeometry(1, 1, 1, segments);
      const disc = new THREE.MeshBasicMaterial({
        color: displayColor(0xffffff),
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
        blending: THREE.NormalBlending,
      });
      disc.toneMapped = false;
      disc.onBeforeCompile = discRim;
      material = disc;
    }
    const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    this.fireRoot.add(mesh);
    if (glowing) {
      mesh.layers.enable(GLOW_LAYER);
      mesh.renderOrder = 6;
      const halo = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2), this.markMaterials.halo, spots.length);
      halo.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      halo.frustumCulled = false;
      halo.layers.enable(GLOW_LAYER);
      halo.renderOrder = 7;
      this.haloMesh = halo;
      this.fireRoot.add(halo);
    }
    if (columns) {
      this.columnMesh = mesh;
      this.smokeMesh = this.makeSmoke();
      this.placeColumns();
    } else {
      this.heatMesh = mesh;
      this.placeHeat();
    }
  }

  /** Smoke rises only from the hottest fires, three puffs each, so it reads as fire without muddying the map. */
  private makeSmoke(): THREE.InstancedMesh | null {
    const limit = this.options.detail === "low" ? 24 : 48;
    this.smokeFires = this.markRank
      .map((rank, index) => ({ rank, index }))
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
   * 5 km a sample, so at province zoom the same stretch turns ridges into spikes.
   */
  private lift(zoom = this.cam.zoom): number {
    const t = Math.min(1, Math.max(0, (zoom - 6) / 3));
    return this.flatten * (1 - 0.5 * t * t * (3 - 2 * t));
  }

  /** Raised satellite view: emissive marks, halos, ground light, and bloom. Flat and artistic keep plain discs. */
  private glowMode(): boolean {
    const state = this.view;
    return Boolean(state && !state.flat && state.mode !== "artistic");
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
  private metresPerPixel(): number {
    const distance = 1_520_000 * 2 ** (5 - this.cam.zoom);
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

  /** Same gate as MapLibre: raised satellite terrain, and at most 1200 spots or bins. */
  private drawsColumns(spots: ColumnSpot[]): boolean {
    const state = this.view;
    if (!state || state.flat || state.mode === "artistic" || !this.options.terrainTemplate) return false;
    return withinColumnCap(spots.length);
  }

  private disposeInstances(mesh: THREE.InstancedMesh | null): void {
    mesh?.removeFromParent();
    mesh?.geometry.dispose();
    const material = mesh?.material as THREE.Material | undefined;
    if (material && !Object.values(this.markMaterials).includes(material as THREE.ShaderMaterial)) material.dispose();
  }

  private placeColumns(): void {
    const mesh = this.columnMesh;
    if (!mesh) return;
    const dummy = this.discDummy;
    const color = this.discColor;
    const mpp = this.metresPerPixel();
    const near = Math.min(1, Math.max(0, (this.cam.zoom - 6) / 3));
    this.columnSpots.forEach((spot, index) => {
      const metres = sampleDem(this.grid, spot.lon, spot.lat);
      const intensity = columnIntensity({ frp: spot.frp, frpMax: spot.frpMax, count: spot.count });
      const full = columnHeightMeters(intensity);
      const rank = this.markRank[index] ?? 0.5;
      // A flame card sized in screen pixels, so a fire reads at the overview and stays a flame, not a tower, up close.
      const width = (4 + 4 * rank + 28 * near) * mpp;
      // Shorter at the country view, where rows of bins crowd together under the tilt and tall flames would fuse.
      const height = Math.min(Math.max(width * 1.4, full * 0.1), width * (1.7 + 0.5 * near));
      const radius = width * 0.5;
      const ground = metres * EXAG * this.lift();
      const p = project(spot.lon, spot.lat, ground);
      dummy.position.set(p.x, p.y, p.z);
      dummy.scale.set(width, height, width);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      writeDisplay(color, heatHex(rank));
      mesh.setColorAt(index, color);
      this.placeHalo(index, spot.lon, spot.lat, ground + radius * 0.6, Math.max(radius * 2.2, (3.5 + 4.5 * rank) * (1 + 0.35 * near) * mpp), color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.finishHalos();
    this.placeSmoke(mpp, near);
  }

  private placeSmoke(mpp: number, near: number): void {
    const smoke = this.smokeMesh;
    if (!smoke) return;
    const dummy = this.discDummy;
    this.smokeFires.forEach((fire, i) => {
      const spot = this.columnSpots[fire];
      const rank = this.markRank[fire] ?? 0.5;
      // Faded in from regional zoom: at the country view the puffs read as bubbles, not smoke.
      const size = (8 + 8 * rank + 26 * near) * mpp * Math.min(1, Math.max(0, (this.cam.zoom - 5.6) / 0.8));
      const ground = spot ? sampleDem(this.grid, spot.lon, spot.lat) * EXAG * this.lift() : 0;
      const p = spot ? project(spot.lon, spot.lat, ground + size * 0.9) : { x: 0, y: 0, z: 0 };
      dummy.position.set(p.x, p.y, p.z);
      dummy.scale.setScalar(spot && size > 0 ? size : 0);
      dummy.updateMatrix();
      for (let puff = 0; puff < 3; puff += 1) smoke.setMatrixAt(i * 3 + puff, dummy.matrix);
    });
    smoke.instanceMatrix.needsUpdate = true;
    if (smoke.instanceColor) smoke.instanceColor.needsUpdate = true;
  }

  /** Heat discs. Used whenever MapLibre would draw the heatmap instead of columns. */
  private placeHeat(): void {
    const mesh = this.heatMesh;
    if (!mesh) return;
    const dummy = this.discDummy;
    const color = this.discColor;
    const glowing = this.haloMesh != null;
    const mpp = this.metresPerPixel();
    const maxFrp = Math.max(1, ...this.heatSpots.map((spot) => spot.frp ?? 1));
    this.heatSpots.forEach((spot, index) => {
      const metres = sampleDem(this.grid, spot.lon, spot.lat);
      const intensity = columnIntensity({ frp: spot.frp, frpMax: spot.frpMax, count: spot.count }) ?? 0.4;
      const radius = this.heatRadius > 0 ? this.heatRadius : (this.discRadii[index] ?? fireDiscRadius(intensity));
      if (radius <= 0) {
        dummy.position.set(0, 0, 0);
        dummy.scale.set(0, 0, 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
        if (glowing) this.placeHalo(index, 0, 0, 0, 0, color);
        return;
      }
      // The terrain never flattens below 1.2% (tick), and at country scale depth cannot separate 60 m from a ridge.
      const ground = metres * EXAG * Math.max(0.012, this.lift());
      const p = project(spot.lon, spot.lat, ground + 60);
      dummy.position.set(p.x, p.y, p.z);
      dummy.scale.set(radius, 80, radius);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      if (glowing) {
        const rank = this.markRank[index] ?? 0.5;
        writeDisplay(color, heatHex(rank));
        this.placeHalo(index, spot.lon, spot.lat, ground + 200, Math.max(radius * 0.4, (2.5 + 3.5 * rank) * mpp), color);
      } else {
        writeDisplay(color, intensity / maxFrp > 0.66 ? 0xffd35a : intensity / maxFrp > 0.33 ? 0xff7a1a : 0xe24a12);
      }
      mesh.setColorAt(index, color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.finishHalos();
  }

  private syncOverlays(): void {
    for (const child of [...this.terrain.children]) {
      if (child.userData.kind === "burn" || child.userData.kind === "path" || child.userData.kind === "front") {
        child.removeFromParent();
        const mesh = child as THREE.Mesh;
        mesh.geometry?.dispose();
        const material = mesh.material as THREE.Material | undefined;
        if (material !== this.markMaterials.front && material !== this.markMaterials.path) material?.dispose();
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

  /** Keep the spread path from painting over itself inside a dense cluster. */
  private simplifyPath(spots: Spot[]): Spot[] {
    if (spots.length < 3) return spots;
    const distance = 1_520_000 * 2 ** (5 - this.cam.zoom);
    const fov = (this.camera.fov * Math.PI) / 180;
    const height = Math.max(1, this.container.clientHeight || 560);
    const step = ((2 * distance * Math.tan(fov / 2)) / height) * 8;
    const kept: Spot[] = [];
    for (const spot of spots) {
      const prev = kept[kept.length - 1];
      if (!prev) {
        kept.push(spot);
        continue;
      }
      const dx = (spot.lon - prev.lon) * 111_320 * Math.cos((spot.lat * Math.PI) / 180);
      const dy = (spot.lat - prev.lat) * 110_540;
      if (Math.hypot(dx, dy) >= step) kept.push(spot);
    }
    const last = spots[spots.length - 1];
    if (last && kept[kept.length - 1] !== last) kept.push(last);
    return kept;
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

  private addPath(event: FireEvent): void {
    const spots = [...event.spots].sort((a, b) => a.time - b.time);
    const span = (spots[spots.length - 1]?.time ?? 0) - (spots[0]?.time ?? 0);
    if (span < 60_000) return;
    const raw = this.simplifyPath(spots).map((spot) => {
      const p = project(spot.lon, spot.lat, sampleDem(this.grid, spot.lon, spot.lat) * EXAG + 90);
      return new THREE.Vector3(p.x, p.y, p.z);
    });
    const curvePoints = raw.length > 2 ? new THREE.CatmullRomCurve3(raw).getPoints(raw.length * 6) : raw;
    const flat = this.view?.flat || this.flattenGoal === 0;
    if (flat) {
      const geometry = ribbonGeometry(curvePoints, 1600);
      if (!geometry) return;
      const material = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: this.options.reducedMotion ? 0 : this.clock },
          uColor: { value: displayColor(0x3d342c) },
          uAlpha: { value: 0.82 },
          uChevrons: { value: 1 },
        },
        vertexShader: RIBBON_VERT,
        fragmentShader: RIBBON_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      material.toneMapped = false;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.userData.kind = "path";
      mesh.userData.time = material;
      mesh.renderOrder = 3;
      this.terrain.add(mesh);
      return;
    }
    const geometry = frontGeometry(curvePoints);
    if (!geometry) return;
    const mesh = new THREE.Mesh(geometry, this.markMaterials.path);
    mesh.userData.kind = "path";
    mesh.renderOrder = 3;
    this.terrain.add(mesh);
  }

  /**
   * The burning edge: the arc of the burn ring that faces the newest detections, draped on the
   * terrain and drawn a constant few pixels wide so it reads at any zoom.
   */
  private addFront(event: FireEvent): void {
    if (this.view?.flat || this.flattenGoal === 0) return;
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
    for (let i = 0; i < arc.length; i += 1) {
      const [lon, lat] = arc[i];
      const next = arc[i + 1];
      const steps = next ? Math.max(1, Math.ceil(Math.hypot(next[0] - lon, next[1] - lat) / 0.006)) : 1;
      for (let s = 0; s < steps; s += 1) {
        const t = s / steps;
        const x = next ? lon + (next[0] - lon) * t : lon;
        const y = next ? lat + (next[1] - lat) * t : lat;
        const p = project(x, y, sampleDem(this.grid, x, y) * EXAG + 120);
        points.push(new THREE.Vector3(p.x, p.y, p.z));
      }
    }
    const geometry = frontGeometry(points);
    if (!geometry) return;
    const mesh = new THREE.Mesh(geometry, this.markMaterials.front);
    mesh.userData.kind = "front";
    mesh.renderOrder = 4;
    mesh.layers.enable(GLOW_LAYER);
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
    for (const feature of this.view?.provinces.features ?? []) {
      for (const ring of outerRings(feature.geometry)) {
        if (ring.every((pair) => (pair?.[0] ?? 0) > 110)) offshore.push(ring);
        for (let i = 1; i < ring.length; i += 1) {
          const a = ring[i - 1];
          const b = ring[i];
          if (!a || !b) continue;
          const pa = project(a[0], a[1], sampleDem(this.grid, a[0], a[1]) * EXAG + 30);
          const pb = project(b[0], b[1], sampleDem(this.grid, b[0], b[1]) * EXAG + 30);
          segments.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z);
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
  }

  private disposePatch(patch: Patch): void {
    patch.mesh.removeFromParent();
    patch.mesh.geometry.dispose();
    const material = patch.mesh.material as THREE.ShaderMaterial;
    const index = this.materials.indexOf(material);
    if (index >= 0) this.materials.splice(index, 1);
    const map = material.uniforms.uMap?.value as THREE.Texture | undefined;
    if (map && map !== WHITE) map.dispose();
    material.dispose();
  }

  private syncPatches(now: number): void {
    // Detail only pays off at rest: each patch shades its ground again, and mid-flight nobody sees it.
    for (const patch of this.patches.values()) patch.mesh.visible = !this.flight && patch.mesh.userData.ready === true;
    if (this.flight) return;
    const wanted = Math.round(this.cam.zoom + 0.5);
    if (wanted <= this.atlasZ) {
      this.dropPatches();
      return;
    }
    if (now - this.patchTimer < 500) return;
    this.patchTimer = now;
    const zoom = Math.max(this.atlasZ + 1, Math.min(this.options.imageryMaxZoom, wanted));
    const keys = new Set<string>();
    const seeds: { lon: number; lat: number }[] = [{ lon: this.cam.lon, lat: this.cam.lat }];
    if (this.view?.selected) {
      for (const event of this.events) {
        if (event.provinceCode === this.view.selected && event.spots[0]) seeds.push(event.spots[0]);
      }
    }
    // Each patch shades its ground a second time over the base, so the budget goes to the tiles
    // nearest each seed (the view centre first), not to whichever row of the 3x3 comes first.
    for (const seed of seeds) {
      const n = 2 ** zoom;
      const fx = ((seed.lon + 180) / 360) * n;
      const fy = ((1 - Math.asinh(Math.tan((seed.lat * Math.PI) / 180)) / Math.PI) / 2) * n;
      const near: { key: string; d: number }[] = [];
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const x = Math.floor(fx) + dx;
          const y = Math.floor(fy) + dy;
          if (x < 0 || y < 0) continue;
          if (!this.tileHasLand(tileBounds(x, y, zoom))) continue;
          near.push({ key: `${zoom}/${x}/${y}`, d: Math.hypot(x + 0.5 - fx, y + 0.5 - fy) });
        }
      }
      near.sort((a, b) => a.d - b.d);
      for (const item of near) {
        if (keys.size >= this.maxPatches) break;
        keys.add(item.key);
      }
    }
    for (const [key, patch] of this.patches) {
      if (keys.has(key)) continue;
      this.disposePatch(patch);
      this.patches.delete(key);
    }
    for (const key of keys) {
      if (this.patches.has(key)) continue;
      const [z, x, y] = key.split("/").map(Number);
      this.patches.set(key, { key, mesh: this.makePatch(z, x, y) });
    }
  }

  private makePatch(z: number, x: number, y: number): THREE.Mesh {
    const bounds = tileBounds(x, y, z);
    const seg = this.options.detail === "low" ? 10 : 22;
    const positions = new Float32Array((seg + 1) * (seg + 1) * 3);
    const uvs = new Float32Array((seg + 1) * (seg + 1) * 2);
    const elev = new Float32Array((seg + 1) * (seg + 1));
    const rim = new Float32Array((seg + 1) * (seg + 1));
    const index: number[] = [];
    const at = (c: number, r: number) => r * (seg + 1) + c;
    for (let r = 0; r <= seg; r += 1) {
      for (let c = 0; c <= seg; c += 1) {
        const pad = 0.02;
        const u = (c / seg) * (1 + pad * 2) - pad;
        const v = (r / seg) * (1 + pad * 2) - pad;
        const lon = bounds.west + (bounds.east - bounds.west) * u;
        const lat = bounds.north - (bounds.north - bounds.south) * v;
        const metres = sampleDem(this.grid, lon, lat);
        const p = project(lon, lat, metres * EXAG);
        const i = at(c, r);
        positions[i * 3] = p.x;
        positions[i * 3 + 1] = p.y;
        positions[i * 3 + 2] = p.z;
        elev[i] = metres;
        rim[i] = 1;
        uvs[i * 2] = Math.min(1, Math.max(0, c / seg));
        uvs[i * 2 + 1] = Math.min(1, Math.max(0, r / seg));
      }
    }
    for (let r = 0; r < seg; r += 1) {
      for (let c = 0; c < seg; c += 1) {
        const a = at(c, r);
        const b = at(c + 1, r);
        const d = at(c, r + 1);
        const e = at(c + 1, r + 1);
        index.push(a, d, b, b, d, e);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geometry.setAttribute("elev", new THREE.BufferAttribute(elev, 1));
    geometry.setAttribute("rim", new THREE.BufferAttribute(rim, 1));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, this.terrainMaterial(null));
    mesh.frustumCulled = false;
    mesh.layers.enable(OCCLUDER_LAYER);
    // Before the base mesh: the offset still wins the depth test, and the base is not shaded underneath.
    mesh.renderOrder = -1;
    mesh.visible = false;
    const material = mesh.material as THREE.ShaderMaterial;
    material.polygonOffset = true;
    material.polygonOffsetFactor = -1;
    material.polygonOffsetUnits = -1;
    this.terrain.add(mesh);
    const imagery = tileUrl(this.options.imageryTemplate, z, x, y);
    void this.loadTile(imagery)
      .then((img) => {
        if (this.disposed || !img) {
          mesh.removeFromParent();
          return;
        }
        const texture = new THREE.Texture(img);
        texture.colorSpace = THREE.NoColorSpace;
        this.sharpen(texture);
        texture.needsUpdate = true;
        material.userData.photo = true;
        material.uniforms.uMap.value = texture;
        material.uniforms.uImagery.value = this.view?.layers.imagery === false ? 0 : 1;
        mesh.userData.ready = true;
        mesh.visible = !this.flight;
        this.requestDraw();
      });
    const terrain = this.options.terrainTemplate;
    if (terrain && terrain.startsWith("/") && z <= this.options.terrainMaxZoom) {
      void this.refineHeights(mesh, tileUrl(terrain, z, x, y), bounds, seg);
    }
    return mesh;
  }

  private async refineHeights(mesh: THREE.Mesh, url: string, bounds: { west: number; east: number; north: number; south: number }, seg: number): Promise<void> {
    try {
      const img = await loadImage(url);
      if (this.disposed) return;
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      const pixels = ctx.getImageData(0, 0, img.width, img.height).data;
      const position = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
      const elev = mesh.geometry.getAttribute("elev") as THREE.BufferAttribute;
      for (let r = 0; r <= seg; r += 1) {
        for (let c = 0; c <= seg; c += 1) {
          const px = Math.min(img.width - 1, Math.round((c / seg) * (img.width - 1)));
          const py = Math.min(img.height - 1, Math.round((r / seg) * (img.height - 1)));
          const offset = (py * img.width + px) * 4;
          const metres = Math.max(0, pixels[offset] * 256 + pixels[offset + 1] + pixels[offset + 2] / 256 - 32768);
          const lon = bounds.west + ((bounds.east - bounds.west) * c) / seg;
          const lat = bounds.north - ((bounds.north - bounds.south) * r) / seg;
          const p = project(lon, lat, metres * EXAG);
          const i = r * (seg + 1) + c;
          position.setXYZ(i, p.x, p.y, p.z);
          elev.setX(i, metres);
        }
      }
      position.needsUpdate = true;
      elev.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
    } catch {
      /* Same-origin tiles are optional. The baked grid stays. */
    }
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
    const counted = this.events.flatMap((event) => event.spots);
    const ranked = provinceFirePills(counted, 400);
    const byCode = new Map(ranked.map((pill) => [pill.code, pill]));
    const labels = this.view?.labels ?? [];
    const islandCodes = new Set(labels.map((label) => label.code));
    for (const label of labels) {
      const fullName = label.title || label.text;
      const shortName = label.text;
      const open = !narrow || this.openIslandLabels.has(label.code);
      const shownName = open ? fullName : shortName;
      const fires = byCode.get(label.code);
      const text = fires ? hotspotLabel({ name: shownName, count: fires.count, lang }) : shownName;
      const title = fires ? hotspotLabel({ name: fullName, count: fires.count, lang }) : fullName;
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
      const text = hotspotLabel({ name, count: pill.count, lang });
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
      const metres = sampleDem(this.grid, item.lon, item.lat);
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
      if (!node.hidden) placed.push(node.getBoundingClientRect());
    });
  }

  private pick(event: MouseEvent): void {
    if (this.skipClick) {
      this.skipClick = false;
      return;
    }
    const target = event.target;
    if (!(target instanceof Element)) return;
    const pill = target.closest(".pill");
    if (pill instanceof HTMLElement && pill.dataset.province) {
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
        this.selectFire({ lon: spot.lon, lat: spot.lat, provinceCode: spot.provinceCode });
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

  private warmTiles(cam: Cam): void {
    const zoom = Math.max(6, Math.min(this.options.imageryMaxZoom, Math.round(cam.zoom + 1)));
    const tile = tileXY(cam.lon, cam.lat, zoom);
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const x = tile.x + dx;
        const y = tile.y + dy;
        if (x < 0 || y < 0) continue;
        void this.loadTile(tileUrl(this.options.imageryTemplate, zoom, x, y));
      }
    }
  }

  private loadTile(url: string): Promise<ImageBitmap | null> {
    const cached = this.images.get(url);
    if (cached) return cached;
    const job = loadImage(url).then(
      (img) => img,
      () => null,
    );
    this.images.set(url, job);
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
    this.placeHeat();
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
    if (moving) this.requestDraw();
    this.scheduleAnim();
  };

  /** Software GL takes ~100 ms a frame at desktop size, so it keeps still flames like reduced motion. */
  private animates(): boolean {
    if (this.software || this.options.reducedMotion || !this.glowing) return false;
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
    const distance = 1_520_000 * 2 ** (5 - cam.zoom);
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

function columnSpots(state: MapViewState | null): ColumnSpot[] {
  if (!state) return [];
  if (state.heat?.length) {
    return state.heat
      .filter((bin) => Number.isFinite(bin.lon) && Number.isFinite(bin.lat))
      .map((bin) => ({
        lon: bin.lon,
        lat: bin.lat,
        frp: bin.frp,
        frpMax: bin.frpMax ?? null,
        count: bin.count,
        provinceCode: "",
      }));
  }
  return state.fires
    .filter((fire) => Number.isFinite(fire.lon) && Number.isFinite(fire.lat))
    .map((fire) => ({
      lon: fire.lon,
      lat: fire.lat,
      frp: fire.frp,
      frpMax: null,
      count: 1,
      provinceCode: fire.provinceCode,
    }));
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

const PILL_BLOCKERS = [".dock", ".compare", ".map-credit", ".panel", ".topbar", ".firms-row", ".disclaimer", ".legend"];

function pillBlockers(container: HTMLElement): DOMRect[] {
  const map = container.getBoundingClientRect();
  const rects: DOMRect[] = [];
  for (const node of document.querySelectorAll(PILL_BLOCKERS.join(","))) {
    if (!(node instanceof HTMLElement) || node.hidden) continue;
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
  for (let i = 0; i < points.length; i += 1) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const dir = next.clone().sub(prev);
    dir.y = 0;
    if (dir.lengthSq() < 1) dir.set(1, 0, 0);
    dir.normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(halfWidth);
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
  });
}

/** Brand heat steps for the raised marks: amber for the hottest, ember for the quietest. */
function heatHex(rank: number): number {
  if (rank > 0.86) return 0xfec44f;
  if (rank > 0.5) return 0xfe9929;
  return 0xd95f0e;
}

/** The first-visit tour sits on top of the map. The fly-in waits until it is closed. */
function tourIsOpen(): boolean {
  const tour = document.querySelector("[data-testid='tour']");
  return tour instanceof HTMLElement && !tour.hidden;
}

/** Saturated middle, darker rim, so overlapping discs do not bloom into one slab. */
function discRim(shader: { vertexShader: string; fragmentShader: string }): void {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying float vDisc;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\n\tvDisc = length(position.xz);");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying float vDisc;")
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
	float rim = smoothstep(0.78, 1.0, vDisc);
	diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.32, 0.10, 0.04), rim);
	diffuseColor.a *= mix(1.0, 0.7, rim);`,
    );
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
