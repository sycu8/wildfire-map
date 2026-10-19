import * as THREE from "three";
import { DEM_EAST, DEM_NORTH, DEM_SOUTH, DEM_WEST, mercatorX, mercatorY } from "./geo.ts";

/**
 * Raised-view palette, as display hex, after the reference clip: a pale daylight sky, warm
 * aerial haze on far ridges, and muted steel water, so sunlit terrain carries the scene.
 */
export const LOOK = {
  skyZenith: 0x8da2b4,
  skyBand: 0xe4ddcf,
  haze: 0xbfc2bd,
  seaDeep: 0x2a4f60,
  seaShallow: 0x4d7c86,
  seaPale: 0xd4e3e8,
  farLand: 0x5a5639,
} as const;

const ORIGIN_LON = 107.8;
const ORIGIN_LAT = 16;

/** Lon/lat of a local-metre point, then the DEM rectangle's 0–1 UV (v grows southward). */
const RELIEF_UV = `
uniform vec4 uBounds;
uniform vec2 uOrigin;
vec2 reliefUv(vec3 p) {
  float lon = (p.x + uOrigin.x) / 20037508.34 * 180.0;
  float m = (-p.z + uOrigin.y) / 6378137.0;
  float lat = degrees(atan((exp(m) - exp(-m)) * 0.5));
  return vec2((lon - uBounds.x) / (uBounds.y - uBounds.x), (uBounds.w - lat) / (uBounds.w - uBounds.z));
}
`;

const SEA = `
uniform vec3 uSeaDeep;
uniform vec3 uSeaShallow;
uniform vec3 uFarLand;
vec3 seaColor(float coast, float glance) {
  vec3 c = mix(uSeaDeep, uSeaShallow, smoothstep(0.03, 0.62, coast));
  return c * (1.0 + glance * 0.45);
}
`;

/**
 * Ground past the elevation grid (Laos, China): the ridged detail noise lit from the north-west
 * like the relief bake, so it reads as distant hills rather than a flat haze band. Coordinates are
 * relief UV, shared by the terrain rim and the sea plane, so the grid's edge carries no seam.
 */
const FAR = `
vec3 farGround(vec2 ruv) {
  vec2 p = ruv * vec2(2.6, 2.9);
  float h = texture2D(uDetail, p, -1.0).r;
  float nw = texture2D(uDetail, p - 0.012, -1.0).r;
  float fine = texture2D(uDetail, p * 3.1, -1.0).r;
  // Massifs and plains: without it the hills tile evenly, like a carpet.
  float massif = smoothstep(0.25, 0.8, texture2D(uDetail, p * 0.23).r);
  float lit = clamp(0.5 + (h - nw) * mix(1.0, 4.2, massif), 0.0, 1.0);
  vec3 tint = mix(vec3(0.6, 0.66, 0.78), vec3(1.4, 1.34, 1.26), lit);
  return uFarLand * tint * (0.52 + 0.3 * massif + 0.3 * mix(h, fine, 0.35));
}
`;

const FOG = `
uniform vec3 uFogColor;
uniform vec2 uFog;
uniform float uFogMax;
vec3 applyFog(vec3 c, float dist) {
  return mix(c, uFogColor, smoothstep(uFog.x, uFog.y, dist) * uFogMax);
}
`;

export const TERRAIN_VERT = `
attribute float elev;
attribute float rim;
varying float vElev;
varying float vRim;
varying vec3 vNormalMix;
varying vec2 vUv;
varying vec2 vRuv;
varying float vDist;
varying float vGlance;
varying vec2 vMuv;
uniform float uFlatten;
uniform vec4 uMidRect;
#ifdef TERRAIN_PATCH
attribute float blend;
attribute vec2 auv;
varying float vBlend;
varying vec2 vAuv;
#endif
${RELIEF_UV}
void main() {
  vElev = elev;
  vRim = rim;
  vUv = uv;
#ifdef TERRAIN_PATCH
  vBlend = blend;
  vAuv = auv;
#endif
  vRuv = reliefUv(position);
  vMuv = (position.xz - uMidRect.xy) / uMidRect.zw;
  vec3 lifted = mix(vec3(0.0, 1.0, 0.0), normalize(normal), clamp(uFlatten, 0.0, 1.0));
  vNormalMix = normalize(lifted);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDist = length(mv.xyz);
  vGlance = 1.0 - clamp(dot(normalize(-mv.xyz), normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)), 0.0, 1.0);
  gl_Position = projectionMatrix * mv;
}
`;

export const TERRAIN_FRAG = `
precision highp float;
uniform sampler2D uMap;
uniform sampler2D uRelief;
uniform sampler2D uHeat;
uniform sampler2D uBurn;
uniform sampler2D uDetail;
uniform float uBurnMix;
uniform float uImagery;
uniform float uArtistic;
uniform float uContours;
uniform float uTopo;
uniform float uHeatGlow;
uniform float uHasRelief;
uniform vec2 uReliefSize;
varying float vElev;
varying float vRim;
varying vec3 vNormalMix;
varying vec2 vUv;
varying vec2 vRuv;
varying float vDist;
varying float vGlance;
// Regional mosaic from the close imagery around the view, between the country atlas and the patches.
uniform sampler2D uMid;
uniform float uMidMix;
varying vec2 vMuv;
#ifdef TERRAIN_PATCH
uniform float uPatchFade;
// The patch's own relief from its 30 m elevation, in place of the country grid's 5 km bake.
uniform sampler2D uPatchRelief;
uniform float uPatchHasRelief;
// The base's own atlas, which the patch shows at its open sides so it meets the base without a seam.
uniform sampler2D uAtlas;
varying float vBlend;
varying vec2 vAuv;
#endif
#ifdef TERRAIN_HOLES
// Ground already drawn by close patches, as relief UV rectangles (u0, v0, u1, v1).
uniform vec4 uHoles[TERRAIN_HOLES];
uniform int uHoleCount;
#endif
${SEA}
${FAR}
${FOG}
float midWeight() {
  vec2 e = min(vMuv, 1.0 - vMuv);
  return smoothstep(0.0, 0.06, min(e.x, e.y)) * uMidMix;
}
float band(float step) {
  float coord = vElev / step;
  float w = max(fwidth(coord), 0.002);
  float f = abs(fract(coord) - 0.5);
  float aa = w * 1.35;
  float line = 1.0 - smoothstep(aa * 0.35, aa * 1.15, f);
  float keep = 1.0 - smoothstep(0.22, 0.55, w);
  return line * keep;
}
vec3 topoColor(vec3 img) {
  float lum = dot(img, vec3(0.30, 0.52, 0.18));
  vec3 paper = vec3(0.965, 0.955, 0.930);
  vec3 art = mix(paper, vec3(lum * 0.55 + 0.28, lum * 0.58 + 0.30, lum * 0.50 + 0.28), 0.34);
  vec3 hypo = mix(vec3(0.89, 0.92, 0.86), vec3(0.62, 0.50, 0.38), clamp(vElev / 2600.0, 0.0, 1.0));
  float topo = max(uArtistic, uTopo);
  vec3 base = mix(hypo, mix(img, art, topo), uImagery * (1.0 - topo * 0.85));
  float shade = mix(0.42, 1.18, clamp(dot(normalize(vNormalMix), normalize(vec3(-0.55, 0.62, 0.48))), 0.0, 1.0));
  shade = mix(shade, 1.02, topo);
  base *= shade;
  vec3 sea = mix(vec3(0.11, 0.29, 0.40), vec3(0.83, 0.89, 0.91), topo);
  float wet = 1.0 - smoothstep(0.0, 6.0, vElev);
  base = mix(base, sea, wet * mix(0.72, 0.96, topo));
  float onLand = smoothstep(8.0, 22.0, vElev);
  float fine = band(120.0) * 0.55;
  float coarse = band(480.0) * 0.85;
  float lines = mix(coarse * 0.22, max(fine, coarse), topo) * onLand;
  vec3 ink = mix(vec3(0.96, 0.97, 0.95), vec3(0.28, 0.22, 0.16), topo);
  base = mix(base, ink, lines * uContours * mix(0.28, 0.4, topo));
  float burn = texture2D(uBurn, clamp(vRuv, 0.0, 1.0)).r * onLand * uBurnMix;
  base = mix(base, vec3(0.54, 0.16, 0.09), burn * 0.46);
  return mix(sea, base, smoothstep(0.0, 0.35, vRim));
}
vec3 raisedColor(vec3 img) {
  vec2 ruv = clamp(vRuv, 0.0, 1.0);
#ifndef TERRAIN_LOW
  // Unsharp mask against a coarser mip: the imagery's own edges come back where the atlas has them.
  vec3 soft = texture2D(uMap, vUv, 2.0).rgb;
  vec3 midSoft = texture2D(uMid, vMuv, 2.0).rgb;
#ifdef TERRAIN_PATCH
  soft = mix(mix(texture2D(uAtlas, vAuv, 2.0).rgb, midSoft, midWeight()), soft, vBlend * uPatchFade);
#else
  soft = mix(soft, midSoft, midWeight());
#endif
  img = clamp(img + (img - soft) * 0.8, 0.0, 1.0);
#endif
  // Smoothstep between texels: one fetch, and the DEM's 5 km cells stop reading as flat facets up close.
  vec2 texel = ruv * uReliefSize + 0.5;
  vec2 cell = floor(texel);
  vec2 f = texel - cell;
  vec4 rel = texture2D(uRelief, (cell + f * f * (3.0 - 2.0 * f) - 0.5) / uReliefSize);
  float lum = dot(img, vec3(0.299, 0.587, 0.114));
  // Daylight grade toward the clip's dry tan ground: lush green folds into olive, shadows stay green-dark.
  float leaf = max(0.0, img.g - max(img.r, img.b));
  vec3 graded = img + vec3(leaf * 0.55, leaf * 0.1, -leaf * 0.2);
  graded = mix(vec3(lum), graded, 0.86) * vec3(1.16, 1.04, 0.84);
  graded = pow(max(graded, vec3(0.0)), vec3(0.9)) * 1.08;
  vec3 hypso = mix(vec3(0.46, 0.42, 0.30), vec3(0.70, 0.60, 0.46), clamp(vElev / 2400.0, 0.0, 1.0));
  vec3 land = mix(hypso, graded, uImagery);
  float meshLit = clamp(dot(normalize(vNormalMix), normalize(vec3(-0.55, 0.62, 0.48))), 0.0, 1.0);
  float hs = mix(meshLit * 0.9, rel.r, uHasRelief);
  float ridge = mix(0.0, rel.g - 0.5, uHasRelief);
#ifdef TERRAIN_PATCH
  vec4 fine = texture2D(uPatchRelief, vUv);
  hs = mix(hs, fine.r, uPatchHasRelief * vBlend * uPatchFade);
  ridge = mix(ridge, (fine.g - 0.5) * 0.8, uPatchHasRelief * vBlend * uPatchFade);
#endif
  float light = (0.18 + hs * 1.42) * (1.0 + ridge * 1.4);
  vec3 shadowTint = vec3(0.66, 0.72, 0.86);
  vec3 litTint = vec3(1.10, 1.0, 0.84);
  land *= light * mix(shadowTint, litTint, smoothstep(0.3, 0.85, hs));
  // Ground grain finer than the 5 km DEM and the 600 m imagery. Mipmapped, so it averages out to 1 with distance.
#ifdef TERRAIN_LOW
  float grain = texture2D(uDetail, ruv * vec2(1300.0, 1560.0)).r;
#else
  float grain = texture2D(uDetail, ruv * vec2(900.0, 1080.0)).r * 0.6 + texture2D(uDetail, ruv * vec2(3100.0, 3720.0)).r * 0.4;
#endif
#ifdef TERRAIN_PATCH
  // 30 m imagery carries its own texture; the grain only stands in for detail the atlas lacks.
  land *= mix(0.62 + 0.76 * grain, 0.88 + 0.24 * grain, vBlend * uPatchFade);
#else
  land *= 0.62 + 0.76 * grain;
#endif
  // Sunlit tan ground in the clip sits near 0.38 saturation. Capping it keeps bare land from reading as fire.
  float hi = max(land.r, max(land.g, land.b));
  float sat = (hi - min(land.r, min(land.g, land.b))) / max(hi, 0.0001);
  land = hi - (hi - land) * min(1.0, 0.42 / max(sat, 0.0001));
  float wet = 1.0 - smoothstep(0.0, 6.0, vElev);
  vec3 sea = seaColor(rel.b * uHasRelief, vGlance);
  vec3 base = mix(land, sea, wet * 0.94);
  float onLand = smoothstep(8.0, 22.0, vElev);
  float lines = band(480.0) * 0.85 * 0.22 * onLand;
  base = mix(base, vec3(0.96, 0.97, 0.95), lines * uContours * 0.34);
  float heat = texture2D(uHeat, ruv).r * onLand * uHeatGlow;
  // Burn scar draped on the relief, as in the clip's dNBR layer: shading survives under the tint.
  // The red stays under 0.5 so a scar never reads as a saturated fire mark, only the marks glow.
  float burn = texture2D(uBurn, ruv).r * onLand * uBurnMix;
  float scar = max(smoothstep(0.1, 0.55, heat) * 0.86, burn * 0.66);
  float shade = dot(base, vec3(0.3, 0.5, 0.2));
  vec3 burnt = shade * vec3(1.75, 0.56, 0.4) + vec3(0.05, 0.0, 0.0);
  burnt *= min(1.0, 0.48 / max(burnt.r, 0.001));
  base = mix(base, burnt, scar * 0.82);
  float inner = smoothstep(0.0, 1.0, vRim);
  if (inner < 0.999) base = mix(mix(sea, farGround(vRuv), rel.a * uHasRelief), base, inner);
  return applyFog(base, vDist);
}
void main() {
#ifdef TERRAIN_HOLES
  for (int i = 0; i < TERRAIN_HOLES; i++) {
    if (i >= uHoleCount) break;
    vec4 hole = uHoles[i];
    if (vRuv.x > hole.x && vRuv.x < hole.z && vRuv.y > hole.y && vRuv.y < hole.w) discard;
  }
#endif
  vec3 img = texture2D(uMap, vUv).rgb;
  vec3 mid = texture2D(uMid, vMuv).rgb;
#ifdef TERRAIN_PATCH
  float shown = vBlend * uPatchFade;
  if (shown < 0.999) img = mix(mix(texture2D(uAtlas, vAuv).rgb, mid, midWeight()), img, shown);
#else
  img = mix(img, mid, midWeight());
#endif
  // A statement, not a ternary: a select can evaluate both sides, and software GL pays for both.
  vec3 color;
  if (max(uArtistic, uTopo) > 0.5) {
    color = topoColor(img);
  } else {
    color = raisedColor(img);
  }
  gl_FragColor = vec4(color, 1.0);
}
`;

const SEA_VERT = `
varying vec3 vWorld;
varying float vDist;
varying float vGlance;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vec4 mv = viewMatrix * world;
  vDist = length(mv.xyz);
  vGlance = 1.0 - clamp(dot(normalize(-mv.xyz), normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)), 0.0, 1.0);
  gl_Position = projectionMatrix * mv;
}
`;

const SEA_FRAG = `
precision highp float;
uniform sampler2D uRelief;
uniform sampler2D uDetail;
uniform float uPale;
uniform float uHasRelief;
uniform vec3 uPaleColor;
varying vec3 vWorld;
varying float vDist;
varying float vGlance;
${RELIEF_UV}
${SEA}
${FAR}
${FOG}
void main() {
  if (uPale > 0.5) {
    gl_FragColor = vec4(uPaleColor, 1.0);
    return;
  }
  // Per fragment: the plane is one quad thousands of km wide, and Mercator does not interpolate linearly.
  vec2 ruv = reliefUv(vWorld);
  float inside = step(0.0, ruv.x) * step(ruv.x, 1.0) * step(0.0, ruv.y) * step(ruv.y, 1.0);
  vec4 rel = texture2D(uRelief, clamp(ruv, 0.0, 1.0));
  vec3 c = seaColor(rel.b * inside * uHasRelief, vGlance);
  // Past a land edge of the elevation grid (Laos, China), keep dim ground instead of open sea.
  // The blurred coast channel, not the hard mask: clamped edge texels smear outwards as streaks.
  float farLand = (1.0 - inside) * smoothstep(0.35, 0.8, rel.b) * uHasRelief;
  if (farLand > 0.001) {
    c = mix(c, farGround(ruv), farLand);
  }
  c = applyFog(c, vDist);
  // Nothing past the grid is data, and clamped edge texels smear outwards: let it sink into the haze.
  float outside = length(max(abs(ruv - 0.5) - 0.5, 0.0));
  c = mix(c, uFogColor, smoothstep(0.3, 1.2, outside) * 0.6 * step(0.001, uFogMax));
  // Dissolve the plane's edge (4000 km out) into the haze so it never reads as a horizon line.
  c = mix(c, uFogColor, smoothstep(2.6e6, 3.9e6, length(vWorld.xz)) * step(0.001, uFogMax));
  gl_FragColor = vec4(c, 1.0);
}
`;

const SKY_VERT = `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = clip.xyww;
}
`;

const SKY_FRAG = `
precision highp float;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uBand;
varying vec3 vDir;
void main() {
  float h = normalize(vDir).y;
  vec3 c = mix(uHorizon, uZenith, smoothstep(0.0, 0.5, h));
  c = mix(c, uBand, exp(-abs(h) * 22.0) * 0.45 * step(0.0, h));
  if (h < 0.0) c = uHorizon;
  gl_FragColor = vec4(c, 1.0);
}
`;

/** Uniform objects shared by every terrain patch, the base mesh, and the sea. */
export type LookUniforms = {
  uRelief: { value: THREE.Texture };
  uHeat: { value: THREE.Texture };
  uBurn: { value: THREE.Texture };
  uDetail: { value: THREE.Texture };
  uBurnMix: { value: number };
  uHasRelief: { value: number };
  uReliefSize: { value: THREE.Vector2 };
  uHeatGlow: { value: number };
  uBounds: { value: THREE.Vector4 };
  uOrigin: { value: THREE.Vector2 };
  uFogColor: { value: THREE.Color };
  uFog: { value: THREE.Vector2 };
  uFogMax: { value: number };
  uSeaDeep: { value: THREE.Color };
  uSeaShallow: { value: THREE.Color };
  uFarLand: { value: THREE.Color };
  uMid: { value: THREE.Texture };
  /** World x, z of the mosaic's north-west corner, then its width and depth. */
  uMidRect: { value: THREE.Vector4 };
  uMidMix: { value: number };
};

export function createLookUniforms(): LookUniforms {
  return {
    uRelief: { value: blankTexture([128, 128, 0, 0]) },
    uHeat: { value: blankTexture([0, 0, 0, 0]) },
    uBurn: { value: blankTexture([0, 0, 0, 0]) },
    uDetail: { value: detailTexture() },
    uBurnMix: { value: 0 },
    uHasRelief: { value: 0 },
    uReliefSize: { value: new THREE.Vector2(1, 1) },
    uHeatGlow: { value: 0 },
    uBounds: { value: new THREE.Vector4(DEM_WEST, DEM_EAST, DEM_SOUTH, DEM_NORTH) },
    uOrigin: { value: new THREE.Vector2(mercatorX(ORIGIN_LON), mercatorY(ORIGIN_LAT)) },
    uFogColor: { value: displayColor(LOOK.haze) },
    uFog: { value: new THREE.Vector2(1, 2) },
    uFogMax: { value: 0 },
    uSeaDeep: { value: displayColor(LOOK.seaDeep) },
    uSeaShallow: { value: displayColor(LOOK.seaShallow) },
    uFarLand: { value: displayColor(LOOK.farLand) },
    uMid: { value: blankTexture([0, 0, 0, 255]) },
    uMidRect: { value: new THREE.Vector4(0, 0, 1, 1) },
    uMidMix: { value: 0 },
  };
}

export function createSeaMaterial(look: LookUniforms): THREE.ShaderMaterial {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...look,
      uPale: { value: 0 },
      uPaleColor: { value: displayColor(LOOK.seaPale) },
    },
    vertexShader: SEA_VERT,
    fragmentShader: SEA_FRAG,
  });
  material.toneMapped = false;
  return material;
}

export function createSky(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uZenith: { value: displayColor(LOOK.skyZenith) },
      uHorizon: { value: displayColor(LOOK.haze) },
      uBand: { value: displayColor(LOOK.skyBand) },
    },
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
  });
  material.toneMapped = false;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), material);
  sky.frustumCulled = false;
  // Last of the opaque pass, on the far plane: it only fills pixels the ground and sea left empty.
  sky.renderOrder = 100;
  return sky;
}

/** Relief bake as a texture. Rows are north to south, so v = 0 is the northern edge. */
export function reliefTexture(data: Uint8Array, width: number, height: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  configureGrid(texture);
  return texture;
}

/** Burn areas painted onto a canvas over the DEM rectangle, so the scar follows the relief. */
export function burnTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

/**
 * Tiling ridged value noise, mean 0.5, for the terrain grain. Built once at startup (128 px, about 1 ms).
 * Lattice values come from a fixed LCG so every load looks the same.
 */
export function detailTexture(): THREE.DataTexture {
  const size = 128;
  const field = new Float32Array(size * size);
  let seed = 1234567;
  const octaves = [
    { period: 8, weight: 0.42, ridged: true },
    { period: 16, weight: 0.28, ridged: true },
    { period: 32, weight: 0.18, ridged: false },
    { period: 64, weight: 0.12, ridged: false },
  ];
  for (const { period, weight, ridged } of octaves) {
    const lattice = new Float32Array(period * period);
    for (let i = 0; i < lattice.length; i += 1) {
      seed = (seed * 16807) % 2147483647;
      lattice[i] = seed / 2147483647;
    }
    const at = (x: number, y: number) => lattice[(y % period) * period + (x % period)];
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const fx = (x / size) * period;
        const fy = (y / size) * period;
        const ix = Math.floor(fx);
        const iy = Math.floor(fy);
        const tx = (fx - ix) * (fx - ix) * (3 - 2 * (fx - ix));
        const ty = (fy - iy) * (fy - iy) * (3 - 2 * (fy - iy));
        const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * tx;
        const bottom = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * tx;
        const n = top + (bottom - top) * ty;
        field[y * size + x] += weight * (ridged ? 1 - Math.abs(2 * n - 1) : n);
      }
    }
  }
  let mean = 0;
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of field) {
    mean += v / field.length;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  const reach = Math.max(hi - mean, mean - lo, 1e-6);
  const data = new Uint8Array(size * size);
  field.forEach((v, i) => {
    data[i] = Math.round(127.5 + ((v - mean) / reach) * 127.5);
  });
  const texture = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

export function heatTexture(data: Uint8Array, width: number, height: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, width, height, THREE.RedFormat);
  configureGrid(texture);
  return texture;
}

function configureGrid(texture: THREE.DataTexture): void {
  texture.flipY = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
}

function blankTexture(rgba: [number, number, number, number]): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Uint8Array(rgba), 1, 1, THREE.RGBAFormat);
  configureGrid(texture);
  return texture;
}

export function displayColor(hex: number): THREE.Color {
  return new THREE.Color().setRGB(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255, THREE.LinearSRGBColorSpace);
}
