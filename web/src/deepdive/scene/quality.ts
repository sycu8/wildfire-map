/** Device tiers for the local fire scene. Pure, so the choice and the step-downs are unit-tested. */

export type Tier = "high" | "mid" | "low";

export type TierSettings = {
  tier: Tier;
  pixelRatio: number;
  /** Take every n-th DEM sample for the terrain mesh. */
  terrainStep: number;
  imageryZoom: number;
  nearTrees: number;
  farTrees: number;
  flames: number;
  smoke: number;
  birds: number;
  animals: number;
  fieldSize: number;
};

export const DRAW_CALL_CAP = 12;

const SETTINGS: Record<Tier, Omit<TierSettings, "tier" | "pixelRatio">> = {
  high: { terrainStep: 1, imageryZoom: 13, nearTrees: 9000, farTrees: 16000, flames: 900, smoke: 160, birds: 8, animals: 6, fieldSize: 256 },
  mid: { terrainStep: 1, imageryZoom: 12, nearTrees: 5000, farTrees: 9000, flames: 520, smoke: 90, birds: 6, animals: 4, fieldSize: 256 },
  low: { terrainStep: 2, imageryZoom: 12, nearTrees: 2200, farTrees: 4000, flames: 240, smoke: 40, birds: 4, animals: 3, fieldSize: 128 },
};

const PIXEL_CAP: Record<Tier, number> = { high: 2, mid: 1.5, low: 1 };

/** Instances the scene may draw at most, across flames, smoke, and fauna (trees are geometry, not particles). */
export const PARTICLE_CAP = SETTINGS.high.flames + SETTINGS.high.smoke + SETTINGS.high.birds + SETTINGS.high.animals;

export type DeviceHints = {
  renderer: string;
  software: boolean;
  memoryGb: number | null;
  cores: number | null;
  coarsePointer: boolean;
  viewportWidth: number;
  devicePixelRatio: number;
  saveData: boolean;
};

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render|mesa offscreen/i;
/** Entry and older mid-range mobile GPUs. Apple GPUs report "Apple GPU" and are left to the other hints. */
const WEAK_GPU = /mali-(g5[0-9]|g3[0-9]|t\d+|4\d\d)|adreno \(tm\) [2-5]\d\d|adreno [2-5]\d\d|powervr|sgx|videocore|intel\(r\) (hd|uhd) graphics [2-6]\d{2}\b/i;
const STRONG_GPU = /nvidia|geforce|radeon (rx|pro)|apple m\d|adreno \(tm\) (7[3-9]\d|8\d\d)|adreno (7[3-9]\d|8\d\d)|mali-g7[1-9]\d?|immortalis/i;

export function pickTier(hints: DeviceHints): Tier {
  if (hints.software || SOFTWARE.test(hints.renderer)) return "low";
  if (hints.saveData) return "low";
  if (WEAK_GPU.test(hints.renderer)) return "low";
  if (hints.memoryGb != null && hints.memoryGb <= 2) return "low";
  if (hints.cores != null && hints.cores <= 2) return "low";
  const strong = STRONG_GPU.test(hints.renderer);
  // Phones never take the high tier: they throttle under sustained load even when they start fast.
  if (hints.coarsePointer && hints.viewportWidth < 900) return !strong && hints.memoryGb != null && hints.memoryGb <= 4 ? "low" : "mid";
  if (strong) return "high";
  if (hints.memoryGb != null && hints.memoryGb <= 4) return "mid";
  return hints.coarsePointer ? "mid" : "high";
}

export function settingsFor(tier: Tier, devicePixelRatio: number): TierSettings {
  return { tier, pixelRatio: Math.max(1, Math.min(devicePixelRatio || 1, PIXEL_CAP[tier])), ...SETTINGS[tier] };
}

export function lowerTier(tier: Tier): Tier | null {
  return tier === "high" ? "mid" : tier === "mid" ? "low" : null;
}

/** The order a slow scene gives things up: pixels first, then instances, never the terrain. */
export type Degrade = { kind: "pixel-ratio"; value: number } | { kind: "tier"; tier: Tier } | { kind: "pixel-floor"; value: number };

/**
 * Smoothed frame time with a warm-up: shader compiles and texture uploads make the first second
 * slow on every device, so it is ignored. After a step-down the average restarts.
 */
export class FrameMonitor {
  private ema = 0;
  private seen = 0;
  private settle = 0;
  readonly budgetMs: number;
  readonly warmup: number;

  constructor(budgetMs = 40, warmup = 45) {
    this.budgetMs = budgetMs;
    this.warmup = warmup;
  }

  get average(): number {
    return this.ema;
  }

  /** Feed one frame's duration. Returns true when the scene should give something up. */
  push(deltaMs: number): boolean {
    if (!(deltaMs > 0) || deltaMs > 1000) return false;
    this.seen += 1;
    if (this.seen <= this.warmup) {
      this.ema = deltaMs;
      return false;
    }
    this.ema = this.ema * 0.92 + deltaMs * 0.08;
    this.settle += 1;
    if (this.settle < 30 || this.ema <= this.budgetMs) return false;
    this.settle = 0;
    this.ema = this.budgetMs * 0.8;
    return true;
  }
}

export function nextDegrade(current: TierSettings): Degrade | null {
  if (current.pixelRatio > 1.01) return { kind: "pixel-ratio", value: Math.max(1, Math.round((current.pixelRatio - 0.5) * 10) / 10) };
  const lower = lowerTier(current.tier);
  if (lower) return { kind: "tier", tier: lower };
  if (current.pixelRatio > 0.76) return { kind: "pixel-floor", value: 0.75 };
  return null;
}

export function readDeviceHints(gl: WebGLRenderingContext | WebGL2RenderingContext | null): DeviceHints {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  let renderer = "";
  if (gl) {
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    renderer = String((ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) ?? "");
  }
  return {
    renderer,
    software: SOFTWARE.test(renderer),
    memoryGb: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    cores: typeof nav.hardwareConcurrency === "number" ? nav.hardwareConcurrency : null,
    coarsePointer: window.matchMedia?.("(pointer: coarse)").matches ?? false,
    viewportWidth: window.innerWidth,
    devicePixelRatio: window.devicePixelRatio || 1,
    saveData: nav.connection?.saveData === true,
  };
}
