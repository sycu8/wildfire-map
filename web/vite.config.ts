import { createReadStream, existsSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const webRoot = path.dirname(fileURLToPath(import.meta.url));

function demoTerrain(): Plugin {
  const terrain = path.join(webRoot, ".terrain");
  return {
    name: "demo-terrain",
    configureServer(server) {
      server.middlewares.use("/terrain", (req, res, next) => {
        const rel = decodeURIComponent((req.url ?? "/").split("?")[0]).replace(/^\/+/, "");
        const file = path.resolve(terrain, rel);
        if (!file.startsWith(`${terrain}${path.sep}`) || !existsSync(file)) {
          next();
          return;
        }
        res.setHeader("Content-Type", "image/png");
        res.setHeader("Cache-Control", "no-store");
        createReadStream(file).pipe(res);
      });
    },
    closeBundle() {
      rmSync(path.join(webRoot, "dist", "terrain"), { recursive: true, force: true });
      rmSync(path.join(webRoot, "public", "terrain"), { recursive: true, force: true });
    },
  };
}

export default defineConfig({
  plugins: [demoTerrain()],
  build: {
    // Preload dynamic-import dependencies together instead of discovering each
    // graphics chunk only after its parent has downloaded.
    modulePreload: true,
    target: "es2022",
    chunkSizeWarningLimit: 1200,
  },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
