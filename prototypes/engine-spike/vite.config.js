import { resolve } from "node:path";
import { defineConfig } from "vite";
import cesium from "vite-plugin-cesium";

export default defineConfig({
  plugins: [cesium()],
  build: {
    manifest: true,
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      input: {
        main: resolve("index.html"),
        cesium: resolve("cesium.html"),
        maplibre: resolve("maplibre.html"),
      },
    },
  },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
