import * as THREE from "three";
import { GIBS_CLOSE_MAX_ZOOM, GIBS_CLOSE_TILES } from "../../config.ts";
import { tileUrl } from "../../scene/geo.ts";
import type { SceneGrids } from "../types.ts";
import { metersPerDegree } from "./field.ts";

/**
 * Scene frame: metres around the centre of the box, x east, z south, y up (metres above the
 * lowest DEM sample). u runs west to east and v north to south, matching every grid.
 */
export type Frame = {
  bbox: [number, number, number, number];
  widthM: number;
  heightM: number;
  toLocal(lon: number, lat: number): { x: number; z: number };
  uv(x: number, z: number): { u: number; v: number };
  fromUv(u: number, v: number): { x: number; z: number };
};

export function makeFrame(bbox: [number, number, number, number]): Frame {
  const [west, south, east, north] = bbox;
  const mpd = metersPerDegree((south + north) / 2);
  const widthM = (east - west) * mpd.lon;
  const heightM = (north - south) * mpd.lat;
  return {
    bbox,
    widthM,
    heightM,
    toLocal: (lon, lat) => ({ x: (lon - west) * mpd.lon - widthM / 2, z: (north - lat) * mpd.lat - heightM / 2 }),
    uv: (x, z) => ({ u: (x + widthM / 2) / widthM, v: (z + heightM / 2) / heightM }),
    fromUv: (u, v) => ({ x: u * widthM - widthM / 2, z: v * heightM - heightM / 2 }),
  };
}

/** Heights on DEM nodes (corners included), bilinear between them. */
export class HeightField {
  readonly cols: number;
  readonly rows: number;
  readonly data: Float32Array;
  readonly frame: Frame;

  constructor(frame: Frame, cols: number, rows: number, data: Float32Array) {
    this.frame = frame;
    this.cols = cols;
    this.rows = rows;
    this.data = data;
  }

  static fromGrids(frame: Frame, dem: SceneGrids["dem"]): HeightField {
    if (!dem) return new HeightField(frame, 2, 2, new Float32Array(4));
    const data = new Float32Array(dem.heights.length);
    // Copernicus marks voids and sea with large negatives; clamp them to the lowest real sample.
    let low = Infinity;
    for (const h of dem.heights) if (h > -100 && h < low) low = h;
    if (!Number.isFinite(low)) low = 0;
    for (let i = 0; i < data.length; i += 1) data[i] = Math.max(low, dem.heights[i]!) - low;
    return new HeightField(frame, dem.cols, dem.rows, data);
  }

  at(x: number, z: number): number {
    const { u, v } = this.frame.uv(x, z);
    const fx = Math.min(this.cols - 1, Math.max(0, u * (this.cols - 1)));
    const fy = Math.min(this.rows - 1, Math.max(0, v * (this.rows - 1)));
    const c = Math.min(this.cols - 2, Math.floor(fx));
    const r = Math.min(this.rows - 2, Math.floor(fy));
    const tx = fx - c;
    const ty = fy - r;
    const i = r * this.cols + c;
    const top = this.data[i]! * (1 - tx) + this.data[i + 1]! * tx;
    const bottom = this.data[i + this.cols]! * (1 - tx) + this.data[i + this.cols + 1]! * tx;
    return top * (1 - ty) + bottom * ty;
  }

  get max(): number {
    let max = 0;
    for (const h of this.data) if (h > max) max = h;
    return max;
  }
}

/** WorldCover class colours, close to the imagery so a missing tile does not leave a hole. */
export const COVER_COLOURS: Record<number, string> = {
  10: "#2f4a24",
  20: "#5d6633",
  30: "#8d9050",
  40: "#a39c5e",
  50: "#8c8378",
  60: "#a99c84",
  70: "#e8edf0",
  80: "#2c4656",
  90: "#47604a",
  95: "#28402e",
  100: "#8f9a72",
};

function coverCanvas(grids: SceneGrids, size: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.fillStyle = COVER_COLOURS[10]!;
  ctx.fillRect(0, 0, size, size);
  const cover = grids.cover;
  if (cover) {
    const cw = size / cover.cols;
    const ch = size / cover.rows;
    for (let r = 0; r < cover.rows; r += 1) {
      for (let c = 0; c < cover.cols; c += 1) {
        const colour = COVER_COLOURS[cover.classes[r * cover.cols + c]!];
        if (!colour) continue;
        ctx.fillStyle = colour;
        ctx.fillRect(Math.floor(c * cw), Math.floor(r * ch), Math.ceil(cw) + 1, Math.ceil(ch) + 1);
      }
    }
  }
  return canvas;
}

const EARTH = 20037508.34;
const mercY = (lat: number): number => Math.log(Math.tan(((90 + lat) * Math.PI) / 360)) * (EARTH / Math.PI);
const mercX = (lon: number): number => (lon * EARTH) / 180;

async function tileBitmap(url: string, signal: AbortSignal): Promise<ImageBitmap | null> {
  try {
    const response = await fetch(url, { signal, mode: "cors" });
    if (!response.ok) return null;
    return await createImageBitmap(await response.blob());
  } catch {
    return null;
  }
}

/**
 * NASA GIBS Landsat (WELD) z12 tiles cut to the box over a land-cover underlay. Over a box this
 * small, Web Mercator and plain lat/lon differ by a few metres, so tiles are placed linearly.
 */
export async function imageryTexture(grids: SceneGrids, size: number, signal: AbortSignal): Promise<{ texture: THREE.CanvasTexture; tiles: number; failed: number }> {
  const canvas = coverCanvas(grids, size);
  const ctx = canvas.getContext("2d");
  const [west, south, east, north] = grids.bbox;
  const z = GIBS_CLOSE_MAX_ZOOM;
  const n = 2 ** z;
  const tx = (lon: number): number => ((lon + 180) / 360) * n;
  const ty = (lat: number): number => ((1 - mercY(lat) / EARTH) / 2) * n;
  const x0 = Math.floor(tx(west));
  const x1 = Math.floor(tx(east));
  const y0 = Math.floor(ty(north));
  const y1 = Math.floor(ty(south));
  const jobs: Promise<boolean>[] = [];
  const left = mercX(west);
  const right = mercX(east);
  const top = mercY(north);
  const bottom = mercY(south);
  for (let x = x0; x <= x1; x += 1) {
    for (let y = y0; y <= y1; y += 1) {
      jobs.push(
        tileBitmap(tileUrl(GIBS_CLOSE_TILES, z, x, y), signal).then((bitmap) => {
          if (!bitmap || !ctx) return false;
          const tw = mercX((x / n) * 360 - 180);
          const te = mercX(((x + 1) / n) * 360 - 180);
          const tn = EARTH * (1 - (2 * y) / n);
          const ts = EARTH * (1 - (2 * (y + 1)) / n);
          const px = ((tw - left) / (right - left)) * size;
          const pw = ((te - tw) / (right - left)) * size;
          const py = ((top - tn) / (top - bottom)) * size;
          const ph = ((tn - ts) / (top - bottom)) * size;
          ctx.drawImage(bitmap, px, py, pw, ph);
          bitmap.close();
          return true;
        }),
      );
    }
  }
  const results = await Promise.all(jobs);
  const texture = new THREE.CanvasTexture(canvas);
  // v = 0 is the northern edge, the canvas's top row.
  texture.flipY = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = 4;
  return { texture, tiles: results.filter(Boolean).length, failed: results.filter((ok) => !ok).length };
}

/** RG data from `fieldTextureData`: arrival and burn mask. */
export function fieldTexture(size: number, data: Uint8Array): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, size, size, THREE.RGFormat, THREE.UnsignedByteType);
  texture.colorSpace = THREE.NoColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

export const NOISE_GLSL = `
float hash2(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

/** Shared by terrain, trees, and effects: timeline, clock, light, fog, and the arrival field. */
export type SceneUniforms = {
  uProgress: { value: number };
  uBand: { value: number };
  uTime: { value: number };
  uField: { value: THREE.Texture | null };
  uBox: { value: THREE.Vector2 };
  uSun: { value: THREE.Vector3 };
  uFirePos: { value: THREE.Vector3 };
  uFireGlow: { value: number };
  uFogColor: { value: THREE.Color };
  uFogDensity: { value: number };
  uSmolder: { value: number };
  uPxToWorld: { value: number };
  uWind: { value: THREE.Vector2 };
};

export function sceneUniforms(frame: Frame): SceneUniforms {
  return {
    uProgress: { value: 0.55 },
    uBand: { value: 0.05 },
    uTime: { value: 0 },
    uField: { value: null },
    uBox: { value: new THREE.Vector2(frame.widthM, frame.heightM) },
    uSun: { value: new THREE.Vector3(-0.45, 0.62, 0.35).normalize() },
    uFirePos: { value: new THREE.Vector3() },
    uFireGlow: { value: 0 },
    uFogColor: { value: new THREE.Color("#b9a993") },
    uFogDensity: { value: 0.000085 },
    uSmolder: { value: 0 },
    uPxToWorld: { value: 0.001 },
    uWind: { value: new THREE.Vector2(0, -1) },
  };
}

/** GLSL: arrival (x) and burn mask (y) from world xz. Shared so every layer agrees on where the fire is. */
export const FIELD_GLSL = `
uniform sampler2D uField;
uniform vec2 uBox;
vec2 fieldAt(vec2 xz) {
  vec2 f = texture2D(uField, xz / uBox + 0.5).rg;
  return vec2(f.r * (255.0 / 254.0), smoothstep(0.3, 0.7, f.g));
}
`;

export const FOG_GLSL = `
uniform vec3 uFogColor;
uniform float uFogDensity;
vec3 applyFog(vec3 col, float dist) {
  float f = 1.0 - exp(-pow(uFogDensity * dist, 2.0));
  return mix(col, uFogColor, clamp(f, 0.0, 1.0));
}
`;

const TERRAIN_VERT = `
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vDist;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vUv = uv;
  vec4 mv = viewMatrix * world;
  vDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const TERRAIN_FRAG = `
precision highp float;
uniform sampler2D uImagery;
uniform float uProgress;
uniform float uBand;
uniform float uTime;
uniform vec3 uSun;
uniform vec3 uFirePos;
uniform float uFireGlow;
uniform float uSmolder;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vDist;
${NOISE_GLSL}
${FIELD_GLSL}
${FOG_GLSL}
void main() {
  vec3 n = normalize(vNormal);
  vec3 base = texture2D(uImagery, vUv).rgb;
  base = mix(vec3(dot(base, vec3(0.3, 0.59, 0.11))), base, 0.8);
  // Landsat at 30 m is soft up close; a little canopy grain keeps the forest from looking painted.
  float grain = noise2(vWorld.xz * 0.06) * 0.6 + noise2(vWorld.xz * 0.21) * 0.4;
  base *= 0.86 + 0.28 * grain * smoothstep(9000.0, 1500.0, vDist);
  float ndl = max(dot(n, uSun), 0.0);
  float sky = 0.5 + 0.5 * n.y;
  vec3 col = base * (0.42 * sky + 0.95 * ndl) * vec3(1.04, 1.0, 0.94);

  vec2 f = fieldAt(vWorld.xz);
  float since = uProgress - f.x;
  vec3 glow = vec3(0.0);
  if (f.y > 0.0 && since > -0.01) {
    float burnt = smoothstep(-0.004, 0.02, since) * f.y;
    float age = clamp(since / 0.4, 0.0, 1.0);
    float ash = noise2(vWorld.xz * 0.05) * 0.7 + noise2(vWorld.xz * 0.23) * 0.3;
    vec3 charred = mix(vec3(0.045, 0.04, 0.035), vec3(0.3, 0.28, 0.26), ash * age);
    col = mix(col, charred * (0.55 + 0.6 * ndl), burnt * 0.95);
    float flick = noise2(vec2(vWorld.x * 0.03 + uTime * 0.9, vWorld.z * 0.03 - uTime * 0.6));
    float lick = smoothstep(0.3, 0.75, noise2(vWorld.xz * 0.025 + vec2(uTime * 0.15, -uTime * 0.1)));
    float edge = (1.0 - smoothstep(0.0, uBand * 0.45, since)) * smoothstep(-0.006, 0.0, since) * f.y;
    float hot = (1.0 - smoothstep(0.0, uBand, since)) * step(0.0, since) * f.y;
    glow += vec3(1.0, 0.32, 0.05) * edge * (0.25 + 0.95 * lick) * (0.7 + 0.5 * flick);
    glow += vec3(0.55, 0.1, 0.02) * hot * 0.3;
    float spark = smoothstep(0.84, 0.97, noise2(vWorld.xz * 0.32 + vec2(uTime * 0.04, 0.0)));
    float embers = spark * (1.0 - smoothstep(0.01, 0.08 + uSmolder * 0.25, since)) * (0.7 + uSmolder) * f.y;
    glow += vec3(1.0, 0.3, 0.05) * embers * (0.5 + 0.5 * flick);
  }
  vec3 toFire = uFirePos - vWorld;
  float d2 = dot(toFire.xz, toFire.xz);
  float lit = max(dot(n, normalize(toFire + vec3(0.0, 120.0, 0.0))), 0.0);
  // Mostly multiplicative so charred ground stays dark instead of turning orange.
  float fl = uFireGlow * exp(-d2 / 1.6e5) * (0.25 + 0.75 * lit);
  col = col * (1.0 + vec3(0.9, 0.38, 0.1) * fl) + vec3(1.0, 0.42, 0.12) * fl * 0.07;
  col = applyFog(col, vDist);
  gl_FragColor = vec4(col + glow, 1.0);
}
`;

export function terrainMesh(heights: HeightField, step: number, imagery: THREE.Texture, uniforms: SceneUniforms): THREE.Mesh {
  const cols = Math.floor((heights.cols - 1) / step) + 1;
  const rows = Math.floor((heights.rows - 1) / step) + 1;
  const { widthM, heightM } = heights.frame;
  const geometry = new THREE.PlaneGeometry(widthM, heightM, cols - 1, rows - 1);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.getAttribute("position") as THREE.BufferAttribute;
  const uv = geometry.getAttribute("uv") as THREE.BufferAttribute;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const i = r * cols + c;
      const src = Math.min(heights.rows - 1, r * step) * heights.cols + Math.min(heights.cols - 1, c * step);
      position.setY(i, heights.data[src]!);
      uv.setXY(i, c / (cols - 1), r / (rows - 1));
    }
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uImagery: { value: imagery },
      uProgress: uniforms.uProgress,
      uBand: uniforms.uBand,
      uTime: uniforms.uTime,
      uSun: uniforms.uSun,
      uFirePos: uniforms.uFirePos,
      uFireGlow: uniforms.uFireGlow,
      uSmolder: uniforms.uSmolder,
      uField: uniforms.uField,
      uBox: uniforms.uBox,
      uFogColor: uniforms.uFogColor,
      uFogDensity: uniforms.uFogDensity,
    },
    vertexShader: TERRAIN_VERT,
    fragmentShader: TERRAIN_FRAG,
  });
  return new THREE.Mesh(geometry, material);
}

const SKY_VERT = `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`;

const SKY_FRAG = `
precision highp float;
uniform vec3 uFogColor;
uniform vec3 uSun;
uniform vec2 uWind;
varying vec3 vDir;
void main() {
  float h = vDir.y;
  vec3 zenith = vec3(0.42, 0.52, 0.62);
  vec3 col = mix(uFogColor, zenith, smoothstep(0.0, 0.55, h));
  col = mix(col, uFogColor * 0.9, smoothstep(0.0, -0.2, h));
  // Smoke haze thickens downwind near the horizon.
  float down = max(dot(normalize(vDir.xz + 1e-4), normalize(vec2(uWind.x, uWind.y) + 1e-4)), 0.0);
  col = mix(col, vec3(0.62, 0.52, 0.42), down * (1.0 - smoothstep(0.0, 0.3, h)) * 0.45);
  float sun = pow(max(dot(normalize(vDir), uSun), 0.0), 220.0);
  col += vec3(1.0, 0.82, 0.55) * sun * 0.8 + vec3(1.0, 0.7, 0.4) * pow(max(dot(normalize(vDir), uSun), 0.0), 8.0) * 0.12;
  gl_FragColor = vec4(col, 1.0);
}
`;

export function skyMesh(uniforms: SceneUniforms): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: { uFogColor: uniforms.uFogColor, uSun: uniforms.uSun, uWind: uniforms.uWind },
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}
