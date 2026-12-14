import type { MapAdapterOptions, WildfireMapAdapter } from "./adapter.ts";
import { PHONE_MEDIA } from "../phone.ts";
import { overview } from "./overview.ts";

export type MapEngine = "three" | "maplibre" | "static" | "flat";
export type SceneDetail = "low" | "high";

/** Probe WebGL2 and release the context. WebGL1 is not enough for the terrain scene. */
export function webgl2Available(): boolean {
  let gl: WebGL2RenderingContext | null = null;
  try {
    const canvas = document.createElement("canvas");
    gl = canvas.getContext("webgl2");
    return Boolean(gl);
  } catch {
    return false;
  } finally {
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

/** Phones and very small GPUs draw a coarser mesh. Every device starts in the raised 3D view. */
export function sceneDetail(): SceneDetail {
  const mobile = window.matchMedia(PHONE_MEDIA).matches;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (mobile || (memory != null && memory <= 2)) return "low";
  return "high";
}

export async function createWildfireMap(
  options: MapAdapterOptions,
): Promise<{ adapter: WildfireMapAdapter; engine: MapEngine }> {
  if(options.streetDefault && !options.provincePage) {
    // The first usable map ships with the entry point. Only enhancements load on demand.
    return { adapter: overview(options,webgl2Available), engine: "flat" };
  }
  if (webgl2Available()) {
    try {
      if (options.streetDefault) {
        const module = await import("./maplibre-deck-adapter.ts");
        return { adapter: module.createMapAdapter(options), engine: "maplibre" };
      }
      const module = await import("./three-adapter.ts");
      return { adapter: module.createThreeAdapter(options, sceneDetail()), engine: "three" };
    } catch (error) {
      console.warn(error);
      try {
        const maplibre = await import("./maplibre-deck-adapter.ts");
        return { adapter: maplibre.createMapAdapter(options), engine: "maplibre" };
      } catch (fallbackError) {
        console.warn(fallbackError);
      }
    }
  }
  if (options.streetDefault) {
    const module = await import("./flat-adapter.ts");
    return { adapter: module.createFlatAdapter(options), engine: "flat" };
  }
  const module = await import("./static-adapter.ts");
  return { adapter: module.createStaticAdapter(), engine: "static" };
}
