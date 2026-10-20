import * as THREE from "three";
import type { SceneGrids } from "../types.ts";
import { arrivalAt, type ArrivalField } from "./field.ts";
import { FOG_GLSL, NOISE_GLSL, type Frame, type HeightField, type SceneUniforms } from "./terrain.ts";

/** Trees per unit of WorldCover class: closed forest and mangrove full, shrubland half, crops and grass a scatter. */
const DENSITY: Record<number, number> = { 10: 1, 95: 0.9, 20: 0.55, 90: 0.18, 30: 0.07, 40: 0.05, 60: 0.02 };
/** Height range in metres and crown width relative to height. */
const FORM: Record<number, [number, number, number]> = {
  10: [15, 27, 0.68],
  95: [7, 13, 0.7],
  20: [3, 6, 0.9],
  90: [4, 9, 0.7],
  30: [5, 12, 0.6],
  40: [6, 12, 0.6],
  60: [3, 7, 0.7],
};

export type Landscape = {
  frame: Frame;
  heights: HeightField;
  field: ArrivalField;
  cover: SceneGrids["cover"];
};

export function coverAt(cover: SceneGrids["cover"], u: number, v: number): number {
  if (!cover) return 10;
  const c = Math.min(cover.cols - 1, Math.max(0, Math.floor(u * cover.cols)));
  const r = Math.min(cover.rows - 1, Math.max(0, Math.floor(v * cover.rows)));
  return cover.classes[r * cover.cols + c]!;
}

function clump(x: number, z: number): number {
  const s = Math.sin(x * 0.0061 + Math.sin(z * 0.0043) * 2.1) * Math.cos(z * 0.0057 - Math.sin(x * 0.0037) * 1.7);
  return 0.5 + 0.5 * s;
}

type Placed = { x: number; y: number; z: number; height: number; width: number; turn: number; tint: number; arrival: number };

function place(land: Landscape, count: number, random: () => number, accept: (x: number, z: number) => boolean, area: () => { x: number; z: number }): Placed[] {
  const out: Placed[] = [];
  for (let attempt = 0; attempt < count * 10 && out.length < count; attempt += 1) {
    const { x, z } = area();
    if (!accept(x, z)) continue;
    const { u, v } = land.frame.uv(x, z);
    if (u < 0.002 || u > 0.998 || v < 0.002 || v > 0.998) continue;
    const cls = coverAt(land.cover, u, v);
    const density = DENSITY[cls] ?? 0;
    if (random() > density * (0.45 + 0.75 * clump(x, z))) continue;
    const [lo, hi, ratio] = FORM[cls] ?? FORM[10]!;
    const height = lo + (hi - lo) * random() ** 1.4;
    out.push({
      x,
      y: land.heights.at(x, z),
      z,
      height,
      width: height * ratio * (0.8 + 0.4 * random()),
      turn: random() * Math.PI * 2,
      tint: random(),
      arrival: arrivalAt(land.field, u, v) ?? 1,
    });
  }
  return out;
}

function lowPolyTree(): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(0.045, 0.07, 0.42, 4, 1, true).translate(0, 0.21, 0);
  const crown = new THREE.IcosahedronGeometry(0.34, 0).scale(1, 1.3, 1).translate(0, 0.66, 0);
  const parts = [trunk, crown].map((part) => (part.index ? part.toNonIndexed() : part));
  const positions: number[] = [];
  const part: number[] = [];
  parts.forEach((geometry, index) => {
    const array = geometry.getAttribute("position").array;
    for (let i = 0; i < array.length; i += 1) positions.push(array[i]!);
    for (let i = 0; i < array.length / 3; i += 1) part.push(index);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("part", new THREE.Float32BufferAttribute(part, 1));
  geometry.computeVertexNormals();
  return geometry;
}

const TREE_VERT = `
attribute float part;
attribute vec3 iPos;
attribute vec4 iShape;
attribute float iArrival;
uniform float uProgress;
uniform float uBand;
uniform float uTime;
uniform float uFar;
varying vec3 vColor;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vDist;
varying float vGlow;
void main() {
  float since = uProgress - iArrival;
  float can = step(iArrival, 0.995);
  float burnt = can * smoothstep(0.0, uBand * 1.4, since);
  float burning = can * step(0.0, since) * (1.0 - smoothstep(0.0, uBand, since));
  float h = fract(sin(dot(iPos.xz, vec2(12.9898, 78.233))) * 43758.5453);
  vec3 p = position;
  vec3 crownCentre = vec3(0.0, 0.66, 0.0);
  if (part > 0.5) p = crownCentre + (p - crownCentre) * mix(1.0, 0.42 + 0.2 * h, burnt);
  // Burnt snags stand lower, and some have fallen.
  p.y *= mix(1.0, 0.6 + 0.25 * h, burnt);
  float c = cos(iShape.z);
  float s = sin(iShape.z);
  mat2 turn = mat2(c, -s, s, c);
  p.xz = turn * p.xz;
  vec3 n = normal;
  n.xz = turn * n.xz;
  p.xz *= iShape.y;
  p.y *= iShape.x;
  float sway = sin(uTime * 1.3 + iPos.x * 0.05 + iPos.z * 0.07) * 0.012 * p.y * part;
  p.x += sway;
  float d = distance(cameraPosition, iPos);
  float keep = (1.0 - smoothstep(uFar * 0.85, uFar, d)) * (1.0 - burnt * step(h, 0.4));
  vec3 world = iPos + p * keep;
  vWorld = world;
  vNormal = normalize(n);
  vec3 leaf = mix(vec3(0.12, 0.22, 0.08), vec3(0.25, 0.32, 0.12), iShape.w);
  vec3 bark = vec3(0.22, 0.16, 0.11);
  vec3 col = mix(bark, leaf, part);
  col = mix(col, vec3(0.13, 0.05, 0.02), burning * 0.7);
  col = mix(col, vec3(0.045, 0.04, 0.035), burnt);
  vColor = col;
  vGlow = burning * (0.3 + 0.7 * part);
  vec4 mv = viewMatrix * vec4(world, 1.0);
  vDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const TREE_FRAG = `
precision highp float;
uniform vec3 uSun;
uniform vec3 uFirePos;
uniform float uFireGlow;
uniform float uTime;
varying vec3 vColor;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vDist;
varying float vGlow;
${NOISE_GLSL}
${FOG_GLSL}
void main() {
  vec3 n = normalize(vNormal);
  float ndl = max(dot(n, uSun), 0.0);
  vec3 col = vColor * (0.5 + 0.5 * n.y * 0.6 + 1.0 * ndl);
  vec3 toFire = uFirePos - vWorld;
  float d2 = dot(toFire.xz, toFire.xz);
  float fl = uFireGlow * exp(-d2 / 2.5e5) * max(dot(n, normalize(toFire)), 0.0);
  col = col * (1.0 + vec3(1.2, 0.5, 0.12) * fl) + vec3(1.0, 0.42, 0.12) * fl * 0.05;
  float flick = noise2(vec2(vWorld.y * 0.3 - uTime * 3.0, vWorld.x * 0.1));
  vec3 glow = vec3(1.0, 0.3, 0.05) * vGlow * (0.35 + 0.9 * flick);
  gl_FragColor = vec4(applyFog(col, vDist) + glow, 1.0);
}
`;

const BILLBOARD_VERT = `
attribute vec3 iPos;
attribute vec4 iShape;
attribute float iArrival;
uniform float uProgress;
uniform float uBand;
varying vec2 vUv;
varying float vTint;
varying float vBurnt;
varying float vDist;
varying vec3 vWorld;
void main() {
  float since = uProgress - iArrival;
  vBurnt = step(iArrival, 0.995) * smoothstep(0.0, uBand * 1.4, since);
  vTint = iShape.w;
  vUv = vec2(position.x + 0.5, position.y + 0.5);
  vec3 toCam = cameraPosition - iPos;
  toCam.y = 0.0;
  vec3 right = normalize(vec3(toCam.z, 0.0, -toCam.x) + 1e-5);
  vec3 world = iPos + right * position.x * iShape.y + vec3(0.0, vUv.y * iShape.x, 0.0);
  vWorld = world;
  vec4 mv = viewMatrix * vec4(world, 1.0);
  vDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const BILLBOARD_FRAG = `
precision highp float;
varying vec2 vUv;
varying float vTint;
varying float vBurnt;
varying float vDist;
varying vec3 vWorld;
${NOISE_GLSL}
${FOG_GLSL}
void main() {
  vec2 p = vUv - vec2(0.5, 0.62);
  float n = noise2(vUv * 6.0 + vTint * 17.0);
  float r = length(p * vec2(1.0, 1.25)) * 2.0;
  float crown = step(r, 0.78 + 0.22 * n) * (1.0 - vBurnt * step(0.35 + 0.3 * n, r));
  float trunk = step(abs(vUv.x - 0.5), 0.04) * step(vUv.y, 0.4);
  if (crown + trunk < 0.5) discard;
  vec3 leaf = mix(vec3(0.12, 0.21, 0.08), vec3(0.24, 0.31, 0.12), vTint);
  vec3 col = crown > 0.5 ? leaf * (0.75 + 0.6 * (vUv.y - 0.3) + 0.25 * n) : vec3(0.2, 0.15, 0.1);
  col = mix(col, vec3(0.05, 0.045, 0.04), vBurnt);
  gl_FragColor = vec4(applyFog(col, vDist), 1.0);
}
`;

function instanced(base: THREE.BufferGeometry, trees: Placed[]): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = base.index;
  for (const [name, attribute] of Object.entries(base.attributes)) geometry.setAttribute(name, attribute);
  const pos = new Float32Array(trees.length * 3);
  const shape = new Float32Array(trees.length * 4);
  const arrival = new Float32Array(trees.length);
  trees.forEach((tree, i) => {
    pos.set([tree.x, tree.y - 0.5, tree.z], i * 3);
    shape.set([tree.height, tree.width, tree.turn, tree.tint], i * 4);
    arrival[i] = tree.arrival;
  });
  geometry.setAttribute("iPos", new THREE.InstancedBufferAttribute(pos, 3));
  geometry.setAttribute("iShape", new THREE.InstancedBufferAttribute(shape, 4));
  geometry.setAttribute("iArrival", new THREE.InstancedBufferAttribute(arrival, 1));
  geometry.instanceCount = trees.length;
  return geometry;
}

export type Vegetation = { near: THREE.Mesh; far: THREE.Mesh; counts: { near: number; far: number }; setFar(metres: number): void };

/**
 * Low-poly trees in a disc around the fire, where the camera spends its time; flat billboards
 * from there to the edge of the box. Both follow the land cover, in clumps.
 */
export function vegetation(
  land: Landscape,
  focus: { x: number; z: number },
  nearCount: number,
  farCount: number,
  nearRadius: number,
  farRadius: number,
  random: () => number,
  uniforms: SceneUniforms,
): Vegetation {
  const ring = (inner: number, outer: number) => (): { x: number; z: number } => {
    // Uniform over the annulus area.
    const r = Math.sqrt(inner * inner + random() * (outer * outer - inner * inner));
    const a = random() * Math.PI * 2;
    return { x: focus.x + Math.cos(a) * r, z: focus.z + Math.sin(a) * r };
  };
  const near = place(land, nearCount, random, () => true, ring(0, nearRadius));
  const far = place(land, farCount, random, () => true, ring(nearRadius * 0.9, farRadius));

  const shared = {
    uProgress: uniforms.uProgress,
    uBand: uniforms.uBand,
    uTime: uniforms.uTime,
    uSun: uniforms.uSun,
    uFirePos: uniforms.uFirePos,
    uFireGlow: uniforms.uFireGlow,
    uFogColor: uniforms.uFogColor,
    uFogDensity: uniforms.uFogDensity,
  };
  const uFar = { value: 6000 };
  const nearMesh = new THREE.Mesh(
    instanced(lowPolyTree(), near),
    new THREE.ShaderMaterial({ uniforms: { ...shared, uFar }, vertexShader: TREE_VERT, fragmentShader: TREE_FRAG }),
  );
  const farMesh = new THREE.Mesh(
    instanced(new THREE.PlaneGeometry(1, 1), far),
    new THREE.ShaderMaterial({ uniforms: shared, vertexShader: BILLBOARD_VERT, fragmentShader: BILLBOARD_FRAG }),
  );
  nearMesh.frustumCulled = false;
  farMesh.frustumCulled = false;
  return {
    near: nearMesh,
    far: farMesh,
    counts: { near: near.length, far: far.length },
    setFar: (metres) => {
      uFar.value = metres;
    },
  };
}
