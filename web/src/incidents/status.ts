import { incidentLabel, statusSymbol, type EvidenceState, type FireKind } from "../../../shared/incidents.ts";
export { incidentLabel, statusSymbol };
/** Legacy verified means related news only. Never promote it to a human decision. */
export function pointStatus(point: { verified?: boolean; confidence?: string; label?: string;
  incidentState?: EvidenceState; fireKind?: FireKind }, lang: "vi" | "en" = "vi") {
  const state = point.incidentState ?? "hotspot";
  return {state, symbol: statusSymbol(state), label: incidentLabel(state, point.fireKind, lang),
    news: point.verified ? (lang === "vi" ? "Có tin báo liên quan" : "Related news report") : null};
}
