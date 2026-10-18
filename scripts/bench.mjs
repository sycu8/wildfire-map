import { spawn } from "node:child_process";
import { gzipSync } from "node:zlib";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { execSync } from "node:child_process";

const PORT = 9222;
const PREVIEW = "http://127.0.0.1:4173";
const SHOTS = "/opt/cursor/artifacts/screenshots";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.next = 1;
    this.pending = new Map();
    this.opened = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve);
      this.ws.addEventListener("error", reject);
    });
    this.ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(JSON.stringify(message.error)));
        else resolve(message.result);
      }
    });
  }

  async send(method, params = {}) {
    await this.opened;
    const id = this.next++;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
  }

  close() {
    this.ws.close();
  }
}

async function waitForPort(url, attempts = 40) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const response = await fetch(url);
      if (response.ok || response.status === 404) return;
    } catch {
      await sleep(250);
    }
  }
  throw new Error(`timed out waiting for ${url}`);
}

async function openPage(url) {
  const created = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, {
    method: "PUT",
  });
  if (!created.ok) throw new Error(await created.text());
  const page = await created.json();
  const cdp = new Cdp(page.webSocketDebuggerUrl);
  await cdp.send("Runtime.enable");
  await cdp.send("Page.enable");
  return { cdp, targetId: page.id };
}

async function evaluate(cdp, expression) {
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(JSON.stringify(result.exceptionDetails));
  }
  return result.result?.value;
}

async function waitReady(cdp) {
  const started = Date.now();
  while (Date.now() - started < 90000) {
    const ready = await evaluate(cdp, "Boolean(window.__SPIKE__ && window.__SPIKE__.ready)");
    if (ready) return;
    await sleep(400);
  }
  const errors = await evaluate(cdp, "JSON.stringify(window.__SPIKE_ERRORS__ || [])");
  throw new Error(`ready timeout ${errors}`);
}

async function screenshot(cdp, file) {
  const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
  await writeFile(file, Buffer.from(shot.data, "base64"));
}

async function closePage(targetId, cdp) {
  cdp.close();
  await fetch(`http://127.0.0.1:${PORT}/json/close/${targetId}`, { method: "GET" }).catch(() => {});
}

async function fileSize(path) {
  try {
    return (await stat(path)).size;
  } catch {
    return 0;
  }
}

async function dirSize(path) {
  let total = 0;
  let entries = [];
  try {
    entries = await readdir(path, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const child = `${path}/${entry.name}`;
    total += entry.isDirectory() ? await dirSize(child) : (await stat(child)).size;
  }
  return total;
}

function gzipSize(bytes) {
  return gzipSync(bytes).length;
}

async function bundleReport() {
  const manifestPath = (await fileSize("dist/.vite/manifest.json"))
    ? "dist/.vite/manifest.json"
    : "dist/manifest.json";
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  function collect(entry) {
    const seen = new Set();
    const files = new Set();
    function walk(key) {
      const item = manifest[key];
      if (!item || seen.has(key)) return;
      seen.add(key);
      if (item.file) files.add(item.file);
      for (const css of item.css || []) files.add(css);
      for (const child of [...(item.imports || []), ...(item.dynamicImports || [])]) walk(child);
    }
    walk(entry);
    return files;
  }
  async function summarize(entry) {
    let raw = 0;
    let gzip = 0;
    const files = [];
    for (const file of collect(entry)) {
      const bytes = await readFile(`dist/${file}`);
      raw += bytes.length;
      gzip += file.endsWith(".js") || file.endsWith(".css") ? gzipSize(bytes) : bytes.length;
      files.push({ file, bytes: bytes.length });
    }
    if (entry === "cesium.html") {
      const library = await readFile("dist/cesium/Cesium.js");
      raw += library.length;
      gzip += gzipSize(library);
      files.push({ file: "cesium/Cesium.js", bytes: library.length });
    }
    return {
      files: files.sort((a, b) => b.bytes - a.bytes).slice(0, 8),
      raw,
      jsGzip: `${Math.round(gzip / 1024)} KB`,
      gzipBytes: gzip,
    };
  }
  return {
    cesium: await summarize("cesium.html"),
    maplibre: await summarize("maplibre.html"),
    hub: await summarize("index.html"),
    cesiumStaticBytes: await dirSize("dist/cesium"),
    terrainBytes: await dirSize("dist/terrain"),
    distBytes: await dirSize("dist"),
  };
}

async function measure(path, { mobile = false, shoot = null, fps = true } = {}) {
  const { cdp, targetId } = await openPage("about:blank");
  try {
    if (mobile) {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 390,
        height: 844,
        deviceScaleFactor: 2,
        mobile: true,
      });
    } else {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
    }
    await cdp.send("Page.navigate", { url: `${PREVIEW}${path}` });
    await waitReady(cdp);
    const info = await evaluate(
      cdp,
      `({
        engine: window.__SPIKE__.engine,
        firstRenderMs: window.__SPIKE__.firstRenderMs,
        renderer: window.__SPIKE__.renderer,
        pointCount: window.__SPIKE__.pointCount,
        realCount: window.__SPIKE__.realCount,
        syntheticCount: window.__SPIKE__.syntheticCount,
        heap: window.__SPIKE__.heap(),
        ion: window.__SPIKE__.ionRequests(),
        errors: window.__SPIKE_ERRORS__
      })`,
    );
    if (shoot) await screenshot(cdp, `${SHOTS}/${shoot}-wide.png`);
    if (fps) info.fps = await evaluate(cdp, "window.__SPIKE__.sampleFps(3000)");
    if (shoot) {
      await evaluate(cdp, "window.__SPIKE__.fly()");
      await sleep(400);
      await screenshot(cdp, `${SHOTS}/${shoot}-fly.png`);
      await evaluate(cdp, "window.__SPIKE__.flatten()");
      await sleep(400);
      await screenshot(cdp, `${SHOTS}/${shoot}-2d.png`);
    }
    return info;
  } finally {
    await closePage(targetId, cdp);
  }
}

const preview = spawn(
  "npx",
  ["vite", "preview", "--host", "127.0.0.1", "--port", "4173", "--strictPort"],
  { stdio: "inherit" },
);
execSync("rm -rf /tmp/chrome-spike");
const chrome = spawn(
  "google-chrome",
  [
    "--headless=new",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-webgl",
    "--ignore-gpu-blocklist",
    "--window-size=1440,900",
    `--remote-debugging-port=${PORT}`,
    "--user-data-dir=/tmp/chrome-spike",
    "--enable-precise-memory-info",
    "about:blank",
  ],
  { stdio: "ignore" },
);

try {
  await mkdir(SHOTS, { recursive: true });
  await waitForPort(`${PREVIEW}/`);
  await waitForPort(`http://127.0.0.1:${PORT}/json/version`);
  const bundles = await bundleReport();
  console.log("bundles", JSON.stringify(bundles, null, 2));
  const cesium5k = await measure("/cesium.html?count=5000&bench=1", { shoot: "cesium" });
  console.log("cesium 5k", cesium5k);
  const cesium50k = await measure("/cesium.html?count=50000&bench=1");
  console.log("cesium 50k", cesium50k);
  const cesiumMobile = await measure("/cesium.html?count=5000&bench=1", { mobile: true, shoot: null, fps: true });
  await (async () => {
    const { cdp, targetId } = await openPage("about:blank");
    try {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 390,
        height: 844,
        deviceScaleFactor: 2,
        mobile: true,
      });
      await cdp.send("Page.navigate", { url: `${PREVIEW}/cesium.html?count=5000&bench=1` });
      await waitReady(cdp);
      await screenshot(cdp, `${SHOTS}/cesium-mobile.png`);
    } finally {
      await closePage(targetId, cdp);
    }
  })();
  const maplibre5k = await measure("/maplibre.html?count=5000&bench=1", { shoot: "maplibre" });
  console.log("maplibre 5k", maplibre5k);
  const maplibre50k = await measure("/maplibre.html?count=50000&bench=1");
  console.log("maplibre 50k", maplibre50k);
  const maplibreMobile = await measure("/maplibre.html?count=5000&bench=1", { mobile: true });
  await (async () => {
    const { cdp, targetId } = await openPage("about:blank");
    try {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: 390,
        height: 844,
        deviceScaleFactor: 2,
        mobile: true,
      });
      await cdp.send("Page.navigate", { url: `${PREVIEW}/maplibre.html?count=5000&bench=1` });
      await waitReady(cdp);
      await screenshot(cdp, `${SHOTS}/maplibre-mobile.png`);
    } finally {
      await closePage(targetId, cdp);
    }
  })();

  const chromeVersion = execSync("google-chrome --version").toString().trim();
  const bench = {
    measuredAt: new Date().toISOString(),
    method:
      "Headless Chrome (SwiftShader, no GPU) via the DevTools protocol. First render is performance.now() when the globe reports idle with points added. FPS is a 3 second requestAnimationFrame sample while the camera yaws, with all points visible. Desktop viewport 1440×900 at 1×. Mobile viewport 390×844 at 2×. Not a mid-laptop GPU.",
    chrome: chromeVersion,
    renderer: cesium5k.renderer,
    maplibreRenderer: maplibre5k.renderer,
    bundles,
    engines: {
      cesium: {
        bundle: bundles.cesium,
        firstRenderMs: `${cesium5k.firstRenderMs} ms`,
        fps5k: cesium5k.fps,
        fps50k: cesium50k.fps,
        mobileFps5k: cesiumMobile.fps,
        mobileFirstRenderMs: cesiumMobile.firstRenderMs,
        heap: cesium5k.heap,
        ionRequests: cesium5k.ion,
        errors: cesium5k.errors,
        realCount: cesium5k.realCount,
        syntheticCount: cesium5k.syntheticCount,
      },
      maplibre: {
        bundle: bundles.maplibre,
        firstRenderMs: `${maplibre5k.firstRenderMs} ms`,
        fps5k: maplibre5k.fps,
        fps50k: maplibre50k.fps,
        mobileFps5k: maplibreMobile.fps,
        mobileFirstRenderMs: maplibreMobile.firstRenderMs,
        heap: maplibre5k.heap,
        ionRequests: maplibre5k.ion,
        errors: maplibre5k.errors,
        realCount: maplibre5k.realCount,
        syntheticCount: maplibre5k.syntheticCount,
      },
    },
  };
  await writeFile("public/data/bench.json", JSON.stringify(bench, null, 2));
  await mkdir("dist/data", { recursive: true });
  await writeFile("dist/data/bench.json", JSON.stringify(bench, null, 2));
  console.log("wrote public/data/bench.json");
} finally {
  preview.kill("SIGTERM");
  chrome.kill("SIGTERM");
}
