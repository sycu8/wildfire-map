export type DataHealth = {
  status: string;
  checked_at: string;
  latest_observation_utc: string | null;
  last_complete_refresh_at: string | null;
  missing_landcover?: number | null;
  history?: { status: string; coverage?: { from: string; to: string } | null; observed_span?: { from: string; to: string } | null };
  jobs: HealthItem[];
  sources: (HealthItem & { observations?: number | null; received_at?: string | null; latest_observation_utc?: string | null })[];
};
type HealthItem = { id: string; status: string; alert?: boolean; consecutive_failures?: number; last_success_at?: string | null };

export function parseHealth(value: unknown): DataHealth | null {
  if (!value || typeof value !== "object") return null;
  const item = value as DataHealth;
  if (!Array.isArray(item.jobs) || !Array.isArray(item.sources) || typeof item.checked_at !== "string") return null;
  if (![...item.jobs, ...item.sources].every((row) => row && typeof row.id === "string" && typeof row.status === "string")) return null;
  return item;
}

/** Compact disclosure keeps operational detail out of the map toolbar. */
export function renderHealth(root: HTMLElement, health: DataHealth | null | undefined, english: boolean): void {
  const signature = JSON.stringify([health, english]);
  if (root.dataset.signature === signature) return;
  root.dataset.signature = signature;
  const wasOpen = root.querySelector("details")?.open ?? false;
  root.replaceChildren();
  if (!health) {
    root.dataset.state = "missing";
    root.textContent = english ? "Data status unavailable" : "Chưa có trạng thái cập nhật dữ liệu";
    return;
  }
  const details = document.createElement("details");
  details.open = wasOpen;
  const summary = document.createElement("summary");
  summary.textContent = health.status === "ok"
    ? (english ? "Data status: up to date" : "Tình trạng dữ liệu: cập nhật bình thường")
    : (english ? "Data status: needs attention" : "Tình trạng dữ liệu: cần kiểm tra");
  root.dataset.state = health.status;
  details.append(summary);
  const body = document.createElement("div");
  body.className = "data-health-content";
  details.append(body);
  const stamp = (value?: string | null) => value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString(english ? "en-GB" : "vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) + " (UTC+7)"
    : (english ? "not available" : "chưa có");
  const line = (text: string) => { const p = document.createElement("p"); p.textContent = text; body.append(p); };
  line(`${english ? "Checked" : "Kiểm tra lúc"}: ${stamp(health.checked_at)}`);
  line(`${english ? "Latest source observation" : "Quan sát vệ tinh mới nhất"}: ${stamp(health.latest_observation_utc)}`);
  line(`${english ? "Last complete refresh" : "Lần cập nhật hoàn tất"}: ${stamp(health.last_complete_refresh_at)}`);
  const labels: Record<string, string> = english
    ? { ok: "up to date", running: "updating", delayed: "delayed", partial: "incomplete", failed: "failed", missing: "unavailable" }
    : { ok: "đã cập nhật", running: "đang cập nhật", delayed: "trễ cập nhật", partial: "chưa đầy đủ", failed: "lỗi cập nhật", missing: "thiếu dữ liệu" };
  const names: Record<string, string> = { firms: "NASA FIRMS", fwi: "FWI", spread: english ? "Fire spread" : "Lan truyền", news: english ? "Related news" : "Tin liên quan" };
  const list = document.createElement("ul");
  for (const job of health.jobs) {
    const item = document.createElement("li");
    item.textContent = `${names[job.id] ?? job.id}: ${labels[job.status] ?? job.status}`;
    item.textContent += ` · ${english ? "Last success" : "Thành công gần nhất"}: ${stamp(job.last_success_at)}`;
    if ((job.consecutive_failures ?? 0) >= 2) item.textContent += english ? " — repeated failures" : " — nhiều lượt liên tiếp không hoàn tất";
    list.append(item);
  }
  body.append(list);
  for (const source of health.sources) {
    line(`${source.id}: ${labels[source.status] ?? source.status}. ${english ? "Received" : "Nhận dữ liệu"}: ${stamp(source.received_at)}${typeof source.observations === "number" ? " · " + source.observations + (english ? " observations" : " quan sát") : ""}`);
  }
  const span = health.history?.observed_span;
  const checked = health.history?.coverage;
  if (span) line(`${english ? "Observation dates" : "Khoảng có quan sát"} (UTC): ${span.from} – ${span.to}`);
  if (checked) line(`${english ? "Coverage checked" : "Đã kiểm tra nguồn"} (UTC): ${checked.from} – ${checked.to}`);
  if (health.history?.status === "partial") line(english ? "Gaps found in historical data." : "Dữ liệu lịch sử còn thiếu.");
  if (health.missing_landcover != null) line(`${english ? "Raw observations awaiting land cover (hidden)" : "Quan sát gốc chưa phân loại lớp phủ (đang ẩn)"}: ${health.missing_landcover.toLocaleString(english ? "en-US" : "vi-VN")}`);
  line(english ? "Coverage outside the checked dates is unverified. An empty map does not establish safety."
    : "Chưa xác minh độ đầy đủ ngoài khoảng đã kiểm tra. Bản đồ trống không có nghĩa là không có cháy.");
  root.append(details);
}
