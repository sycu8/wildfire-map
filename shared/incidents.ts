/** Human case decisions are independent of satellite confidence and news matching. */
export const EVIDENCE_STATES = ["suspected", "confirmed", "not_fire", "insufficient"] as const;
export type EvidenceState = typeof EVIDENCE_STATES[number];
export type FireKind = "forest" | "other" | "unknown";
export type WorkStatus = "unassigned" | "in_progress" | "closed";
export interface IncidentSummary {
  id: string; title: string; province_code: string; lat: number; lon: number;
  observed_from: string; observed_to: string; evidence_state: EvidenceState;
  fire_kind: FireKind; work_status: WorkStatus; version: number;
  observation_count: number; updated_at: string;
}
export interface PublicEvidence { id: string; kind: string; title: string; url: string | null; observed_at: string | null }
export interface PublicAction { id: string; action: string; summary: string; unit: string; created_at: string }
export interface IncidentDetail extends IncidentSummary {
  evidence: PublicEvidence[];
  history: PublicAction[];
  links: { incident_id: string; relation: string }[];
  observations: { id: string; lat: number; lon: number; time: string; satellite: string; frp: number | null }[];
  observations_more: boolean;
}
export function incidentLabel(state: EvidenceState | "hotspot", kind: FireKind = "unknown", lang: "vi" | "en" = "vi") {
  const vi = lang === "vi";
  if (state === "confirmed") return kind === "forest" ? (vi ? "Cháy rừng đã xác minh" : "Verified forest fire")
    : kind === "other" ? (vi ? "Cháy khác đã xác minh" : "Verified other fire") : (vi ? "Đã xác minh có cháy — chưa rõ loại" : "Verified fire — type unknown");
  return ({
    hotspot: vi ? "Điểm nhiệt — chưa xác minh" : "Hotspot — unverified",
    suspected: vi ? "Nghi vấn — cần xem xét" : "Suspected — needs review",
    not_fire: vi ? "Đã xem xét: không phải cháy" : "Reviewed: not a fire",
    insufficient: vi ? "Chưa đủ căn cứ" : "Insufficient evidence",
  })[state];
}
export const statusSymbol = (state: EvidenceState | "hotspot") =>
  ({hotspot:"○", suspected:"?", confirmed:"✓", not_fire:"×", insufficient:"…"})[state];
