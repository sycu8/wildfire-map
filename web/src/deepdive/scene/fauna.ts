import * as THREE from "three";
import type { HeightField } from "./terrain.ts";

const MIN_PX_VERT = `
attribute float flex;
attribute float iPhase;
uniform float uTime;
uniform float uPxToWorld;
uniform float uMinPx;
uniform float uRate;
uniform float uKind;
varying float vShade;
void main() {
  vec3 p = position;
  float t = uTime * uRate + iPhase * 6.28;
  if (uKind < 0.5) {
    // Wing tips rise and fall; the body barely moves.
    p.y += sin(t) * 0.45 * abs(p.x) * flex;
  } else if (flex != 0.0) {
    // Legs swing about the hip, opposite pairs out of step.
    float swing = sin(t) * 0.55 * flex;
    float hip = 0.95;
    float dy = p.y - hip;
    p.z += -dy * sin(swing);
    p.y = hip + dy * cos(swing);
  }
  vec3 origin = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float size = length(instanceMatrix[0].xyz);
  vec4 centre = viewMatrix * vec4(origin, 1.0);
  float depth = max(1.0, -centre.z);
  float grow = max(1.0, uMinPx * depth * uPxToWorld / max(size, 1e-3));
  vec4 world = instanceMatrix * vec4(p * grow, 1.0);
  vShade = 0.75 + 0.25 * normalize(mat3(instanceMatrix) * vec3(0.0, 1.0, 0.0)).y;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const FRAG = `
precision highp float;
uniform vec3 uColour;
varying float vShade;
void main() {
  gl_FragColor = vec4(uColour * vShade, 1.0);
}
`;

function birdGeometry(): THREE.BufferGeometry {
  // Span 1 across x, nose toward -z.
  const v = [
    [0, 0, -0.2], [0, 0, 0.18], [-0.5, 0.02, 0.05],
    [0, 0, 0.18], [0, 0, -0.2], [0.5, 0.02, 0.05],
    [0, 0, 0.1], [-0.07, 0, 0.32], [0.07, 0, 0.32],
  ];
  const flex = [0, 0, 1, 0, 0, 1, 0, 0, 0];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(v.flat(), 3));
  geometry.setAttribute("flex", new THREE.Float32BufferAttribute(flex, 1));
  return geometry;
}

/** A deer-sized runner, 1.6 m nose to tail, facing -z. Legs carry ±1 in `flex` for the gait. */
function runnerGeometry(): THREE.BufferGeometry {
  const parts: [THREE.BufferGeometry, number][] = [
    [new THREE.BoxGeometry(0.42, 0.42, 1.15).translate(0, 1.12, 0), 0],
    [new THREE.BoxGeometry(0.2, 0.5, 0.2).rotateX(-0.5).translate(0, 1.42, -0.6), 0],
    [new THREE.BoxGeometry(0.2, 0.2, 0.36).translate(0, 1.64, -0.78), 0],
    [new THREE.BoxGeometry(0.1, 0.95, 0.1).translate(-0.14, 0.48, -0.45), 1],
    [new THREE.BoxGeometry(0.1, 0.95, 0.1).translate(0.14, 0.48, -0.45), -1],
    [new THREE.BoxGeometry(0.1, 0.95, 0.1).translate(-0.14, 0.48, 0.45), -1],
    [new THREE.BoxGeometry(0.1, 0.95, 0.1).translate(0.14, 0.48, 0.45), 1],
  ];
  const positions: number[] = [];
  const flex: number[] = [];
  for (const [box, leg] of parts) {
    const flat = box.toNonIndexed();
    const array = flat.getAttribute("position").array;
    for (let i = 0; i < array.length; i += 1) positions.push(array[i]!);
    for (let i = 0; i < array.length / 3; i += 1) flex.push(leg);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("flex", new THREE.Float32BufferAttribute(flex, 1));
  return geometry;
}

function herd(geometry: THREE.BufferGeometry, count: number, kind: 0 | 1, colour: string, uniforms: { uTime: { value: number }; uPxToWorld: { value: number } }): THREE.InstancedMesh {
  const phase = new Float32Array(count);
  for (let i = 0; i < count; i += 1) phase[i] = i / Math.max(1, count);
  geometry.setAttribute("iPhase", new THREE.InstancedBufferAttribute(phase, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: uniforms.uTime,
      uPxToWorld: uniforms.uPxToWorld,
      uMinPx: { value: kind === 0 ? 9 : 6 },
      uRate: { value: kind === 0 ? 7.5 : 13 },
      uKind: { value: kind },
      uColour: { value: new THREE.Color(colour) },
    },
    vertexShader: MIN_PX_VERT,
    fragmentShader: FRAG,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return mesh;
}

type Mover = { sx: number; sy: number; sz: number; heading: number; speed: number; period: number; offset: number; cycle: number };

export type Fauna = {
  birds: THREE.InstancedMesh;
  animals: THREE.InstancedMesh;
  update(time: number, front: { x: number; y: number; z: number } | null, ahead: (random: () => number) => { x: number; z: number } | null): void;
  setVisible(visible: boolean): void;
};

/**
 * A few birds lift off near the smoke and fly away from it; a few animals bolt away from the
 * front across the slope. Kept small and few on purpose.
 */
export function fauna(heights: HeightField, birdCount: number, animalCount: number, wind: { x: number; z: number }, random: () => number, uniforms: { uTime: { value: number }; uPxToWorld: { value: number } }): Fauna {
  const birds = herd(birdGeometry(), birdCount, 0, "#1d1b1a", uniforms);
  const animals = herd(runnerGeometry(), animalCount, 1, "#5a3f27", uniforms);
  const birdState: Mover[] = Array.from({ length: birdCount }, (_, i) => ({ sx: 0, sy: 0, sz: 0, heading: 0, speed: 16 + random() * 6, period: 26 + random() * 10, offset: i / birdCount, cycle: -1 }));
  const animalState: Mover[] = Array.from({ length: animalCount }, (_, i) => ({ sx: 0, sy: 0, sz: 0, heading: 0, speed: 8 + random() * 4, period: 11 + random() * 5, offset: i / animalCount, cycle: -1 }));
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let visible = true;

  return {
    birds,
    animals,
    setVisible(value) {
      visible = value;
      birds.visible = value;
      animals.visible = value;
    },
    update(time, front, ahead) {
      if (!visible || !front) {
        birds.count = 0;
        animals.count = 0;
        return;
      }
      birdState.forEach((bird, i) => {
        const t = time / bird.period + bird.offset;
        const cycle = Math.floor(t);
        const life = t - cycle;
        if (cycle !== bird.cycle) {
          bird.cycle = cycle;
          // Away from the smoke, which leans downwind: fly upwind-ish and to the sides.
          const away = Math.atan2(-wind.z, -wind.x) + (random() - 0.5) * 2.2;
          bird.heading = away;
          bird.sx = front.x + (random() - 0.5) * 300;
          bird.sz = front.z + (random() - 0.5) * 300;
          bird.sy = front.y + 120 + random() * 160;
        }
        const travel = life * bird.period * bird.speed;
        pos.set(bird.sx + Math.cos(bird.heading) * travel, bird.sy + life * 90 + Math.sin(life * 9 + i) * 6, bird.sz + Math.sin(bird.heading) * travel);
        const fade = Math.min(1, life * 8, (1 - life) * 8);
        quat.setFromAxisAngle(up, -bird.heading - Math.PI / 2);
        scale.setScalar(3.2 * Math.max(0.001, fade));
        birds.setMatrixAt(i, matrix.compose(pos, quat, scale));
      });
      birds.count = birdCount;
      birds.instanceMatrix.needsUpdate = true;

      let shown = 0;
      animalState.forEach((animal) => {
        const t = time / animal.period + animal.offset;
        const cycle = Math.floor(t);
        const life = t - cycle;
        if (cycle !== animal.cycle) {
          animal.cycle = cycle;
          const start = ahead(random);
          if (start) {
            animal.sx = start.x;
            animal.sz = start.z;
            animal.heading = Math.atan2(start.z - front.z, start.x - front.x) + (random() - 0.5) * 0.6;
          } else animal.sx = Number.NaN;
        }
        if (Number.isNaN(animal.sx)) return;
        const travel = life * animal.period * animal.speed;
        const x = animal.sx + Math.cos(animal.heading) * travel;
        const z = animal.sz + Math.sin(animal.heading) * travel;
        pos.set(x, heights.at(x, z), z);
        const fade = Math.min(1, life * 10, (1 - life) * 10);
        quat.setFromAxisAngle(up, -animal.heading - Math.PI / 2);
        scale.setScalar(1.5 * Math.max(0.001, fade));
        animals.setMatrixAt(shown, matrix.compose(pos, quat, scale));
        shown += 1;
      });
      animals.count = shown;
      animals.instanceMatrix.needsUpdate = true;
    },
  };
}
