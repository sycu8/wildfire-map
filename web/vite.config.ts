import { defineConfig } from "vite";

export default defineConfig({
  build: {
    modulePreload: false,
    target: "es2022",
    chunkSizeWarningLimit: 1200,
  },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
