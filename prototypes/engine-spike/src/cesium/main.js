import "../styles.css";
import "cesium/Build/Cesium/Widgets/widgets.css";
import {
  Cartesian3,
  Cartographic,
  ClassificationType,
  Color,
  Credit,
  CustomHeightmapTerrainProvider,
  EasingFunction,
  ImageryLayer,
  Ion,
  Math as CesiumMath,
  PointPrimitiveCollection,
  PolygonHierarchy,
  PolylineGlowMaterialProperty,
  UrlTemplateImageryProvider,
  Viewer,
  WebMercatorTilingScheme,
} from "cesium";
import { FLY, GIBS_ATTRIBUTION, GIBS_TILES, TERRAIN_ATTRIBUTION, VIEW } from "../constants.js";
import { installMetrics, markReady, webglRenderer } from "../metrics.js";
import { mountShell } from "../shell.js";
import { buildPoints, loadFires, visibleUntil } from "../points.js";
import { CESIUM_GRID, cesiumHeightmap, elevationAlong, sampleLonLat } from "../terrain.js";

Ion.defaultAccessToken = "";

installMetrics("cesium");

const credit = new Credit(
  `${GIBS_ATTRIBUTION} ${TERRAIN_ATTRIBUTION}`,
  true,
);

const terrainProvider = new CustomHeightmapTerrainProvider({
  width: CESIUM_GRID,
  height: CESIUM_GRID,
  tilingScheme: new WebMercatorTilingScheme(),
  credit,
  callback: (x, y, level) => cesiumHeightmap(x, y, level),
});

const viewer = new Viewer("map", {
  baseLayer: new ImageryLayer(
    new UrlTemplateImageryProvider({
      url: GIBS_TILES,
      credit,
      maximumLevel: 14,
    }),
  ),
  baseLayerPicker: false,
  terrainProvider,
  geocoder: false,
  homeButton: false,
  sceneModePicker: false,
  navigationHelpButton: false,
  animation: false,
  timeline: false,
  fullscreenButton: false,
  infoBox: false,
  selectionIndicator: false,
  creditContainer: "credit",
  useBrowserRecommendedResolution: false,
  skyBox: false,
  contextOptions: {
    webgl: { preserveDrawingBuffer: true, alpha: false },
  },
});

viewer.scene.globe.enableLighting = false;
viewer.scene.verticalExaggeration = 1.4;
viewer.scene.globe.maximumScreenSpaceError = 4;
viewer.scene.backgroundColor = Color.fromCssColorString("#d7cbb8");
viewer.scene.globe.baseColor = Color.fromCssColorString("#d7cbb8");
viewer.clock.shouldAnimate = false;

function setCamera(lon, lat, height, heading, pitch) {
  viewer.camera.setView({
    destination: Cartesian3.fromDegrees(lon, lat, height),
    orientation: {
      heading: CesiumMath.toRadians(heading),
      pitch: CesiumMath.toRadians(pitch),
      roll: 0,
    },
  });
}

setCamera(VIEW.center[0], VIEW.center[1] - 1.4, 820000, VIEW.bearing, -32);

const pointsPrimitive = viewer.scene.primitives.add(new PointPrimitiveCollection());
let active = [];
let followTime = true;
let pathEntity;
let scarEntity;
let glowEntity;
let pathHeights = [];

function syncPoints(frac) {
  const shown = followTime ? visibleUntil(active, frac, windowData) : active;
  const visible = new Set(shown);
  for (let i = 0; i < pointsPrimitive.length; i += 1) {
    const primitive = pointsPrimitive.get(i);
    primitive.show = visible.has(primitive.id);
  }
}

function syncPath(frac) {
  if (!glowEntity) return;
  const t = windowData.window.startMs + frac * (windowData.window.endMs - windowData.window.startMs);
  const sliced = windowData.incident.path.filter((point) => point[2] <= t);
  const line = sliced.length >= 2 ? sliced : windowData.incident.path.slice(0, 2);
  glowEntity.polyline.positions = Cartesian3.fromDegreesArrayHeights(
    line.flatMap((point) => {
      const index = windowData.incident.path.indexOf(point);
      return [point[0], point[1], (pathHeights[index] || 200) + 120];
    }),
  );
}

let windowData;

function fly() {
  const [lon, lat] = windowData.incident.center;
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, FLY.duration + 700);
    viewer.camera.flyTo({
      destination: Cartesian3.fromDegrees(lon, lat - 0.42, 62000),
      orientation: {
        heading: CesiumMath.toRadians(FLY.bearing),
        pitch: CesiumMath.toRadians(-34),
        roll: 0,
      },
      duration: FLY.duration / 1000,
      easingFunction: EasingFunction.CUBIC_IN_OUT,
      complete: () => {
        clearTimeout(timer);
        resolve();
      },
      cancel: () => {
        clearTimeout(timer);
        resolve();
      },
    });
  });
}

function animateExaggeration(target) {
  const start = viewer.scene.verticalExaggeration;
  const t0 = performance.now();
  const duration = 1500;
  return new Promise((resolve) => {
    function step(now) {
      const k = Math.min(1, (now - t0) / duration);
      const eased = k * k * (3 - 2 * k);
      viewer.scene.verticalExaggeration = start + (target - start) * eased;
      if (k < 1) requestAnimationFrame(step);
      else resolve();
    }
    requestAnimationFrame(step);
  });
}

async function setDimension(mode) {
  const carto = Cartographic.fromCartesian(viewer.camera.position);
  const lon = CesiumMath.toDegrees(carto.longitude);
  const lat = CesiumMath.toDegrees(carto.latitude);
  const height = mode === "2d" ? Math.max(carto.height, 280000) : Math.min(carto.height, 900000);
  const done = new Promise((resolve) => {
    const timer = setTimeout(resolve, 2200);
    viewer.camera.flyTo({
      destination: Cartesian3.fromDegrees(lon, lat, height),
      orientation: {
        heading: CesiumMath.toRadians(mode === "2d" ? 0 : VIEW.bearing),
        pitch: CesiumMath.toRadians(mode === "2d" ? -89 : -34),
        roll: 0,
      },
      duration: 1.5,
      easingFunction: EasingFunction.CUBIC_IN_OUT,
      complete: () => {
        clearTimeout(timer);
        resolve();
      },
      cancel: () => {
        clearTimeout(timer);
        resolve();
      },
    });
  });
  await Promise.all([done, animateExaggeration(mode === "2d" ? 0 : 1.4)]);
}

async function rebuild(mode) {
  const built = buildPoints(windowData, mode);
  active = built.points;
  pointsPrimitive.removeAll();
  const sample = active.length <= 8000;
  const heights = sample
    ? await Promise.all(active.map((point) => sampleLonLat(point.lon, point.lat)))
    : [];
  active.forEach((point, index) => {
    const real = point.source === "viirs";
    const height = heights[index];
    pointsPrimitive.add({
      id: point,
      position: Cartesian3.fromDegrees(
        point.lon,
        point.lat,
        Number.isFinite(height) ? height + (real ? 40 : 80) : real ? 40 : 0,
      ),
      pixelSize: real ? 8 : 4,
      color: real
        ? Color.fromCssColorString("#ff7a18")
        : Color.fromCssColorString("#c4a06e").withAlpha(0.72),
      disableDepthTestDistance: sample ? 0 : Number.POSITIVE_INFINITY,
    });
  });
  return built;
}

function addVectors() {
  const ring = windowData.incident.polygon;
  scarEntity = viewer.entities.add({
    polygon: {
      hierarchy: new PolygonHierarchy(Cartesian3.fromDegreesArray(ring.flat())),
      material: Color.fromCssColorString("#e25b1a").withAlpha(0.38),
      classificationType: ClassificationType.TERRAIN,
    },
  });
  const full = windowData.incident.path;
  pathEntity = viewer.entities.add({
    polyline: {
      positions: Cartesian3.fromDegreesArray(full.map((point) => [point[0], point[1]]).flat()),
      width: 3,
      material: Color.fromCssColorString("#f0c36a").withAlpha(0.85),
      clampToGround: true,
    },
  });
  glowEntity = viewer.entities.add({
    polyline: {
      positions: Cartesian3.fromDegreesArrayHeights(
        full.flatMap((point) => [point[0], point[1], 300]),
      ),
      width: 10,
      material: new PolylineGlowMaterialProperty({
        glowPower: 0.22,
        color: Color.fromCssColorString("#ffb703"),
      }),
    },
  });
}

const data = await loadFires();
windowData = data;
addVectors();
pathHeights = await elevationAlong(data.incident.path).catch(() => []);

const shell = mountShell({
  engine: "cesium",
  data,
  onTime: (frac) => {
    syncPoints(frac);
    syncPath(frac);
  },
  onLayers: (layers) => {
    pointsPrimitive.show = layers.points;
    if (pathEntity) pathEntity.show = layers.path;
    if (glowEntity) glowEntity.show = layers.path;
    if (scarEntity) scarEntity.show = layers.scar;
  },
  onDimension: setDimension,
  onFly: fly,
  onCount: async (mode) => {
    const built = await rebuild(mode);
    shell.setCounts(built);
    syncPoints(1);
  },
});

const built = await rebuild(shell.getCount());
shell.setCounts(built);
syncPath(1);

window.__SPIKE__.tick = () => {
  viewer.camera.rotateRight(0.0015);
};
window.__SPIKE__.fly = fly;
window.__SPIKE__.flatten = () => shell.flatten();
window.__SPIKE__.restore3d = () => shell.restore3d();

await new Promise((resolve) => {
  const started = performance.now();
  const watch = () => {
    if (viewer.scene.globe.tilesLoaded || performance.now() - started > 15000) resolve();
    else requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
});

markReady({
  renderer: webglRenderer(viewer.scene.canvas),
  pointCount: active.length,
  realCount: built.realCount,
  syntheticCount: built.syntheticCount,
});

if (new URLSearchParams(location.search).get("bench") === "1") {
  followTime = false;
  syncPoints(1);
}
