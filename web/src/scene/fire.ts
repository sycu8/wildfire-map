import * as THREE from "three";

/** Shared animation clock and pixel scale for every fire material. Frozen when motion is reduced. */
export type FireUniforms = {
  uTime: { value: number };
  uStrength: { value: number };
  uHalfWidth: { value: number };
};

export function createFireUniforms(): FireUniforms {
  return { uTime: { value: 0 }, uStrength: { value: 1 }, uHalfWidth: { value: 1000 } };
}

const NOISE = `
float fHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float fNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fHash(i), fHash(i + vec2(1.0, 0.0)), f.x), mix(fHash(i + vec2(0.0, 1.0)), fHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

/**
 * Upright billboard: it turns to the camera around world up, so a flame never lies down on a
 * slope. Size comes from the instance scale (x width, y height), base at the instance origin.
 */
const FLAME_VERT = `
uniform float uTime;
varying vec2 vUv;
varying vec3 vColor;
varying float vPhase;
void main() {
  // Hue from the heat level, at full brightness, so the hottest (darkest legend) colour still burns bright.
  vColor = instanceColor / max(max(instanceColor.r, instanceColor.g), 1e-3);
  vUv = vec2(position.x, position.y + 0.5);
  vec3 origin = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float w = length(instanceMatrix[0].xyz);
  float h = length(instanceMatrix[1].xyz);
  vPhase = fract(sin(dot(origin.xz, vec2(0.000127, 0.000311))) * 4375.85);
  vec4 center = modelViewMatrix * vec4(origin, 1.0);
  vec3 up = normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  // Looking straight down, world up points at the camera and the card would collapse to a dot,
  // so it turns to face the screen instead.
  float lean = length(up.xy);
  vec2 screenUp = lean > 1e-3 ? up.xy / lean : vec2(0.0, 1.0);
  vec3 right = vec3(screenUp.y, -screenUp.x, 0.0);
  up = normalize(mix(vec3(screenUp, 0.0), up, smoothstep(0.3, 0.7, lean)));
  // A little sway at the tip only; the base stays planted.
  float sway = (sin(uTime * 2.3 + vPhase * 6.28) * 0.08) * vUv.y * vUv.y;
  vec3 p = center.xyz + right * (position.x + sway) * w + up * vUv.y * h;
  gl_Position = projectionMatrix * vec4(p, 1.0);
}
`;

/** Three noise-licked tongues, the middle one tallest: white-hot core, orange body, red tips. */
const FLAME_FRAG = `
precision highp float;
uniform float uTime;
uniform float uStrength;
varying vec2 vUv;
varying vec3 vColor;
varying float vPhase;
${NOISE}
void main() {
  float t = uTime * 1.7 + vPhase * 11.0;
  float y = vUv.y;
  float n = fNoise(vec2(vUv.x * 4.0 + vPhase * 9.0, y * 3.2 - t * 2.4)) * 0.65
    + fNoise(vec2(vUv.x * 9.0 - vPhase * 5.0, y * 7.0 - t * 4.1)) * 0.35;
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
  vec3 red = vec3(0.86, 0.16, 0.03);
  vec3 col = mix(red, vColor, smoothstep(0.1, 0.65, body));
  col = mix(col, vec3(1.0, 0.93, 0.7), core * 0.85);
  gl_FragColor = vec4(col * body * uStrength, body * uStrength);
}
`;

/**
 * Smoke puffs, three per fire, each on its own loop: rise, drift downwind, swell and thin out.
 * instanceColor carries (phase, heat, unused).
 */
const SMOKE_VERT = `
uniform float uTime;
varying vec2 vQuad;
varying float vAlpha;
varying float vSeed;
void main() {
  vec3 origin = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float size = length(instanceMatrix[0].xyz);
  float phase = instanceColor.r;
  float heat = instanceColor.g;
  float life = fract(uTime * 0.07 + phase);
  vSeed = phase * 17.0 + floor(uTime * 0.07 + phase);
  vec3 drift = vec3(0.9, 0.0, -0.35) * life * size * 1.6;
  vec3 world = origin + drift + vec3(0.0, life * size * 2.6, 0.0);
  vec4 mv = modelViewMatrix * vec4(world, 1.0);
  float grow = size * (0.55 + 1.25 * life);
  vQuad = position.xy;
  mv.xy += position.xy * grow;
  vAlpha = smoothstep(0.0, 0.18, life) * (1.0 - smoothstep(0.5, 1.0, life)) * (0.55 + 0.45 * heat);
  gl_Position = projectionMatrix * mv;
}
`;

const SMOKE_FRAG = `
precision highp float;
uniform float uStrength;
varying vec2 vQuad;
varying float vAlpha;
varying float vSeed;
${NOISE}
void main() {
  float r = length(vQuad) * 2.0;
  if (r > 1.0) discard;
  float n = fNoise(vQuad * 3.5 + vSeed);
  float puff = (1.0 - smoothstep(0.25 + 0.3 * n, 1.0, r)) * (0.7 + 0.3 * n);
  // Pale against the dark terrain, as smoke reads from the air; the darker core keeps some body.
  vec3 col = mix(vec3(0.58, 0.56, 0.54), vec3(0.88, 0.86, 0.83), n * smoothstep(0.0, 0.8, r + 0.3));
  gl_FragColor = vec4(col, puff * vAlpha * 0.62 * uStrength);
}
`;

/**
 * Fire front: a centre line widened in the vertex shader by a constant number of screen pixels,
 * so the front reads the same at the country overview and at a valley.
 */
const FRONT_VERT = `
attribute float along;
attribute float metres;
attribute float side;
attribute vec3 normalDir;
uniform float uHalfWidth;
uniform float uWidthScale;
varying float vAlong;
varying float vMetres;
varying float vSide;
void main() {
  vAlong = along;
  vMetres = metres;
  vSide = side;
  vec3 p = position + normalDir * side * uHalfWidth * uWidthScale;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const FRONT_FRAG = `
precision highp float;
uniform float uTime;
uniform float uStrength;
varying float vAlong;
varying float vMetres;
varying float vSide;
${NOISE}
void main() {
  float across = 1.0 - abs(vSide);
  float flicker = fNoise(vec2(vMetres * 0.0004 - uTime * 2.6, uTime * 0.7));
  float heat = 0.6 + 0.4 * flicker;
  vec3 col = mix(vec3(0.9, 0.2, 0.03), vec3(1.0, 0.66, 0.16), across * heat);
  col = mix(col, vec3(1.0, 0.93, 0.68), smoothstep(0.7, 1.0, across) * flicker * 0.7);
  float ends = smoothstep(0.0, 0.04, vAlong) * smoothstep(1.0, 0.96, vAlong);
  float body = smoothstep(0.0, 0.5, across) * ends * uStrength;
  gl_FragColor = vec4(col * body * heat, body);
}
`;

/** Spread path, as in the clip: a thin pale dashed line, dashes a fixed number of pixels long, marching slowly. */
const PATH_FRAG = `
precision highp float;
uniform float uTime;
uniform float uHalfWidth;
varying float vMetres;
varying float vSide;
varying float vAlong;
void main() {
  float across = 1.0 - smoothstep(0.55, 1.0, abs(vSide));
  float dash = step(0.42, fract(vMetres / (uHalfWidth * 7.0) - uTime * 0.5));
  float ends = smoothstep(0.0, 0.02, vAlong) * smoothstep(1.0, 0.98, vAlong);
  gl_FragColor = vec4(vec3(1.0, 0.88, 0.56), across * dash * ends * 0.92);
}
`;

/**
 * Fire shaders write premultiplied colour with coverage in alpha. Over dark imagery they add
 * light; over the pale drawn map, where added light would wash out to white, they paint over.
 */
function glowBlend(material: THREE.ShaderMaterial, over = false): THREE.ShaderMaterial {
  material.transparent = true;
  material.depthWrite = false;
  material.toneMapped = false;
  material.blending = THREE.CustomBlending;
  material.blendSrc = THREE.OneFactor;
  material.blendDst = over ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor;
  material.blendEquation = THREE.AddEquation;
  return material;
}

export function flameMaterial(fire: FireUniforms, over = false): THREE.ShaderMaterial {
  return glowBlend(
    new THREE.ShaderMaterial({
      uniforms: { uTime: fire.uTime, uStrength: fire.uStrength },
      vertexShader: FLAME_VERT,
      fragmentShader: FLAME_FRAG,
    }),
    over,
  );
}

export function smokeMaterial(fire: FireUniforms): THREE.ShaderMaterial {
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: fire.uTime, uStrength: fire.uStrength },
    vertexShader: SMOKE_VERT,
    fragmentShader: SMOKE_FRAG,
    transparent: true,
    depthWrite: false,
  });
  material.toneMapped = false;
  return material;
}

export function frontMaterial(fire: FireUniforms, over = false): THREE.ShaderMaterial {
  const material = glowBlend(
    new THREE.ShaderMaterial({
      uniforms: { uTime: fire.uTime, uStrength: fire.uStrength, uHalfWidth: fire.uHalfWidth, uWidthScale: { value: 1 } },
      vertexShader: FRONT_VERT,
      fragmentShader: FRONT_FRAG,
      side: THREE.DoubleSide,
    }),
    over,
  );
  material.polygonOffset = true;
  material.polygonOffsetFactor = -2;
  material.polygonOffsetUnits = -2;
  return material;
}

export function pathMaterial(fire: FireUniforms): THREE.ShaderMaterial {
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: fire.uTime, uHalfWidth: fire.uHalfWidth, uWidthScale: { value: 0.42 } },
    vertexShader: FRONT_VERT,
    fragmentShader: PATH_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  material.toneMapped = false;
  material.polygonOffset = true;
  material.polygonOffsetFactor = -2;
  material.polygonOffsetUnits = -2;
  return material;
}

/** Unit flame card, x in [-0.5, 0.5], y in [-0.5, 0.5]; the vertex shader puts its base at the origin. */
export function flameGeometry(): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(1, 1, 1, 1);
}

export function smokeGeometry(): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(1, 1, 1, 1);
}

/** Centre line plus a sideways unit vector per vertex; the width is applied in the shader. */
export function frontGeometry(points: THREE.Vector3[]): THREE.BufferGeometry | null {
  if (points.length < 2) return null;
  const positions: number[] = [];
  const normals: number[] = [];
  const sides: number[] = [];
  const along: number[] = [];
  const metres: number[] = [];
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
    const p = points[i];
    for (const side of [1, -1]) {
      positions.push(p.x, p.y, p.z);
      normals.push(-dir.z, 0, dir.x);
      sides.push(side);
      along.push(lengths[i] / total);
      metres.push(lengths[i]);
    }
  }
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normalDir", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("side", new THREE.Float32BufferAttribute(sides, 1));
  geometry.setAttribute("along", new THREE.Float32BufferAttribute(along, 1));
  geometry.setAttribute("metres", new THREE.Float32BufferAttribute(metres, 1));
  geometry.setIndex(index);
  return geometry;
}

/**
 * The part of a burn ring facing the newest detections: where the fire was last seen moving.
 * Returns the ring as an open polyline, or null when the detections carry no direction.
 */
export function leadingEdge(ring: number[][], latest: { lon: number; lat: number }, centroid: { lon: number; lat: number }): number[][] | null {
  const body = ring.slice(0, -1);
  if (body.length < 3) return null;
  const dx = latest.lon - centroid.lon;
  const dy = latest.lat - centroid.lat;
  const reach = Math.hypot(dx, dy);
  if (reach < 1e-4) return null;
  const facing = body.map((pair) => {
    const vx = pair[0] - centroid.lon;
    const vy = pair[1] - centroid.lat;
    return (vx * dx + vy * dy) / (reach * Math.max(1e-6, Math.hypot(vx, vy)));
  });
  let best = -1;
  for (let i = 0; i < body.length; i += 1) if (best < 0 || facing[i] > facing[best]) best = i;
  const arc = [body[best]];
  for (let step = 1; step < body.length / 2; step += 1) {
    const i = (best + step) % body.length;
    if (facing[i] < 0.25) break;
    arc.push(body[i]);
  }
  for (let step = 1; step < body.length / 2; step += 1) {
    const i = (best - step + body.length) % body.length;
    if (facing[i] < 0.25) break;
    arc.unshift(body[i]);
  }
  return arc.length >= 2 ? arc : null;
}
