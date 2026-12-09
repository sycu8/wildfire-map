import { spreadFronts } from "./animate.ts";
import {
  airKey,
  conditionsSentence,
  directionKey,
  feelKey,
  gfsRunLabel,
  leadSentence,
  windKey,
  windMs,
} from "./format.ts";
import { headRateKmh } from "./model.ts";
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

/** One plain estimate, then the raw numbers behind a closed disclosure. */
export function renderSpreadPanel(host: HTMLElement, copy: Copy): void {
  const snapshot = spreadSnapshot();
  host.replaceChildren();
  host.className = "weather-panel";
  host.hidden = false;
  const title = document.createElement("h3");
  title.textContent = copy.spreadTitle ?? "";
  host.append(title);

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
    empty.textContent = snapshot.fires.length && !snapshot.demo ? copy.spreadNoWeather : copy.spreadEmpty;
    host.append(empty);
    return;
  }

  const weather = front.weather;
  const direction = copy[directionKey(front.headingDeg)] ?? "";
  const km = headRateKmh(weather) * snapshot.horizonHours;
  const lead = document.createElement("p");
  lead.className = "spread-lead";
  lead.dataset.testid = "spread-lead";
  lead.textContent = leadSentence(copy, direction, km, snapshot.horizonHours);
  const plain = document.createElement("p");
  plain.className = "spread-plain";
  plain.dataset.testid = "spread-plain";
  plain.textContent = conditionsSentence(
    copy,
    copy[feelKey(weather.tempC)] ?? "",
    weather.tempC,
    copy[windKey(weather.windKmh)] ?? "",
    copy[airKey(weather.rhPct)] ?? "",
  );
  const toward = document.createElement("p");
  toward.className = "spread-toward";
  toward.dataset.testid = "spread-toward";
  toward.textContent = `${copy.spreadToward} ${direction}`;
  host.append(lead, toward, plain);

  const horizon = document.createElement("p");
  horizon.className = "spread-horizon";
  horizon.id = "spread-horizon-label";
  horizon.dataset.testid = "spread-horizon";
  horizon.textContent = copy.spreadHorizon ?? "";
  const hours = document.createElement("div");
  hours.className = "spread-hours";
  hours.setAttribute("role", "group");
  hours.setAttribute("aria-labelledby", horizon.id);
  for (const choiceHours of [6, 12, 24] as const) {
    const choice = document.createElement("button");
    choice.type = "button";
    choice.className = "chip";
    choice.dataset.spreadHours = String(choiceHours);
    choice.dataset.testid = `spread-h-${choiceHours}`;
    choice.textContent = copy.spreadHour.replace("{hours}", String(choiceHours));
    choice.setAttribute("aria-pressed", String(snapshot.horizonHours === choiceHours));
    hours.append(choice);
  }
  host.append(horizon, hours);

  const simulated = front.simulated;
  const note = document.createElement("p");
  note.className = "spread-note";
  note.dataset.testid = "spread-note";
  note.textContent = simulated ? copy.spreadDemoNote : copy.spreadLiveNote;
  const sourceInfo = button(
    simulated ? "spreadSourceDemo" : "spreadSourceLive",
    copy.infoSpreadSourceLabel,
    "info-spread-source",
  );
  const actions = document.createElement("p");
  actions.className = "spread-actions";
  actions.append(sourceInfo);
  host.append(note, actions);

  const details = document.createElement("details");
  details.className = "spread-technical";
  details.dataset.testid = "spread-technical";
  const summary = document.createElement("summary");
  summary.textContent = copy.spreadTechnical ?? "";
  const metrics = document.createElement("div");
  metrics.dataset.testid = "spread-metrics";
  const index = line(copy.spreadIndex, String(front.modelIndex));
  index.append(button("spreadIndex", copy.infoIndexLabel, "info-spread-index"));
  metrics.append(
    line(copy.spreadTemp, `${Math.round(weather.tempC)} °C`),
    line(copy.spreadHumidity, `${Math.round(weather.rhPct)}%`),
    line(copy.spreadWind, windMs(weather.windKmh)),
    line(copy.spreadFrom, copy[directionKey(weather.windFromDeg)] ?? ""),
    index,
    line(copy.spreadRun, simulated ? (copy.spreadRunNone ?? "") : gfsRunLabel(snapshot.run, copy.spreadRunNone ?? "")),
  );
  details.append(summary, metrics);
  host.append(details);
}

function focusFront(snapshot: SpreadSnapshot) {
  const fronts = spreadFronts({ ...snapshot, enabled: true }, 8);
  if (!fronts.length) return null;
  return fronts[0];
}
