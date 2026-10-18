import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vitest/config";

const geojsonText: Plugin = {
  name: "geojson-text",
  enforce: "pre",
  load(id) {
    const path = id.split("?")[0];
    if (!path.endsWith(".geojson")) return null;
    return `export default ${JSON.stringify(readFileSync(path, "utf8"))};`;
  },
};

export default defineConfig({
  plugins: [geojsonText],
  test: {
    include: ["test/**/*.test.ts"],
    setupFiles: ["test/setup.ts"],
    pool: "forks",
    execArgv: ["--experimental-sqlite"],
  },
});
