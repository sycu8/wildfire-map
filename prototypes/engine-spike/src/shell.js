import { applyI18n, detectLang, STRINGS } from "./i18n.js";
import { elevationAlong } from "./terrain.js";
import { queryCount } from "./metrics.js";

function formatInt(value, lang) {
  return new Intl.NumberFormat(lang === "vi" ? "vi-VN" : "en-US").format(value);
}

function drawChart(canvas, values, cursor, color) {
  const dpr = window.devicePixelRatio || 1;
  const width = canvas.clientWidth || 160;
  const height = canvas.clientHeight || 72;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "rgba(255, 250, 242, 0.7)";
  ctx.fillRect(0, 0, width, height);
  if (!values.length) return;
  const max = Math.max(...values, 1);
  const pad = 8;
  ctx.beginPath();
  values.forEach((value, index) => {
    const x = pad + (index / Math.max(values.length - 1, 1)) * (width - pad * 2);
    const y = height - pad - (value / max) * (height - pad * 2);
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  const cx = pad + cursor * (width - pad * 2);
  ctx.strokeStyle = "rgba(42, 36, 28, 0.45)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx, 4);
  ctx.lineTo(cx, height - 4);
  ctx.stroke();
}

export function mountShell({ engine, data, onTime, onLayers, onDimension, onFly, onCount }) {
  const state = {
    lang: detectLang(),
    frac: 1,
    playing: false,
    dimension: "3d",
    elevation: [],
  };

  const scrub = document.getElementById("scrub");
  const play = document.getElementById("play");
  const when = document.getElementById("when");
  const counts = document.getElementById("counts");
  const note = document.getElementById("note");
  const countSelect = document.getElementById("count");
  const chartCount = document.getElementById("chart-count");
  const chartFrp = document.getElementById("chart-frp");
  const chartElev = document.getElementById("chart-elev");

  const initial = queryCount();
  countSelect.value = initial === "real" ? "real" : String(initial);

  function dict() {
    return STRINGS[state.lang];
  }

  function timeAt(frac) {
    return data.window.startMs + frac * (data.window.endMs - data.window.startMs);
  }

  function pathCursor(frac) {
    const path = data.incident.path;
    if (path.length <= 1) return 1;
    const t = timeAt(frac);
    let index = 0;
    for (; index < path.length; index += 1) {
      if (path[index][2] > t) break;
    }
    return Math.max(0, index - 1) / (path.length - 1);
  }

  function renderCharts() {
    const labels = dict();
    document.getElementById("label-count").textContent = labels.chartCount;
    document.getElementById("label-frp").textContent = labels.chartFrp;
    document.getElementById("label-elev").textContent = labels.chartElev;
    const cursor = state.frac;
    drawChart(
      chartCount,
      data.days.map((day) => day.count),
      cursor,
      "#e25b1a",
    );
    drawChart(
      chartFrp,
      data.days.map((day) => day.frp),
      cursor,
      "#c47b2b",
    );
    drawChart(chartElev, state.elevation, pathCursor(state.frac), "#6d7c4f");
    const stamp = new Date(timeAt(state.frac));
    when.textContent = stamp.toLocaleString(state.lang === "vi" ? "vi-VN" : "en-GB", {
      timeZone: "UTC",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function apply() {
    applyI18n(state.lang);
    note.textContent = state.lang === "vi" ? data.incident.noteVi : data.incident.noteEn;
    play.textContent = state.playing ? dict().pause : dict().play;
    document.querySelectorAll(".lang button").forEach((button) => {
      button.classList.toggle("is-on", button.dataset.lang === state.lang);
    });
    document.getElementById("to3d").classList.toggle("is-on", state.dimension === "3d");
    document.getElementById("to2d").classList.toggle("is-on", state.dimension === "2d");
    renderCharts();
  }

  function layers() {
    return {
      points: document.getElementById("layer-points").checked,
      path: document.getElementById("layer-path").checked,
      scar: document.getElementById("layer-scar").checked,
    };
  }

  function emitTime() {
    scrub.value = String(Math.round(state.frac * 1000));
    renderCharts();
    onTime(state.frac);
  }

  let playStart = 0;
  let playFrom = 0;
  function frame(now) {
    if (!state.playing) return;
    const elapsed = (now - playStart) / 12000;
    state.frac = Math.min(1, playFrom + elapsed);
    emitTime();
    if (state.frac >= 1) {
      state.playing = false;
      play.textContent = dict().play;
      return;
    }
    requestAnimationFrame(frame);
  }

  play.addEventListener("click", () => {
    state.playing = !state.playing;
    play.textContent = state.playing ? dict().pause : dict().play;
    if (state.playing) {
      if (state.frac >= 0.999) state.frac = 0;
      playFrom = state.frac;
      playStart = performance.now();
      requestAnimationFrame(frame);
    }
  });

  scrub.addEventListener("input", () => {
    state.playing = false;
    play.textContent = dict().play;
    state.frac = Number(scrub.value) / 1000;
    emitTime();
  });

  for (const id of ["layer-points", "layer-path", "layer-scar"]) {
    document.getElementById(id).addEventListener("change", () => onLayers(layers()));
  }

  document.getElementById("to3d").addEventListener("click", () => {
    state.dimension = "3d";
    apply();
    onDimension("3d");
  });
  document.getElementById("to2d").addEventListener("click", () => {
    state.dimension = "2d";
    apply();
    onDimension("2d");
  });
  document.getElementById("fly").addEventListener("click", () => onFly());
  countSelect.addEventListener("change", () => onCount(countSelect.value));

  document.querySelectorAll(".lang button").forEach((button) => {
    button.addEventListener("click", () => {
      state.lang = button.dataset.lang;
      localStorage.setItem("firetrace-lang", state.lang);
      apply();
    });
  });

  apply();
  emitTime();

  const shell = {
    engine,
    setCounts({ real, synthetic }) {
      const labels = dict();
      counts.textContent = `${formatInt(real, state.lang)} ${labels.real} · ${formatInt(synthetic, state.lang)} ${labels.synthetic}`;
    },
    setElevation(heights) {
      state.elevation = heights;
      renderCharts();
    },
    getCount() {
      return countSelect.value;
    },
    getLayers: layers,
    async flatten() {
      state.dimension = "2d";
      apply();
      await onDimension("2d");
    },
    async restore3d() {
      state.dimension = "3d";
      apply();
      await onDimension("3d");
    },
  };

  elevationAlong(data.incident.path)
    .then((heights) => shell.setElevation(heights))
    .catch(() => {});

  window.__SPIKE_SHELL__ = shell;
  return shell;
}
