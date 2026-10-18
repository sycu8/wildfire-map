function round(value) {
  return Math.round(value * 10) / 10;
}

export function webglRenderer(canvas) {
  const gl =
    canvas?.getContext?.("webgl2") ||
    canvas?.getContext?.("webgl") ||
    document.createElement("canvas").getContext("webgl2");
  if (!gl) return "no-webgl";
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  if (!ext) return gl.getParameter(gl.RENDERER) || "webgl";
  return gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
}

export function installMetrics(engine) {
  window.__SPIKE_ERRORS__ = [];
  window.addEventListener("error", (event) => {
    window.__SPIKE_ERRORS__.push(String(event.message));
  });
  window.addEventListener("unhandledrejection", (event) => {
    window.__SPIKE_ERRORS__.push(String(event.reason));
  });
  window.__SPIKE__ = {
    engine,
    ready: false,
    firstRenderMs: null,
    ionRequests() {
      return performance
        .getEntriesByType("resource")
        .map((entry) => entry.name)
        .filter((name) =>
          /cesium\.com|arcgisonline|arcgis\.com|ion\.cesium/i.test(name),
        );
    },
    heap() {
      const memory = performance.memory;
      if (!memory) return null;
      return {
        used: memory.usedJSHeapSize,
        total: memory.totalJSHeapSize,
      };
    },
    async sampleFps(ms = 3000) {
      const times = [];
      let last = performance.now();
      const started = last;
      return new Promise((resolve) => {
        function frame(now) {
          times.push(now - last);
          last = now;
          if (typeof window.__SPIKE__.tick === "function") window.__SPIKE__.tick();
          if (now - started < ms) requestAnimationFrame(frame);
          else {
            const sorted = times.slice().sort((a, b) => a - b);
            const avg = times.reduce((sum, value) => sum + value, 0) / times.length;
            resolve({
              fps: round(1000 / avg),
              frames: times.length,
              avgFrameMs: round(avg),
              p50Ms: round(sorted[Math.floor(sorted.length * 0.5)] || 0),
              p95Ms: round(sorted[Math.floor(sorted.length * 0.95)] || 0),
            });
          }
        }
        requestAnimationFrame(frame);
      });
    },
  };
}

export function markReady(info = {}) {
  const spike = window.__SPIKE__;
  spike.ready = true;
  spike.firstRenderMs = Math.round(performance.now());
  Object.assign(spike, info);
}

export function queryCount() {
  const params = new URLSearchParams(location.search);
  const raw = params.get("count");
  if (raw === "50000") return 50000;
  if (raw === "real") return "real";
  return 5000;
}

export function queryFlag(name) {
  return new URLSearchParams(location.search).get(name) === "1";
}
