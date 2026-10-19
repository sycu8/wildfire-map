import * as THREE from "three";
import { DEM_EAST, DEM_NORTH, DEM_SOUTH, DEM_WEST, mercatorX, mercatorY } from "./geo.ts";

/**
 * Raised-view palette, as display hex. Cool dusk haze and deep water keep the land quiet,
 * so the heat ramp (palette.heat) is the only warm thing on screen.
 */
export const LOOK = {
  skyZenith: 0x0b1620,
  skyBand: 0x9b948c,
  haze: 0x52687a,
  seaDeep: 0x0b2230,
  seaShallow: 0x1b4c5c,
  seaPale: 0xd4e3e8,
  farLand: 0x26302b,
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
  return c * (1.0 + glance * 0.35);
}
`;

const FOG = `
uniform vec3 uFogColor;
uniform vec2 uFog;
uniform float uFogMax;
vec3 applyFog(vec3 c, float dist) {
  float f = smoothstep(uFog.x, uFog.y, dist);
  return mix(c, uFogColor, f * f * uFogMax);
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
uniform float uFlatten;
${RELIEF_UV}
void main() {
  vElev = elev;
  vRim = rim;
  vUv = uv;
  vRuv = reliefUv(position);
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
uniform float uImagery;
uniform float uArtistic;
uniform float uContours;
uniform float uTopo;
uniform float uHeatGlow;
uniform float uHasRelief;
varying float vElev;
varying float vRim;
varying vec3 vNormalMix;
varying vec2 vUv;
varying vec2 vRuv;
varying float vDist;
varying float vGlance;
${SEA}
${FOG}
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
  return mix(sea, base, smoothstep(0.0, 0.35, vRim));
}
vec3 raisedColor(vec3 img) {
  vec2 ruv = clamp(vRuv, 0.0, 1.0);
  vec4 rel = texture2D(uRelief, ruv);
  float lum = dot(img, vec3(0.299, 0.587, 0.114));
  vec3 graded = mix(vec3(lum), img, 0.78);
  graded = pow(max(graded, vec3(0.0)), vec3(1.1)) * vec3(0.95, 1.0, 1.03);
  vec3 hypso = mix(vec3(0.20, 0.25, 0.21), vec3(0.40, 0.37, 0.32), clamp(vElev / 2400.0, 0.0, 1.0));
  vec3 land = mix(hypso, graded, uImagery);
  float meshLit = clamp(dot(normalize(vNormalMix), normalize(vec3(-0.55, 0.62, 0.48))), 0.0, 1.0);
  float hs = mix(meshLit * 0.9, rel.r, uHasRelief);
  float ridge = mix(0.0, rel.g - 0.5, uHasRelief);
  float light = (0.30 + hs * 1.05) * (1.0 + ridge * 0.8);
  vec3 shadowTint = vec3(0.78, 0.88, 1.04);
  vec3 litTint = vec3(1.02, 1.0, 0.95);
  land *= light * mix(shadowTint, litTint, smoothstep(0.35, 0.85, hs));
  float wet = 1.0 - smoothstep(0.0, 6.0, vElev);
  vec3 sea = seaColor(rel.b * uHasRelief, vGlance);
  vec3 base = mix(land, sea, wet * 0.94);
  float onLand = smoothstep(8.0, 22.0, vElev);
  float lines = band(480.0) * 0.85 * 0.22 * onLand;
  base = mix(base, vec3(0.96, 0.97, 0.95), lines * uContours * 0.28);
  float heat = texture2D(uHeat, ruv).r * onLand;
  vec3 ember = mix(vec3(0.36, 0.06, 0.02), vec3(0.78, 0.30, 0.06), smoothstep(0.45, 1.0, heat));
  base += ember * heat * uHeatGlow;
  vec3 edge = mix(sea, uFarLand, rel.a * uHasRelief);
  base = mix(edge, base, smoothstep(0.0, 0.35, vRim));
  return applyFog(base, vDist);
}
void main() {
  vec3 img = texture2D(uMap, vUv).rgb;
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
uniform float uPale;
uniform float uHasRelief;
uniform vec3 uPaleColor;
varying vec3 vWorld;
varying float vDist;
varying float vGlance;
${RELIEF_UV}
${SEA}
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
  c = mix(c, uFarLand, farLand);
  c = applyFog(c, vDist);
  // Nothing past the grid is data, and clamped edge texels smear outwards: let it sink into the haze.
  float outside = length(max(abs(ruv - 0.5) - 0.5, 0.0));
  c = mix(c, uFogColor, smoothstep(0.0, 0.3, outside) * step(0.001, uFogMax));
  // Dissolve the plane's edge (4000 km out) into the haze so it never reads as a horizon line.
  c = mix(c, uFogColor, smoothstep(1.3e6, 3.4e6, length(vWorld.xz)) * step(0.001, uFogMax));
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
  uHasRelief: { value: number };
  uHeatGlow: { value: number };
  uBounds: { value: THREE.Vector4 };
  uOrigin: { value: THREE.Vector2 };
  uFogColor: { value: THREE.Color };
  uFog: { value: THREE.Vector2 };
  uFogMax: { value: number };
  uSeaDeep: { value: THREE.Color };
  uSeaShallow: { value: THREE.Color };
  uFarLand: { value: THREE.Color };
};

export function createLookUniforms(): LookUniforms {
  return {
    uRelief: { value: blankTexture([128, 128, 0, 0]) },
    uHeat: { value: blankTexture([0, 0, 0, 0]) },
    uHasRelief: { value: 0 },
    uHeatGlow: { value: 0 },
    uBounds: { value: new THREE.Vector4(DEM_WEST, DEM_EAST, DEM_SOUTH, DEM_NORTH) },
    uOrigin: { value: new THREE.Vector2(mercatorX(ORIGIN_LON), mercatorY(ORIGIN_LAT)) },
    uFogColor: { value: displayColor(LOOK.haze) },
    uFog: { value: new THREE.Vector2(1, 2) },
    uFogMax: { value: 0 },
    uSeaDeep: { value: displayColor(LOOK.seaDeep) },
    uSeaShallow: { value: displayColor(LOOK.seaShallow) },
    uFarLand: { value: displayColor(LOOK.farLand) },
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
    depthTest: false,
  });
  material.toneMapped = false;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), material);
  sky.frustumCulled = false;
  sky.renderOrder = -100;
  return sky;
}

/** Relief bake as a texture. Rows are north to south, so v = 0 is the northern edge. */
export function reliefTexture(data: Uint8Array, width: number, height: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  configureGrid(texture);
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
