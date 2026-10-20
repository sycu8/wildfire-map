import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { DeepDive, SceneGrids } from "../types.ts";
import { frameStats, FrameWindow, type FrameStats } from "./bench.ts";
import { fauna } from "./fauna.ts";
import { buildField, fieldTextureData, FRONT_BAND, HISTORY, nowWeight, rng, sitesByArrival, type Site } from "./field.ts";
import { fireFx } from "./fx.ts";
import { DRAW_CALL_CAP, FrameMonitor, nextDegrade, PARTICLE_CAP, pickTier, readDeviceHints, settingsFor, type Tier, type TierSettings } from "./quality.ts";
import { fieldTexture, HeightField, imageryTexture, makeFrame, sceneUniforms, skyMesh, terrainMesh } from "./terrain.ts";
import { vegetation } from "./vegetation.ts";

export type SceneStats = {
  tier: Tier;
  pixelRatio: number;
  drawCalls: number;
  triangles: number;
  particles: number;
  trees: number;
  billboards: number;
  fps: number;
  frameMs: number;
  degraded: string[];
  imageryTiles: number;
  renderer: string;
};

export type BenchResult = FrameStats & { seconds: number; tier: Tier; pixelRatio: number; drawCalls: number; triangles: number; width: number; height: number; renderer: string };

export type FireScene = {
  setProgress(progress: number): void;
  readonly progress: number;
  play(): void;
  pause(): void;
  readonly playing: boolean;
  resetView(): void;
  benchmark(seconds?: number): Promise<BenchResult>;
  stats(): SceneStats;
  dispose(): void;
};

export type SceneOptions = {
  dive: DeepDive;
  grids: SceneGrids;
  reducedMotion: boolean;
  onProgress?: (progress: number, playing: boolean) => void;
};

const TIMELINE_SECONDS = 16;
const INTENSITY = { low: 0, medium: 0.5, high: 1 } as const;

function shuffle<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

function tierOverride(): Tier | null {
  const value = new URLSearchParams(location.search).get("quality");
  return value === "high" || value === "mid" || value === "low" ? value : null;
}

/**
 * The local 3D scene of one verified fire: Copernicus DEM relief draped with Landsat imagery,
 * WorldCover-driven trees, and flames, smoke, and a burn scar that follow the estimated timeline.
 * Imported on demand; three.js never ships with the first paint.
 */
export async function mountFireScene(host: HTMLElement, options: SceneOptions): Promise<FireScene> {
  const { dive, grids, reducedMotion } = options;
  const canvas = document.createElement("canvas");
  canvas.className = "dive-canvas";
  host.prepend(canvas);
  const probe = canvas.getContext("webgl2", { antialias: false, powerPreference: "high-performance" });
  if (!probe) {
    canvas.remove();
    throw new Error("webgl2 unavailable");
  }
  const hints = readDeviceHints(probe);
  const forced = tierOverride();
  const tier = forced ?? pickTier(hints);
  let settings: TierSettings = settingsFor(tier, hints.devicePixelRatio);
  const renderer = new THREE.WebGLRenderer({ canvas, context: probe, antialias: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(settings.pixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.info.autoReset = true;

  const frame = makeFrame(grids.bbox);
  const heights = HeightField.fromGrids(frame, grids.dem);
  const nowMs = Date.parse(dive.generatedAt) || Date.now();
  const field = buildField({
    bbox: grids.bbox,
    size: settings.fieldSize,
    points: dive.points.map((point) => ({ lon: point.lon, lat: point.lat, timeMs: Date.parse(point.timeUtc) })),
    nowMs,
    projection: dive.projection ? { fromLon: dive.projection.from.lon, fromLat: dive.projection.from.lat, ring: dive.projection.ring } : null,
  });
  const uniforms = sceneUniforms(frame);
  uniforms.uField.value = fieldTexture(field.size, fieldTextureData(field));
  uniforms.uBand.value = FRONT_BAND;
  uniforms.uSmolder.value = dive.severity.state === "smoldering_risk" ? 1 : 0;
  const windTo = ((dive.weather?.windToDeg ?? dive.projection?.headingDeg ?? 45) * Math.PI) / 180;
  const wind = { x: Math.sin(windTo), z: -Math.cos(windTo) };
  uniforms.uWind.value.set(wind.x, wind.z);

  const abort = new AbortController();
  const imagery = await imageryTexture(grids, settings.tier === "low" ? 768 : 1024, abort.signal);
  imagery.texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());

  const scene = new THREE.Scene();
  const random = rng(0x5eed + dive.id.length * 977);
  const terrain = terrainMesh(heights, settings.terrainStep, imagery.texture, uniforms);
  scene.add(skyMesh(uniforms), terrain);

  const flameSites = shuffle(sitesByArrival(field, settings.flames, random, 40, nowWeight), random);
  const centroid = dive.points.reduce((sum, point) => ({ lon: sum.lon + point.lon / dive.points.length, lat: sum.lat + point.lat / dive.points.length }), { lon: 0, lat: 0 });
  const fallback = frame.toLocal(dive.points.length ? centroid.lon : dive.center.lon, dive.points.length ? centroid.lat : dive.center.lat);
  // The newest burning edge, else the newest burn: where the camera starts and the 3D trees grow.
  const recent = flameSites.filter((site) => site.arrival <= HISTORY && site.arrival > HISTORY - FRONT_BAND * 3);
  const anchor = recent.length ? recent : flameSites.filter((site) => site.arrival <= HISTORY);
  const focus = anchor.length
    ? frame.fromUv(anchor.reduce((sum, site) => sum + site.u, 0) / anchor.length, anchor.reduce((sum, site) => sum + site.v, 0) / anchor.length)
    : fallback;
  const land = { frame, heights, field, cover: grids.cover };
  const nearRadius = settings.tier === "low" ? 750 : settings.tier === "mid" ? 950 : 1150;
  const trees = vegetation(land, focus, settings.nearTrees, settings.farTrees, nearRadius, 3600, random, uniforms);
  scene.add(trees.near, trees.far);

  const fx = fireFx(flameSites, settings.smoke, frame, heights, uniforms, INTENSITY[dive.severity.intensity], dive.weather?.windKmh ?? 5, random);
  scene.add(fx.halos, fx.smoke, fx.flames);
  const animals = fauna(heights, settings.birds, settings.animals, wind, random, { uTime: uniforms.uTime, uPxToWorld: uniforms.uPxToWorld });
  scene.add(animals.birds, animals.animals);
  animals.setVisible(!reducedMotion);

  const allocated = { flames: fx.counts.flames, smoke: fx.counts.smoke, trees: trees.counts.near, billboards: trees.counts.far };
  const particles = (): number => (fx.flames.geometry as THREE.InstancedBufferGeometry).instanceCount + (fx.smoke.geometry as THREE.InstancedBufferGeometry).instanceCount + settings.birds + settings.animals;

  const camera = new THREE.PerspectiveCamera(42, 1, 5, 60000);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = !reducedMotion;
  controls.dampingFactor = 0.08;
  controls.minDistance = 180;
  controls.maxDistance = Math.max(frame.widthM, frame.heightM) * 1.1;
  controls.maxPolarAngle = 1.42;
  controls.screenSpacePanning = false;
  controls.zoomToCursor = true;

  const groundAt = (x: number, z: number): number => heights.at(x, z);
  function home(): void {
    const tx = focus.x;
    const tz = focus.z;
    controls.target.set(tx, groundAt(tx, tz) + 20, tz);
    // Side-on to the wind so the smoke leans across the view, a little behind the fire.
    const side = { x: -wind.z, z: wind.x };
    const distance = 1500;
    const elevation = 0.4;
    camera.position.set(
      tx + (side.x * 0.92 - wind.x * 0.4) * distance * Math.cos(elevation),
      controls.target.y + distance * Math.sin(elevation),
      tz + (side.z * 0.92 - wind.z * 0.4) * distance * Math.cos(elevation),
    );
    controls.update();
  }
  home();

  // With no projected spread the timeline ends at the last detection.
  const end = dive.projection ? 1 : HISTORY;
  let progress = HISTORY;
  let playing = false;
  let time = 7.3;
  let width = 0;
  let height = 0;
  let drawCalls = 0;
  let triangles = 0;
  const degraded: string[] = [];
  const live = new FrameWindow(90);
  const monitor = new FrameMonitor(40);
  let benchDeltas: number[] | null = null;
  let benchOrbit: ((dt: number) => void) | null = null;

  function resize(): void {
    const rect = host.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    if (w === width && h === height) return;
    width = w;
    height = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (reducedMotion) render();
  }

  function render(): void {
    uniforms.uTime.value = time;
    uniforms.uProgress.value = progress;
    uniforms.uPxToWorld.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, height);
    const front = fx.front(progress, FRONT_BAND);
    if (front) {
      uniforms.uFirePos.value.set(front.x, front.y + 60, front.z);
      uniforms.uFireGlow.value = Math.min(1, 0.35 + front.share * 12);
    } else uniforms.uFireGlow.value = 0;
    fx.updateSmoke(progress, FRONT_BAND, time, uniforms.uSmolder.value);
    animals.update(time, front, (rand) => {
      const ahead = flameSites.filter((site) => site.arrival > progress && site.arrival < progress + 0.08);
      const site: Site | undefined = ahead[Math.floor(rand() * ahead.length)];
      return site ? frame.fromUv(site.u, site.v) : null;
    });
    const floor = groundAt(camera.position.x, camera.position.z) + 35;
    if (camera.position.y < floor) camera.position.y = floor;
    const half = { x: frame.widthM / 2, z: frame.heightM / 2 };
    controls.target.x = Math.max(-half.x, Math.min(half.x, controls.target.x));
    controls.target.z = Math.max(-half.z, Math.min(half.z, controls.target.z));
    renderer.render(scene, camera);
    drawCalls = renderer.info.render.calls;
    triangles = renderer.info.render.triangles;
  }

  function degrade(): void {
    const step = nextDegrade(settings);
    if (!step) return;
    if (step.kind === "tier") {
      const pixelRatio = settings.pixelRatio;
      settings = { ...settingsFor(step.tier, 1), pixelRatio };
      (trees.near.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.min(allocated.trees, settings.nearTrees);
      (trees.far.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.min(allocated.billboards, settings.farTrees);
      (fx.flames.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.min(allocated.flames, settings.flames);
      (fx.smoke.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.min(allocated.smoke, settings.smoke);
      degraded.push(`tier:${step.tier}`);
    } else {
      settings = { ...settings, pixelRatio: step.value };
      renderer.setPixelRatio(step.value);
      width = 0;
      resize();
      degraded.push(`pixel-ratio:${step.value}`);
    }
    publish();
  }

  let lastPublish = 0;
  function publish(): void {
    const stats = live.stats();
    host.dataset.tier = settings.tier;
    host.dataset.drawCalls = String(drawCalls);
    host.dataset.particles = String(particles());
    host.dataset.fps = String(stats.fps);
    host.dataset.frameMs = String(stats.p50Ms);
    host.dataset.degraded = degraded.join(",");
  }

  let raf = 0;
  let last = 0;
  let visible = true;
  let onscreen = true;
  let looping = false;

  function tick(now: number): void {
    raf = 0;
    if (!shouldLoop()) {
      looping = false;
      return;
    }
    raf = requestAnimationFrame(tick);
    const dt = last ? now - last : 16;
    last = now;
    live.push(dt);
    if (benchDeltas) {
      benchDeltas.push(dt);
      benchOrbit?.(dt);
    } else if (!reducedMotion && !forced && monitor.push(dt)) degrade();
    if (!reducedMotion) time += Math.min(dt, 100) / 1000;
    if (playing) {
      progress += Math.min(dt, 100) / 1000 / TIMELINE_SECONDS;
      if (progress >= end) {
        progress = end;
        playing = false;
      }
      options.onProgress?.(progress, playing);
    }
    controls.update();
    render();
    if (now - lastPublish > 500) {
      lastPublish = now;
      publish();
    }
  }

  function shouldLoop(): boolean {
    if (benchDeltas) return visible;
    return visible && onscreen && (!reducedMotion || playing);
  }

  function wake(): void {
    if (looping || !shouldLoop()) return;
    looping = true;
    last = 0;
    raf = requestAnimationFrame(tick);
  }

  const onChange = (): void => {
    if (!looping) render();
  };
  controls.addEventListener("change", onChange);
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);
  const intersection = new IntersectionObserver((entries) => {
    onscreen = entries.some((entry) => entry.isIntersecting);
    wake();
  });
  intersection.observe(host);
  const onVisibility = (): void => {
    visible = document.visibilityState === "visible";
    wake();
  };
  document.addEventListener("visibilitychange", onVisibility);
  const onLost = (event: Event): void => {
    event.preventDefault();
    host.dataset.ready = "lost";
  };
  canvas.addEventListener("webglcontextlost", onLost);

  resize();
  render();
  publish();
  host.dataset.ready = "true";
  host.dataset.drawCap = String(DRAW_CALL_CAP);
  host.dataset.particleCap = String(PARTICLE_CAP);
  host.dataset.imageryTiles = String(imagery.tiles);
  wake();

  if (new URLSearchParams(location.search).has("scene-debug")) {
    (window as unknown as { __fireScene?: unknown }).__fireScene = { scene, camera, controls, uniforms, renderer, render, field, focus };
  }

  return {
    setProgress(value) {
      progress = Math.min(end, Math.max(0, value));
      if (!looping) render();
    },
    get progress() {
      return progress;
    },
    play() {
      if (progress >= end - 0.001) progress = 0;
      playing = true;
      options.onProgress?.(progress, playing);
      wake();
    },
    pause() {
      playing = false;
      options.onProgress?.(progress, playing);
    },
    get playing() {
      return playing;
    },
    resetView() {
      home();
      if (!looping) render();
    },
    benchmark(seconds = 8) {
      return new Promise<BenchResult>((resolve) => {
        const start = camera.position.clone();
        const target = controls.target.clone();
        const offset = start.clone().sub(target);
        let angle = 0;
        benchDeltas = [];
        benchOrbit = (dt) => {
          angle += (Math.min(dt, 100) / 1000) * ((Math.PI * 2) / seconds);
          camera.position.copy(target).add(offset.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), angle));
        };
        wake();
        window.setTimeout(() => {
          const deltas = benchDeltas ?? [];
          benchDeltas = null;
          benchOrbit = null;
          camera.position.copy(start);
          controls.update();
          if (!looping) render();
          const result: BenchResult = {
            ...frameStats(deltas.slice(3)),
            seconds,
            tier: settings.tier,
            pixelRatio: settings.pixelRatio,
            drawCalls,
            triangles,
            width: Math.round(width * settings.pixelRatio),
            height: Math.round(height * settings.pixelRatio),
            renderer: hints.renderer,
          };
          host.dataset.bench = JSON.stringify(result);
          resolve(result);
        }, seconds * 1000);
      });
    },
    stats() {
      const live_ = live.stats();
      return {
        tier: settings.tier,
        pixelRatio: settings.pixelRatio,
        drawCalls,
        triangles,
        particles: particles(),
        trees: (trees.near.geometry as THREE.InstancedBufferGeometry).instanceCount,
        billboards: (trees.far.geometry as THREE.InstancedBufferGeometry).instanceCount,
        fps: live_.fps,
        frameMs: live_.p50Ms,
        degraded: [...degraded],
        imageryTiles: imagery.tiles,
        renderer: hints.renderer,
      };
    },
    dispose() {
      abort.abort();
      if (raf) cancelAnimationFrame(raf);
      controls.removeEventListener("change", onChange);
      controls.dispose();
      resizeObserver.disconnect();
      intersection.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("webglcontextlost", onLost);
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        mesh.geometry?.dispose();
        const material = mesh.material as THREE.Material | undefined;
        material?.dispose();
      });
      imagery.texture.dispose();
      uniforms.uField.value?.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
