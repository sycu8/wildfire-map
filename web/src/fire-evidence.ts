import type { FireDetail, FirePoint } from "./parse.ts";
import { distanceKm, hotspotDistance, type UserLocation } from "./nearby.ts";
import { pointStatus } from "./incidents/status.ts";
import {decisionLabel,type IncidentSummary} from "../../shared/incidents.ts";

/** Use the mapped observation, including its original precision, just like the picker. */
export function renderHotspotDistance(node:HTMLElement, position:UserLocation|null,
  point:Pick<FirePoint,"lat"|"lon">|null, lang:"vi"|"en") {
  const km=position && point ? distanceKm(position,point) : NaN;
  node.hidden=!Number.isFinite(km);
  if(node.hidden){
    node.textContent="";
    return;
  }
  const vi=lang==="vi";
  node.title=vi?"Khoảng cách đường chim bay từ vị trí của bạn":"Straight-line distance from your location";
  node.textContent=(vi?"Cách bạn ":"From you ")+hotspotDistance(km,lang);
}

// Never infer permissions from storage, URL parameters or the presence of a login cookie.
// Coalesce simultaneous requests from the map popup and the side panel.
type Scope={province_code:string;role:string};
let checking:Promise<Scope[]>|undefined;
function currentScopes(){
  return checking??=fetch("/api/ops/me",{cache:"no-store",redirect:"manual",credentials:"same-origin"})
    .then(async r=>{
      if(!r.ok||r.redirected)return [];
      const me=await r.json() as {memberships?:Scope[]};
      return Array.isArray(me.memberships)?me.memberships:[];
    }).catch(()=>[]).finally(()=>{checking=undefined;});
}
function observationAction(id:string,province:string|undefined,vi:boolean){
  const a=document.createElement("a");
  a.className="observation-action";
  a.href="/ghi-nhan?"+new URLSearchParams({observation:id});
  a.textContent=vi?"Xác minh":"Verify";
  a.title=vi?"Gửi thông tin về điểm nhiệt để kiểm duyệt":"Send information for review";
  if(province)void currentScopes().then(scopes=>{
    if(!a.isConnected||!scopes.some(s=>s.province_code===province&&(s.role==="officer"||s.role==="reviewer")))return;
    a.href="/kiem-lam?"+new URLSearchParams({observation:id,province});
    a.textContent=vi?"Kiểm lâm · Xem xét điểm này":"Ranger review";
    a.removeAttribute("title");
  });
  return a;
}
const caseLinks=new Map<string,{expires:number;value:Promise<IncidentSummary|null>}>();
function caseForObservation(id:string) {
  const cached=caseLinks.get(id);if(cached&&cached.expires>Date.now())return cached.value;
  const value=fetch("/api/incidents/observation/"+encodeURIComponent(id),{cache:"no-store"})
    .then(async response=>response.ok?(await response.json() as {incident:IncidentSummary|null}).incident??null:null).catch(()=>null);
  if(caseLinks.size>=100)caseLinks.delete(caseLinks.keys().next().value!);
  caseLinks.set(id,{expires:Date.now()+30000,value});return value;
}

export type EvidencePoint = Pick<FirePoint, "lat" | "lon"> & Partial<FirePoint>;
export type EvidenceState = "loading" | "ready" | "missing" | "demo";

/** Describe available evidence, never infer ground truth or a probability from a news match. */
export function fireEvidence(point: EvidencePoint, detail: FireDetail | null, lang: "vi" | "en", state: EvidenceState = "ready") {
  const vi = lang === "vi";
  const say = (a: string, b: string) => vi ? a : b;
  const time = detail?.timeUtc || point.time || "";
  const validTime = Number.isFinite(Date.parse(time));
  const frp = detail?.frp ?? point.frp;
  const sensor = detail?.sensor || point.satellite || say("Vệ tinh chưa rõ", "Unknown satellite");
  const confidence = detail?.confidence || point.confidence || "";
  const forest = vi ? detail?.forestVi : detail?.forestEn;
  const news = detail?.news ?? [];
  const coords = `${point.lat.toFixed(5)}, ${point.lon.toFixed(5)}`;
  const when = validTime ? new Intl.DateTimeFormat(vi ? "vi-VN" : "en-GB", {dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Ho_Chi_Minh"}).format(new Date(time)) + " (UTC+7)" : say("Chưa có thời gian quan sát", "Observation time unavailable");
  const explanation = [
    pointStatus(point, lang).label,
    state === "demo" ? say("Dữ liệu minh họa, không phải bằng chứng cháy thực tế.", "Demo data, not evidence of an actual fire.") : say(`Vệ tinh ghi nhận bất thường nhiệt tại tọa độ này. Cảm biến: ${sensor}.`, `A satellite recorded a thermal anomaly at this location. Sensor: ${sensor}.`),
    frp != null && Number.isFinite(frp) ? say(`Công suất bức xạ nhiệt (FRP): ${frp} MW; không phải diện tích cháy.`, `Fire radiative power (FRP): ${frp} MW; this is not burned area.`) : say("Chưa có số đo FRP.", "FRP is unavailable."),
    confidence ? say(`Độ tin cậy phát hiện của cảm biến: ${confidence === "n" ? "nominal (danh định)" : confidence === "h" ? "high (cao)" : confidence === "l" ? "low (thấp)" : confidence}.`, `Sensor detection confidence: ${confidence === "n" ? "nominal" : confidence === "h" ? "high" : confidence === "l" ? "low" : confidence}.`) : say("Chưa có độ tin cậy của cảm biến.", "Sensor confidence is unavailable."),
    forest ? say(`Lớp phủ tại điểm theo dữ liệu hệ thống: ${forest}. Lớp phủ không xác định thứ đang cháy.`, `Land cover at this point in the system: ${forest}. Land cover does not identify what is burning.`) : say("Chưa có thông tin lớp phủ cho điểm này.", "Land-cover information is unavailable for this point."),
  ];
  const assessment = state === "demo" ? say("Minh họa — không đánh giá cháy thật.", "Demo — no real-fire assessment.")
    : state === "loading" ? say("Đang tải bằng chứng; chưa kết luận.", "Loading evidence; no conclusion yet.")
    : !detail ? say("Chưa tải được hồ sơ chi tiết. Chưa đủ bằng chứng kết luận cháy rừng.", "Detailed evidence is unavailable. Insufficient evidence to conclude a forest fire.")
    : news.length ? say(`Có ${news.length} bài báo được hệ thống liên kết. Đây là đối chứng cần đọc lại, chưa xác nhận riêng pixel này hoặc thời điểm này.`, `${news.length} report(s) linked by the system. Review these sources; they do not independently confirm this exact pixel or observation time.`)
    : say("Có tín hiệu nhiệt, chưa có tin hiện trường liên kết. Chưa đủ bằng chứng xác nhận cháy rừng.", "A thermal signal is available, but no field report is linked. A forest fire is not confirmed.");
  const cautions = [
    say("Độ tin cậy của cảm biến không phải xác suất cháy rừng. Điểm có thể liên quan đốt thực bì, cháy âm ỉ hoặc nguồn nhiệt khác.", "Sensor confidence is not the probability of a forest fire. Vegetation burning, smouldering or other heat sources remain possible."),
    say("Tọa độ là tâm pixel, không phải ranh giới đám cháy. MODIS khoảng 1 km, VIIRS khoảng 375 m ở gần thiên đỉnh; kích thước thay đổi theo góc quét.", "Coordinates represent a pixel centre, not a fire perimeter. MODIS is about 1 km and VIIRS about 375 m near nadir; footprint size varies with viewing angle."),
    say("Ảnh vệ tinh có thể bị mây che hoặc thiếu dữ liệu. Ảnh trước/sau và lớp điểm nhiệt chưa được chuyên gia xác minh; không tự chứng minh vết cháy.", "Imagery may contain clouds or missing data. Before/after images and thermal layers have not been expert-verified and do not alone prove a burn scar."),
  ];
  if (news.length) cautions.push(say("Ngày đăng báo không phải ngày xảy ra cháy. Cần đối chiếu địa điểm và thời gian trong bài; nhãn liên kết tin không bảo đảm khớp từng điểm.", "Publication date is not the fire date. Check location and event time in the report; a news match does not guarantee a match for every point."));
  const worldview = validTime && state !== "demo" ? `https://worldview.earthdata.nasa.gov/?v=${point.lon-.15},${point.lat-.15},${point.lon+.15},${point.lat+.15}&t=${new Date(time).toISOString().slice(0,10)}` : null;
  return {coords, when, explanation, assessment, cautions, worldview};
}

/** Shared by map popup and the keyboard-accessible point list. DOM text avoids HTML injection. */
export function renderFireEvidence(target: HTMLElement, point: EvidencePoint, detail: FireDetail | null, lang: "vi" | "en", state: EvidenceState) {
  const model = fireEvidence(point, detail, lang, state);
  const vi = lang === "vi";
  target.classList.add("fire-evidence");
  // Keep a user's choice while the same observation finishes loading or changes language.
  const pointKey = point.id || [point.lat, point.lon, point.time].join(":");
  const previous = target.querySelector<HTMLDetailsElement>("details.fire-cautions");
  const samePoint = previous?.dataset.point === pointKey;
  const keepFocus = samePoint && previous.querySelector("summary") === document.activeElement;
  target.replaceChildren();
  function section(title: string, lines: string[], key: string) {
    const collapsible = key === "cautions";
    const section = document.createElement(collapsible ? "details" : "section");
    const heading = document.createElement(collapsible ? "summary" : "h4");
    if (section instanceof HTMLDetailsElement) {
      section.className = "fire-cautions";
      section.dataset.point = pointKey;
      section.open = samePoint && previous.open;
    }
    section.dataset.testid = `evidence-${key}`;
    heading.textContent = title;
    section.append(heading);
    for (const line of lines) { const p = document.createElement("p"); p.textContent = line; section.append(p); }
    target.append(section);
    if (collapsible && keepFocus) heading.focus({preventScroll: true});
  }
  section(vi ? "Tọa độ & thời gian" : "Coordinates & time", [model.coords + (vi ? " (vĩ độ, kinh độ)" : " (latitude, longitude)"), model.when], "coordinates");
  if(point.id&&state!=="demo")target.append(observationAction(point.id,point.provinceCode,vi));
  section(vi ? "Giải thích" : "Explanation", model.explanation, "explanation");
  section(vi ? "Đánh giá" : "Assessment", [model.assessment], "assessment");
  section(vi ? "Điểm lưu ý" : "Limitations", model.cautions, "cautions");
  if (state === "demo") return;
  const reports = detail?.news ?? [];
  const sources = document.createElement("section"), heading = document.createElement("h4");
  sources.dataset.testid = "evidence-sources";
  heading.textContent = vi ? "Nguồn để kiểm tra" : "Sources to inspect";
  sources.append(heading);
  if (model.worldview) {
    const link = document.createElement("a");
    link.href = model.worldview;
    link.textContent = vi ? "NASA Worldview — khu vực và ngày quan sát (UTC)" : "NASA Worldview — observation area and date (UTC)";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    sources.append(link);
  }
  if (!reports.length) {
    const message = document.createElement("p");
    message.textContent = state === "loading"
      ? (vi ? "Đang tải nguồn báo chí…" : "Loading news sources…")
      : state === "missing" || !detail
        ? (vi ? "Chưa tải được nguồn báo chí." : "News sources could not be loaded.")
        : (vi ? "Chưa có bài báo liên kết với điểm này." : "No news reports are linked to this point.");
    sources.append(message);
  }
  for (const report of reports) {
    const link = document.createElement("a");
    link.href = report.url;
    link.textContent = [report.summary, report.sourceName, report.publishedAt?.slice(0, 10)].filter(Boolean).join(" · ");
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    sources.append(link);
  }
  target.append(sources);
  if(point.id){
    const related=document.createElement("p");target.append(related);
    void caseForObservation(point.id).then(item=>{
      const id=item?.id;
      if(!id||!related.isConnected)return;
      const link=document.createElement("a");link.href="/vu-viec/"+encodeURIComponent(id);
      link.textContent=decisionLabel(item,lang)+" · "+(vi?"Xem hồ sơ":"View case");related.append(link);
      target.prepend(related);
      if(item.evidence_state==="confirmed"||item.evidence_state==="not_fire"){
        target.querySelector('[data-testid="evidence-assessment"]')?.remove();
        target.querySelector('[data-testid="evidence-explanation"] p')?.remove();
      }
    }).catch(()=>{});
  }
}
