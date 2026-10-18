/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SATELLITE_TILES?: string;
  readonly VITE_SENTINEL_YEAR?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
