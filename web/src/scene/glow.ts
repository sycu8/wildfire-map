import * as THREE from "three";

/** Fire marks are also drawn into the bloom target. */
export const GLOW_LAYER = 1;
/** Terrain writes depth into the bloom target, so a ridge hides the glow behind it. */
export const OCCLUDER_LAYER = 2;

export type SceneQuality = {
  tier: "high" | "low";
  bloom: boolean;
  bloomScale: number;
  bloomPasses: number;
  reliefScale: number;
  heatSize: number;
  pixelRatio: number;
};

/**
 * Phones, coarse pointers, small-memory devices, and software GL draw the low tier:
 * device pixel ratio 1, a coarser relief bake, and a smaller bloom target.
 * Bloom is dropped outright on software GL, very weak devices, and when the user asked to save data.
 */
export function pickQuality(detail: "low" | "high", software: boolean): SceneQuality {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  const memory = nav.deviceMemory;
  const cores = nav.hardwareConcurrency;
  const low = detail === "low" || coarse || software || (memory != null && memory <= 4);
  const weak = software || (memory != null && memory <= 2) || (cores != null && cores <= 2) || nav.connection?.saveData === true;
  const dpr = window.devicePixelRatio || 1;
  return {
    tier: low ? "low" : "high",
    bloom: !weak,
    bloomScale: low ? 0.25 : 0.33,
    bloomPasses: 3,
    reliefScale: low ? 1 : 2,
    heatSize: low ? 256 : 512,
    pixelRatio: Math.min(dpr, low ? 1 : 1.5),
  };
}

const BEAM_VERT = `
varying vec3 vColor;
varying float vFacing;
varying float vT;
void main() {
  vColor = instanceColor;
  vT = position.y + 0.5;
  mat3 m = mat3(modelViewMatrix) * mat3(instanceMatrix);
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  // Per vertex is smooth enough across 12 to 16 sides and keeps the fragment work to a few mixes.
  vFacing = abs(dot(normalize(m * normal), normalize(-mv.xyz)));
  gl_Position = projectionMatrix * mv;
}
`;

/** Hot base, ember-orange shaft, soft silhouette, and a top that fades into the air. */
const BEAM_FRAG = `
precision highp float;
uniform float uStrength;
varying vec3 vColor;
varying float vFacing;
varying float vT;
void main() {
  float core = pow(vFacing, 1.4);
  vec3 hot = vec3(1.0, 0.80, 0.36);
  vec3 col = mix(vColor, hot, core * (1.0 - smoothstep(0.0, 0.55, vT)) * 0.75);
  float alpha = (0.32 + 0.68 * core) * (1.0 - smoothstep(0.45, 1.0, vT));
  gl_FragColor = vec4(col * uStrength, alpha);
}
`;

const HALO_VERT = `
varying vec3 vColor;
varying vec2 vQuad;
uniform float uLift;
void main() {
  vColor = instanceColor;
  // The tail is under 1% past r = 0.75, so the quad stops there and skips that fill.
  vQuad = position.xy * 0.75;
  float size = length(instanceMatrix[0].xyz);
  vec4 center = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec4 mv = center;
  mv.xy += vQuad * size;
  // Pull the sprite toward the camera so the slope it sits on does not cut it in half.
  mv.xyz += normalize(-center.xyz) * size * uLift;
  gl_Position = projectionMatrix * mv;
}
`;

/** Bright small core, wide dim tail. The tail stays dark enough that neighbours do not merge. */
const HALO_FRAG = `
precision highp float;
uniform float uStrength;
varying vec3 vColor;
varying vec2 vQuad;
void main() {
  float r2 = dot(vQuad, vQuad);
  if (r2 > 0.5625) discard;
  float edge = 1.0 - r2;
  float core = exp(-r2 * 30.0);
  float halo = exp(-r2 * 6.5) * edge;
  vec3 col = vColor * halo * 0.55 + vec3(1.0, 0.74, 0.36) * core * 0.7;
  gl_FragColor = vec4(col * uStrength, 1.0);
}
`;

const POOL_VERT = `
varying vec3 vColor;
varying float vDisc;
void main() {
  vColor = instanceColor;
  vDisc = length(position.xz);
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`;

/** Raised-view heat cell: light pooled on the ground with no hard rim. */
const POOL_FRAG = `
precision highp float;
uniform float uStrength;
varying vec3 vColor;
varying float vDisc;
void main() {
  float d2 = vDisc * vDisc;
  float pool = exp(-d2 * 3.4) * (1.0 - smoothstep(0.85, 1.0, vDisc));
  float core = exp(-d2 * 16.0);
  vec3 col = vColor * pool * 0.9 + vec3(1.0, 0.8, 0.45) * core * 0.45;
  gl_FragColor = vec4(col * uStrength, 1.0);
}
`;

function additive(material: THREE.ShaderMaterial, oneOne: boolean): THREE.ShaderMaterial {
  material.transparent = true;
  material.depthWrite = false;
  material.toneMapped = false;
  if (oneOne) {
    material.blending = THREE.CustomBlending;
    material.blendSrc = THREE.OneFactor;
    material.blendDst = THREE.OneFactor;
    material.blendEquation = THREE.AddEquation;
  } else {
    material.blending = THREE.AdditiveBlending;
  }
  return material;
}

export function beamMaterial(): THREE.ShaderMaterial {
  return additive(
    new THREE.ShaderMaterial({ uniforms: { uStrength: { value: 1 } }, vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG }),
    false,
  );
}

export function haloMaterial(): THREE.ShaderMaterial {
  return additive(
    new THREE.ShaderMaterial({
      uniforms: { uStrength: { value: 1 }, uLift: { value: 0.9 } },
      vertexShader: HALO_VERT,
      fragmentShader: HALO_FRAG,
    }),
    true,
  );
}

export function poolMaterial(): THREE.ShaderMaterial {
  return additive(
    new THREE.ShaderMaterial({ uniforms: { uStrength: { value: 1 } }, vertexShader: POOL_VERT, fragmentShader: POOL_FRAG }),
    true,
  );
}

const QUAD_VERT = `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Dual-filter Kawase step: four bilinear taps at a growing offset. */
const KAWASE_FRAG = `
precision highp float;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uOffset;
varying vec2 vUv;
void main() {
  vec2 o = uTexel * uOffset;
  vec3 c = texture2D(uTex, vUv + vec2(o.x, o.y)).rgb;
  c += texture2D(uTex, vUv + vec2(-o.x, o.y)).rgb;
  c += texture2D(uTex, vUv + vec2(o.x, -o.y)).rgb;
  c += texture2D(uTex, vUv + vec2(-o.x, -o.y)).rgb;
  gl_FragColor = vec4(c * 0.25, 1.0);
}
`;

const MIX_FRAG = `
precision highp float;
uniform sampler2D uTex;
uniform float uStrength;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(uTex, vUv).rgb;
  gl_FragColor = vec4(c * uStrength, 1.0);
}
`;

/**
 * Bloom for fire marks only. Province lines and bright cloud in the imagery do not glow.
 * Terrain is drawn black into the same small target first, so mountains still occlude.
 */
export class FireBloom {
  private readonly a: THREE.WebGLRenderTarget;
  private readonly b: THREE.WebGLRenderTarget;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh;
  private readonly blur: THREE.ShaderMaterial;
  private readonly mix: THREE.ShaderMaterial;
  private readonly occluder = new THREE.MeshBasicMaterial({ color: 0x000000 });
  private readonly clear = new THREE.Color();
  private width = 1;
  private height = 1;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private scale: number,
    private passes: number,
  ) {
    const options = { depthBuffer: true, stencilBuffer: false, type: THREE.UnsignedByteType } as const;
    this.a = new THREE.WebGLRenderTarget(1, 1, options);
    this.b = new THREE.WebGLRenderTarget(1, 1, { ...options, depthBuffer: false });
    for (const target of [this.a, this.b]) {
      target.texture.minFilter = THREE.LinearFilter;
      target.texture.magFilter = THREE.LinearFilter;
      target.texture.generateMipmaps = false;
    }
    this.blur = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: null }, uTexel: { value: new THREE.Vector2() }, uOffset: { value: 0.5 } },
      vertexShader: QUAD_VERT,
      fragmentShader: KAWASE_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.mix = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: null }, uStrength: { value: 1 } },
      vertexShader: QUAD_VERT,
      fragmentShader: MIX_FRAG,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendEquation: THREE.AddEquation,
    });
    for (const material of [this.blur, this.mix, this.occluder]) material.toneMapped = false;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(geometry, this.blur);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  configure(scale: number, passes: number): void {
    this.scale = scale;
    this.passes = passes;
    this.setSize(this.width, this.height);
  }

  /** Drawing-buffer size of the main canvas. */
  setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    const w = Math.max(1, Math.round(width * this.scale));
    const h = Math.max(1, Math.round(height * this.scale));
    this.a.setSize(w, h);
    this.b.setSize(w, h);
    this.blur.uniforms.uTexel.value.set(1 / w, 1 / h);
  }

  render(scene: THREE.Scene, camera: THREE.Camera, strength: number): void {
    const renderer = this.renderer;
    const autoClear = renderer.autoClear;
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clear);
    const mask = camera.layers.mask;
    renderer.setRenderTarget(this.a);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.autoClear = false;
    camera.layers.set(OCCLUDER_LAYER);
    scene.overrideMaterial = this.occluder;
    renderer.render(scene, camera);
    scene.overrideMaterial = null;
    camera.layers.set(GLOW_LAYER);
    renderer.render(scene, camera);
    camera.layers.mask = mask;
    let src = this.a;
    let dst = this.b;
    this.quad.material = this.blur;
    for (let pass = 0; pass < this.passes; pass += 1) {
      this.blur.uniforms.uTex.value = src.texture;
      this.blur.uniforms.uOffset.value = pass + 0.5;
      renderer.setRenderTarget(dst);
      renderer.render(this.quadScene, this.quadCamera);
      [src, dst] = [dst, src];
    }
    renderer.setRenderTarget(null);
    this.quad.material = this.mix;
    this.mix.uniforms.uTex.value = src.texture;
    this.mix.uniforms.uStrength.value = strength;
    renderer.render(this.quadScene, this.quadCamera);
    renderer.autoClear = autoClear;
    renderer.setClearColor(this.clear, alpha);
  }

  dispose(): void {
    this.a.dispose();
    this.b.dispose();
    this.blur.dispose();
    this.mix.dispose();
    this.occluder.dispose();
    this.quad.geometry.dispose();
  }
}
