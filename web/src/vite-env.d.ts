/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SATELLITE_TILES?: string;
  readonly VITE_SENTINEL_YEAR?: string;
  readonly VITE_TERRAIN_TILES?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
