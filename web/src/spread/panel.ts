import { spreadFronts } from "./animate.ts";
import { compassName } from "./format.ts";
import { spreadSnapshot, type SpreadSnapshot } from "./state.ts";

type Copy = Record<string, string>;

function button(info: string, label: string, testId: string): HTMLButtonElement {
  const node = document.createElement("button");
  node.type = "button";
  node.className = "info";
  node.dataset.info = info;
  node.dataset.testid = testId;
  node.setAttribute("aria-label", label);
  node.setAttribute("aria-expanded", "false");
  node.setAttribute("aria-haspopup", "dialog");
  const mark = document.createElement("span");
  mark.setAttribute("aria-hidden", "true");
  mark.textContent = "ⓘ";
  node.append(mark);
  return node;
}

function line(label: string, value: string): HTMLParagraphElement {
  const node = document.createElement("p");
  const name = document.createElement("span");
  name.textContent = label;
  const strong = document.createElement("strong");
  strong.textContent = ` ${value}`;
  node.append(name, strong);
  return node;
}

/** Numbers for the selected province. The map draws the same fronts. */
export function renderSpreadPanel(host: HTMLElement, copy: Copy, lang: "vi" | "en"): void {
  const snapshot = spreadSnapshot();
  host.replaceChildren();
  host.className = "weather-panel";
  host.hidden = false;
  const title = document.createElement("h3");
  title.textContent = copy.spreadTitle ?? "";
  host.append(title);

  const badge = document.createElement("p");
  badge.className = "spread-badge";
  badge.dataset.testid = "spread-badge";
  badge.dataset.mode = snapshot.live ? "cache" : "simulation";
  const simulated = !snapshot.live;
  badge.textContent = simulated ? `${copy.spreadDemo} · ${copy.spreadEstimate}` : copy.spreadEstimate;
  host.append(badge);

  if (!snapshot.enabled) {
    const off = document.createElement("p");
    off.dataset.testid = "spread-off";
    off.textContent = copy.spreadOff;
    host.append(off);
    return;
  }

  const front = focusFront(snapshot);
  if (!front) {
    const empty = document.createElement("p");
    empty.dataset.testid = "spread-empty";
    empty.textContent = copy.spreadEmpty;
    host.append(empty);
    return;
  }

  const metrics = document.createElement("div");
  metrics.dataset.testid = "spread-metrics";
  const from = compassName(front.weather.windFromDeg, lang);
  const toward = compassName((front.weather.windFromDeg + 180) % 360, lang);
  metrics.append(
    line(copy.spreadTemp, `${front.weather.tempC.toFixed(0)} °C`),
    line(copy.spreadHumidity, `${Math.round(front.weather.rhPct)}%`),
    line(copy.spreadWind, `${front.weather.windKmh.toFixed(0)} km/h`),
    line(copy.spreadFrom, from),
    line(copy.spreadToward, toward),
    line(copy.spreadIndex, String(front.modelIndex)),
  );
  const distance = document.createElement("p");
  distance.dataset.testid = "spread-distance";
  distance.textContent = (copy.spreadKm ?? "")
    .replace("{km}", front.headKm.toFixed(1))
    .replace("{hours}", String(Math.round(front.shownHours)));
  metrics.append(distance);
  host.append(metrics);

  const hours = document.createElement("div");
  hours.className = "spread-hours";
  hours.setAttribute("role", "group");
  hours.setAttribute("aria-label", copy.spreadHorizon);
  for (const horizon of [6, 12, 24] as const) {
    const choice = document.createElement("button");
    choice.type = "button";
    choice.className = "chip";
    choice.dataset.spreadHours = String(horizon);
    choice.dataset.testid = `spread-h-${horizon}`;
    choice.textContent = copy.spreadHour.replace("{hours}", String(horizon));
    choice.setAttribute("aria-pressed", String(snapshot.horizonHours === horizon));
    hours.append(choice);
  }
  host.append(hours);

  const note = document.createElement("p");
  note.className = "spread-note";
  note.dataset.testid = "spread-note";
  note.textContent = simulated ? copy.spreadDemoNote : copy.spreadLiveNote;
  const sourceInfo = button(
    simulated ? "spreadSourceDemo" : "spreadSourceLive",
    copy.infoSpreadSourceLabel,
    "info-spread-source",
  );
  const indexInfo = button("spreadIndex", copy.infoIndexLabel, "info-spread-index");
  const actions = document.createElement("p");
  actions.className = "spread-actions";
  actions.append(sourceInfo, indexInfo);
  host.append(note, actions);
}

function focusFront(snapshot: SpreadSnapshot) {
  const fronts = spreadFronts({ ...snapshot, enabled: true }, 8);
  if (!fronts.length) return null;
  return fronts[0];
}
