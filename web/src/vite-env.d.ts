/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SATELLITE_TILES?: string;
  readonly VITE_SENTINEL_YEAR?: string;
  readonly VITE_TERRAIN_TILES?: string;
  /** Cloudflare Web Analytics site token. Empty means the beacon is omitted. */
  readonly VITE_CF_WEB_ANALYTICS_TOKEN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
