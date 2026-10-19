import * as THREE from "three";
import type { Site } from "./field.ts";
import { NOISE_GLSL, type Frame, type HeightField, type SceneUniforms } from "./terrain.ts";

/** Premultiplied colour with coverage in alpha, added over the scene. */
function additive(material: THREE.ShaderMaterial): THREE.ShaderMaterial {
  material.transparent = true;
  material.depthWrite = false;
  material.blending = THREE.CustomBlending;
  material.blendSrc = THREE.OneFactor;
  material.blendDst = THREE.OneFactor;
  material.blendEquation = THREE.AddEquation;
  return material;
}

const HIDE = "gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return;";

/**
 * Upright card, base planted, turned to the camera around world up. Flames burn for one front
 * band after the field reaches their site, swelling then dying back. A minimum on-screen height
 * keeps a front readable from the overview without making close flames huge.
 */
const FLAME_VERT = `
attribute vec3 iPos;
attribute vec3 iShape;
attribute float iArrival;
uniform float uProgress;
uniform float uBand;
uniform float uTime;
uniform float uPxToWorld;
varying vec2 vUv;
varying float vPhase;
varying float vEnv;
void main() {
  float life = (uProgress - iArrival) / uBand;
  if (life < 0.0 || life > 1.0) { ${HIDE} }
  float env = smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.45, 1.0, life));
  if (env < 0.02) { ${HIDE} }
  vEnv = env;
  vPhase = iShape.z;
  vUv = vec2(position.x, position.y + 0.5);
  vec4 centre = viewMatrix * vec4(iPos, 1.0);
  float depth = max(1.0, -centre.z);
  float h = iShape.y * (0.55 + 0.45 * env) * (0.85 + 0.3 * sin(uTime * 3.1 + vPhase * 6.28));
  h = max(h, 12.0 * depth * uPxToWorld * env);
  float w = h * iShape.x;
  vec3 up = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  float lean = length(up.xy);
  vec2 screenUp = lean > 1e-3 ? up.xy / lean : vec2(0.0, 1.0);
  vec3 right = vec3(screenUp.y, -screenUp.x, 0.0);
  up = normalize(mix(vec3(screenUp, 0.0), up, smoothstep(0.3, 0.7, lean)));
  float sway = sin(uTime * 2.3 + vPhase * 6.28) * 0.08 * vUv.y * vUv.y;
  vec3 p = centre.xyz + right * (position.x + sway) * w + up * vUv.y * h;
  // Pull toward the camera a little so the slope it stands on does not cut the base.
  p += normalize(-centre.xyz) * h * 0.25;
  gl_Position = projectionMatrix * vec4(p, 1.0);
}
`;

const FLAME_FRAG = `
precision highp float;
uniform float uTime;
varying vec2 vUv;
varying float vPhase;
varying float vEnv;
${NOISE_GLSL}
void main() {
  float t = uTime * 1.7 + vPhase * 11.0;
  float y = vUv.y;
  float n = noise2(vec2(vUv.x * 4.0 + vPhase * 9.0, y * 3.2 - t * 2.4)) * 0.65
    + noise2(vec2(vUv.x * 9.0 - vPhase * 5.0, y * 7.0 - t * 4.1)) * 0.35;
  float x = vUv.x + (n - 0.5) * 0.3 * y;
  float body = 0.0;
  for (int i = 0; i < 3; i++) {
    float side = float(i) - 1.0;
    float h = side == 0.0 ? 1.0 : 0.58 + 0.16 * sin(t * 1.3 + side * 2.1 + vPhase * 5.0);
    float yy = y / h;
    float w = (side == 0.0 ? 0.3 : 0.2) * pow(max(1.0 - yy, 0.0), 0.75) * (0.82 + 0.36 * n);
    float tongue = (1.0 - smoothstep(w * 0.4, w, abs(x - side * 0.21))) * (1.0 - smoothstep(0.45 + 0.4 * n, 1.0, yy));
    body = max(body, tongue);
  }
  body *= smoothstep(0.0, 0.12, y + 0.03);
  if (body < 0.01) discard;
  float core = body * body * (1.0 - smoothstep(0.1, 0.62, y));
  vec3 col = mix(vec3(0.86, 0.16, 0.03), vec3(1.0, 0.55, 0.12), smoothstep(0.1, 0.65, body));
  col = mix(col, vec3(1.0, 0.93, 0.7), core * 0.85);
  float a = body * (0.6 + 0.4 * vEnv);
  gl_FragColor = vec4(col * a, a);
}
`;

const HALO_VERT = `
attribute vec3 iPos;
attribute vec3 iShape;
attribute float iArrival;
uniform float uProgress;
uniform float uBand;
uniform float uTime;
uniform float uPxToWorld;
varying vec2 vQuad;
varying float vEnv;
void main() {
  float life = (uProgress - iArrival) / uBand;
  if (life < 0.0 || life > 1.0) { ${HIDE} }
  float env = smoothstep(0.0, 0.15, life) * (1.0 - smoothstep(0.4, 1.0, life));
  if (env < 0.02) { ${HIDE} }
  vEnv = env * (0.8 + 0.2 * sin(uTime * 4.0 + iShape.z * 40.0));
  vQuad = position.xy * 2.0;
  vec4 centre = viewMatrix * vec4(iPos + vec3(0.0, iShape.y * 0.4, 0.0), 1.0);
  float depth = max(1.0, -centre.z);
  float size = max(iShape.y * 3.2, 26.0 * depth * uPxToWorld);
  centre.xy += position.xy * size;
  centre.xyz += normalize(-centre.xyz) * size * 0.4;
  gl_Position = projectionMatrix * centre;
}
`;

const HALO_FRAG = `
precision highp float;
varying vec2 vQuad;
varying float vEnv;
void main() {
  float r2 = dot(vQuad, vQuad);
  if (r2 > 1.0) discard;
  float halo = exp(-r2 * 5.0) * (1.0 - r2);
  vec3 col = vec3(1.0, 0.45, 0.1) * halo * 0.16 * vEnv;
  gl_FragColor = vec4(col, 0.0);
}
`;

/**
 * Smoke puffs, each on its own loop: rise, swell, drift downwind, thin out. The CPU re-seeds a
 * puff at a burning spot each time its loop restarts, so the plume follows the front wherever the
 * timeline is. iShape is (rate, column height, phase); iStrength is 0 when there is nothing to burn.
 */
const SMOKE_VERT = `
attribute vec3 iPos;
attribute vec3 iShape;
attribute float iStrength;
uniform float uTime;
uniform vec2 uWind;
uniform float uWindKmh;
varying vec2 vQuad;
varying float vAlpha;
varying float vSeed;
varying float vLow;
void main() {
  if (iStrength < 0.02) { ${HIDE} }
  float clock = uTime * 0.045 * iShape.x + iShape.z;
  float life = fract(clock);
  vSeed = iShape.z * 17.0 + floor(clock);
  float rise = iShape.y * pow(life, 0.8);
  float push = (0.3 + clamp(uWindKmh / 10.0, 0.0, 2.5)) * iShape.y * life * life;
  vec3 world = iPos + vec3(uWind.x * push, rise, uWind.y * push);
  vec4 mv = viewMatrix * vec4(world, 1.0);
  float grow = iShape.y * (0.14 + 0.5 * life);
  vQuad = position.xy;
  mv.xy += position.xy * grow;
  vAlpha = smoothstep(0.0, 0.1, life) * (1.0 - smoothstep(0.4, 1.0, life)) * iStrength;
  vLow = 1.0 - smoothstep(0.0, 0.3, life);
  gl_Position = projectionMatrix * mv;
}
`;

const SMOKE_FRAG = `
precision highp float;
uniform float uTime;
varying vec2 vQuad;
varying float vAlpha;
varying float vSeed;
varying float vLow;
${NOISE_GLSL}
void main() {
  float r = length(vQuad) * 2.0;
  if (r > 1.0) discard;
  float n = noise2(vQuad * 3.2 + vSeed) * 0.65 + noise2(vQuad * 7.0 - vSeed + uTime * 0.05) * 0.35;
  float puff = (1.0 - smoothstep(0.15 + 0.4 * n, 1.0, r)) * (0.6 + 0.4 * n);
  vec3 col = mix(vec3(0.3, 0.28, 0.26), vec3(0.74, 0.71, 0.67), n * 0.6 + (1.0 - vLow) * 0.35);
  // Low in the column the smoke takes the firelight.
  col = mix(col, vec3(0.95, 0.48, 0.18), vLow * 0.4);
  gl_FragColor = vec4(col, puff * vAlpha * 0.62);
}
`;

function instancedSites(sites: Site[], frame: Frame, heights: HeightField, shape: (site: Site, i: number) => [number, number, number]): THREE.InstancedBufferGeometry {
  const base = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = base.index;
  geometry.setAttribute("position", base.getAttribute("position"));
  const pos = new Float32Array(sites.length * 3);
  const shapes = new Float32Array(sites.length * 3);
  const arrival = new Float32Array(sites.length);
  sites.forEach((site, i) => {
    const { x, z } = frame.fromUv(site.u, site.v);
    pos.set([x, heights.at(x, z), z], i * 3);
    shapes.set(shape(site, i), i * 3);
    arrival[i] = site.arrival;
  });
  geometry.setAttribute("iPos", new THREE.InstancedBufferAttribute(pos, 3));
  geometry.setAttribute("iShape", new THREE.InstancedBufferAttribute(shapes, 3));
  geometry.setAttribute("iArrival", new THREE.InstancedBufferAttribute(arrival, 1));
  geometry.instanceCount = sites.length;
  return geometry;
}

export type FireFx = {
  flames: THREE.Mesh;
  halos: THREE.Mesh;
  smoke: THREE.Mesh;
  counts: { flames: number; smoke: number };
  /** Where the front is now and how much of it burns, for the fire light. */
  front(progress: number, band: number): { x: number; y: number; z: number; share: number } | null;
  /** Re-seed smoke puffs whose loop restarted, or all of them when the timeline jumped. */
  updateSmoke(progress: number, band: number, time: number, smolder: number): void;
};

export function fireFx(
  flameSites: Site[],
  smokeCount: number,
  frame: Frame,
  heights: HeightField,
  uniforms: SceneUniforms,
  intensity: number,
  windKmh: number,
  random: () => number,
): FireFx {
  const flameHeight = 7 + intensity * 7;
  const flameGeometry = instancedSites(flameSites, frame, heights, () => [0.55 + random() * 0.25, flameHeight * (0.6 + random() * 0.8), random()]);
  const shared = { uProgress: uniforms.uProgress, uBand: uniforms.uBand, uTime: uniforms.uTime, uPxToWorld: uniforms.uPxToWorld };
  const flames = new THREE.Mesh(flameGeometry, additive(new THREE.ShaderMaterial({ uniforms: shared, vertexShader: FLAME_VERT, fragmentShader: FLAME_FRAG })));
  const halos = new THREE.Mesh(flameGeometry, additive(new THREE.ShaderMaterial({ uniforms: shared, vertexShader: HALO_VERT, fragmentShader: HALO_FRAG })));

  const base = new THREE.PlaneGeometry(1, 1);
  const smokeGeometry = new THREE.InstancedBufferGeometry();
  smokeGeometry.index = base.index;
  smokeGeometry.setAttribute("position", base.getAttribute("position"));
  const smokePos = new THREE.InstancedBufferAttribute(new Float32Array(smokeCount * 3), 3);
  const smokeStrength = new THREE.InstancedBufferAttribute(new Float32Array(smokeCount), 1);
  smokePos.setUsage(THREE.DynamicDrawUsage);
  smokeStrength.setUsage(THREE.DynamicDrawUsage);
  const shapes = new Float32Array(smokeCount * 3);
  // Fewer puffs on weak tiers grow larger so they still read as one plume.
  const puff = Math.min(1.5, Math.max(0.85, Math.sqrt(90 / Math.max(smokeCount, 1))));
  for (let i = 0; i < smokeCount; i += 1) shapes.set([0.75 + random() * 0.5, (320 + random() * 360 + intensity * 160) * puff, random()], i * 3);
  smokeGeometry.setAttribute("iPos", smokePos);
  smokeGeometry.setAttribute("iShape", new THREE.InstancedBufferAttribute(shapes, 3));
  smokeGeometry.setAttribute("iStrength", smokeStrength);
  smokeGeometry.instanceCount = smokeCount;
  const smoke = new THREE.Mesh(
    smokeGeometry,
    new THREE.ShaderMaterial({
      uniforms: { uTime: uniforms.uTime, uWind: uniforms.uWind, uWindKmh: { value: windKmh } },
      vertexShader: SMOKE_VERT,
      fragmentShader: SMOKE_FRAG,
      transparent: true,
      depthWrite: false,
    }),
  );
  for (const mesh of [flames, halos, smoke]) mesh.frustumCulled = false;
  halos.renderOrder = 2;
  smoke.renderOrder = 3;
  flames.renderOrder = 4;

  const positions = flameSites.map((site) => {
    const { x, z } = frame.fromUv(site.u, site.v);
    return { x, y: heights.at(x, z), z, arrival: site.arrival };
  });
  const cycles = new Float64Array(smokeCount).fill(Number.NaN);
  let seededAt = Number.NaN;
  return {
    flames,
    halos,
    smoke,
    counts: { flames: flameSites.length, smoke: smokeCount },
    front(progress, band) {
      let x = 0;
      let y = 0;
      let z = 0;
      let count = 0;
      for (const site of positions) {
        const since = progress - site.arrival;
        if (since < 0 || since > band) continue;
        x += site.x;
        y += site.y;
        z += site.z;
        count += 1;
      }
      if (!count) return null;
      return { x: x / count, y: y / count, z: z / count, share: count / Math.max(1, positions.length) };
    },
    updateSmoke(progress, band, time, smolder) {
      const jumped = !(Math.abs(progress - seededAt) < band * 0.4);
      let burning: typeof positions | null = null;
      let recent: typeof positions | null = null;
      let changed = false;
      for (let i = 0; i < smokeCount; i += 1) {
        const cycle = Math.floor(time * 0.045 * shapes[i * 3]! + shapes[i * 3 + 2]!);
        if (!jumped && cycle === cycles[i]) continue;
        cycles[i] = cycle;
        burning ??= positions.filter((site) => progress - site.arrival >= 0 && progress - site.arrival <= band);
        recent ??= positions.filter((site) => progress - site.arrival > band && progress - site.arrival <= 0.18);
        const pool = burning.length ? burning : recent;
        const site = pool[Math.floor(random() * pool.length)];
        if (site) smokePos.setXYZ(i, site.x, site.y, site.z);
        smokeStrength.setX(i, !site ? 0 : burning.length ? 1 : 0.2 + 0.35 * smolder);
        changed = true;
      }
      if (jumped) seededAt = progress;
      if (changed) {
        smokePos.needsUpdate = true;
        smokeStrength.needsUpdate = true;
      }
    },
  };
}
