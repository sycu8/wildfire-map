import { articleAdmin, fold, hasFireKeyword, type NewsArticle } from "./match.ts";
import { decodeHtml } from "./rss.ts";

export const BULLETIN_KEY = "news/vietnam-forest-v1.json";
export const sources: Record<string, { name: string; weight: number }> = {
  "vov.vn": { name: "VOV", weight: 5 },
  "vnforest.gov.vn": { name: "Cục Lâm nghiệp và Kiểm lâm", weight: 7 },
  "baohatinh.vn": { name: "Báo Hà Tĩnh", weight: 3 },
  "baolaocai.vn": { name: "Báo Lào Cai", weight: 3 },
  "baochinhphu.vn": { name: "Báo Chính phủ", weight: 6 },
  "nhandan.vn": { name: "Nhân Dân", weight: 5 },
  "vietnamplus.vn": { name: "VietnamPlus", weight: 5 },
  "vtv.vn": { name: "VTV", weight: 4 },
  "baogialai.com.vn": { name: "Báo Gia Lai", weight: 4 },
  "baoquangninh.vn": { name: "Báo Quảng Ninh", weight: 4 },
  "vnexpress.net": { name: "VnExpress", weight: 3 },
  "thanhnien.vn": { name: "Thanh Niên", weight: 3 },
  "tuoitre.vn": { name: "Tuổi Trẻ", weight: 3 },
  "dantri.com.vn": { name: "Dân trí", weight: 3 },
};
export const sections = {
  fire: "Cháy rừng",
  prevent: "Phòng cháy",
  protect: "Bảo vệ rừng",
  grow: "Trồng và phục hồi rừng",
  forest: "Lâm nghiệp",
};
export type Section = keyof typeof sections;
export interface Story extends NewsArticle {
  topic: Section;
  province: string | null;
  score: number;
  fingerprint?: number[];
  facts?: number;
}
export interface Bulletin {
  updated: string;
  stories: Story[];
  checked: Record<string, number>;
}
export interface Group {
  lead: Story;
  others: Story[];
}
const day = 86400000;

export function publisher(url: string) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password || u.port) return;
    const host = u.hostname.replace(/^www\./, "");
    if (Object.hasOwn(sources, host)) return sources[host];
  } catch {
    /* malformed feed item */
  }
}
export function cleanUrl(value: string, base?: string) {
  try {
    const url = new URL(value, base);
    if (
      !publisher(url.href) ||
      (base && publisher(url.href) !== publisher(base)) ||
      !/\.(?:html?|vnp)$/i.test(url.pathname)
    )
      return null;
    url.hash = "";
    url.search = "";
    return url.href;
  } catch {
    return null;
  }
}
function clean(value: string) {
  return decodeHtml(value.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}
export function listingLinks(html: string, page: string) {
  const links = new Map<string, string>();
  for (const m of html.matchAll(/<h[234]\b[^>]*>\s*<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = cleanUrl(decodeHtml(m[1]), page),
      title = clean(m[2]).slice(0, 320);
    if (!url || !title || !isForest(title) || foreign(title) || links.has(url)) continue;
    links.set(url, title);
    if (links.size === 30) break;
  }
  return [...links].map(([url, title]) => ({ url, title }));
}
export function storyDate(html: string) {
  const value =
    /<meta\b[^>]*(?:article:published_time|datePublished|pubdate)["'][^>]*content=["']([^"']+)["']/i.exec(
      html,
    )?.[1] ?? /"datePublished"\s*:\s*"([^"]+)"/i.exec(html)?.[1];
  const date = Date.parse(value ?? "");
  return Number.isFinite(date) ? new Date(date).toISOString() : null;
}
function foreign(text: string) {
  return /\b(algeria|algerie|indonesia|malaysia|singapore|trung quoc|han quoc|nhat ban|campuchia|thai lan|myanmar|philippines|canada|my|hoa ky|namibia|etosha|uc|australia|chau au|bo dao nha|tay ban nha|california|los angeles|hy lap|amazon|brazil|argentina|chile|hawaii|alaska|an do|tho nhi ky|italia|israel|nga|ukraine|phap|pakistan|nepal|new zealand)\b/.test(
    fold(text).replace(
      /\b(bien phap|giai phap|phap luat|phap ly|hop phap|trai phap|vi pham phap|my duc|my son|my tho|my tu|my thuan)\b/g,
      " ",
    ),
  );
}
function isForest(text: string) {
  return (
    /(?:^|[^\p{L}])(?:rừng|lâm nghiệp|kiểm lâm|lâm tặc|lâm sản|vườn quốc gia|lâm phần|lâm sinh|PCCCR)(?!\p{L})/iu.test(
      text,
    ) &&
    !/(?:heo|lợn|gà|chim|rau|thịt|măng|lan|mật ong) rừng|rừng (?:cờ|hoa|người|chân)|như (?:đám )?cháy rừng/iu.test(
      text,
    )
  );
}
function topicFor(text: string): Section {
  const key = fold(text);
  if (
    /\b(phong chay|phong chong chay|nguy co|canh bao|du bao|dien tap|phong ngua|pcccr|phong lua)\b/.test(key) &&
    /chay|lua|pcccr/.test(key)
  )
    return "prevent";
  if (hasFireKeyword(text) || /\b(lua thieu|boc chay|chua chay|dap lua|hoa hoan)\b/.test(key)) return "fire";
  if (/\b(trong rung|trong cay|phuc hoi|tai sinh|khoanh nuoi|phu xanh)\b/.test(key)) return "grow";
  if (
    /\b(bao ve|bao ton|giu rung|pha rung|dat rung|rung phong ho|ngan chan|kiem lam|lan chiem|vi pham|lam tac|khai thac trai phep|mat rung)\b/.test(
      key,
    )
  )
    return "protect";
  return "forest";
}
// Keep only a bottom-k sketch of five-word phrases. No article body is stored.
export function articleEvidence(html: string) {
  const start =
    /<(?:div|article|section)\b[^>]*(?:itemprop=["']articleBody|cms-body|article-content|entry-content|fck_detail|detail-content afcbc-body)[^>]*>/i.exec(
      html,
    );
  if (!start) return {};
  const section = html
    .slice(start.index + start[0].length, start.index + 95000)
    .split(
      /<\/article>|class=["'][^"']*(?:article__tags|detail-tags|related-news|box-tinlienquan|article__footer)/i,
    )[0];
  const paragraphs = [...section.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => clean(m[1]))
    .filter((p) => p.length >= 55);
  const content = paragraphs.join(" ").slice(0, 12000);
  const words = fold(content).split(" ");
  if (words.length < 40) return {};
  const hashes = new Set<number>();
  for (let i = 4; i < words.length; i++) {
    const phrase = words.slice(i - 4, i + 1).join(" ");
    let h = 2166136261;
    for (let j = 0; j < phrase.length; j++) h = Math.imul(h ^ phrase.charCodeAt(j), 16777619);
    hashes.add(h >>> 0);
  }
  const measures = new Set(
    content.match(/\d+(?:[.,]\d+)?\s*(?:ha|héc.ta|m²|km|người|hộ|cán bộ|chiến sĩ|giờ|tỷ đồng|triệu đồng|%)/giu),
  );
  const authorities = new Set(
    content
      .toLowerCase()
      .match(/ubnd|hạt kiểm lâm|chi cục|công an|sở nông nghiệp|ban quản lý|bộ đội biên phòng|ủy ban nhân dân/gu),
  );
  const facts = Math.min(3, measures.size) + Math.min(2, authorities.size);
  return { fingerprint: [...hashes].sort((a, b) => a - b).slice(0, 128), facts };
}
function similarBody(a: number[] | undefined, b: number[] | undefined, threshold: number) {
  if (!a || !b || a.length < 30 || b.length < 30) return false;
  const cutoff = Math.min(a[a.length - 1], b[b.length - 1]);
  const left = new Set(a.filter((x) => x <= cutoff)),
    right = b.filter((x) => x <= cutoff);
  if (Math.min(left.size, right.length) < 18) return false;
  return right.filter((x) => left.has(x)).length / Math.min(left.size, right.length) >= threshold;
}
export function classify(article: NewsArticle, now: number): Story | null {
  const url = cleanUrl(article.url),
    source = url && publisher(url);
  const title = clean(article.title).slice(0, 320),
    description = clean(article.description).slice(0, 450);
  const stamp = Date.parse(article.publishedAt);
  if (!url || !source || !title || !Number.isFinite(stamp) || stamp > now + 300000 || stamp < now - 365 * day)
    return null;
  const text = title + " " + description;
  if (!isForest(text) || foreign(title)) return null;
  if (
    !isForest(title) &&
    !/(cháy rừng|rừng (?:phòng hộ|đặc dụng|ngập mặn|tự nhiên)|bảo vệ rừng|trồng rừng|phá rừng|lâm nghiệp|kiểm lâm|đất rừng)/iu.test(
      description,
    )
  )
    return null;
  const admin = articleAdmin(text);
  const vi = fold(text);
  if (
    !admin.provinceCode &&
    !/\b(viet nam|tay nguyen|dong nam bo|bac trung bo|dong bang song cuu long|bo nong nghiep va moi truong|cuc lam nghiep va kiem lam)\b/.test(
      vi,
    )
  )
    return null;
  if (!articleAdmin(title).provinceCode && foreign(description) && !/\bviet nam\b/.test(fold(title))) return null;
  const heading = topicFor(title);
  const topic = isForest(title) && heading !== "forest" ? heading : topicFor(text);
  const numbers = new Set(vi.match(/\b\d+\b/g)).size;
  const details =
    Number(!!admin.commune) +
    Number(!!admin.district) +
    Number(!!admin.provinceCode) +
    Math.min(3, numbers) +
    Number(/\b(ubnd|hat kiem lam|chi cuc|cong an|so nong nghiep|ban quan ly)\b/.test(vi)) * 2 +
    Number(description.length > 120);
  return {
    url,
    title,
    source: source.name,
    description,
    publishedAt: new Date(stamp).toISOString(),
    province: admin.provinceCode,
    topic,
    score: source.weight * 2 + details,
  };
}
const ignore = new Set(
  "va trong cua voi la nhung cho cac da tai o mot co duoc ve nhieu tren nay khi theo tu de".split(" "),
);
function terms(text: string) {
  return new Set(
    fold(text)
      .split(" ")
      .filter((x) => x && !ignore.has(x)),
  );
}
function similarity(a: Set<string>, b: Set<string>) {
  let overlap = 0;
  for (const x of a) if (b.has(x)) overlap++;
  return (2 * overlap) / Math.max(1, a.size + b.size);
}
function phase(title: string) {
  const s = fold(title);
  if (/khoi to|bat giu|xu phat|dieu tra/.test(s)) return "investigation";
  if (/tai bung|bung phat tro lai|chay tro lai/.test(s)) return "again";
  if (/dap tat|khong che|dap tan/.test(s)) return "controlled";
  if (/thiet hai|thong ke|khac phuc hau qua/.test(s)) return "damage";
  return "initial";
}
function fingerprint(s: Story) {
  const admin = articleAdmin(s.title + " " + s.description);
  return {
    s,
    title: fold(s.title),
    headline: terms(s.title),
    words: terms(s.title + " " + s.description),
    summary: terms(s.description),
    phase: phase(s.title),
    place: admin.commune || admin.district,
  };
}
type Fingerprint = ReturnType<typeof fingerprint>;
function duplicate(a: Fingerprint, b: Fingerprint) {
  if (a.s.province && b.s.province && a.s.province !== b.s.province) return false;
  if (a.place && b.place) {
    const x = fold(a.place),
      y = fold(b.place);
    if (x.split(" ")[0] === y.split(" ")[0] && x !== y && !x.startsWith(y + " ") && !y.startsWith(x + " "))
      return false;
  }
  if (a.phase !== b.phase) return false;
  const head = similarity(a.headline, b.headline);
  // For two accounts with matching locality, topic and headline, allow more rewriting.
  const corroborated = a.s.province && a.s.province === b.s.province && a.s.topic === b.s.topic && head >= 0.55;
  if (a.title === b.title || similarBody(a.s.fingerprint, b.s.fingerprint, corroborated ? 0.42 : 0.62))
    return true;
  const lead = similarity(a.summary, b.summary);
  return (
    (Math.min(a.summary.size, b.summary.size) >= 10 && lead >= 0.84) ||
    (a.s.topic === b.s.topic &&
      ((head >= 0.8 && similarity(a.words, b.words) >= 0.57) ||
        (head >= 0.55 && similarity(a.words, b.words) >= 0.72)))
  );
}
export function groupNews(stories: Story[]): Group[] {
  const groups: { key: Fingerprint; lead: Story; others: Story[] }[] = [];
  const seen = new Set<string>();
  const sorted = [...stories].sort(
    (a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.url.localeCompare(b.url),
  );
  for (const s of sorted) {
    if (seen.has(s.url)) continue;
    seen.add(s.url);
    const key = fingerprint(s);
    let group: (typeof groups)[number] | undefined;
    for (let i = groups.length - 1; i >= 0; i--) {
      const g = groups[i];
      if (Date.parse(g.key.s.publishedAt) - Date.parse(s.publishedAt) > 3 * day) break;
      if (duplicate(g.key, key)) {
        group = g;
        break;
      }
    }
    if (!group) groups.push({ key, lead: s, others: [] });
    else if (s.score > group.lead.score) {
      group.others.push(group.lead);
      group.lead = s;
    } else group.others.push(s);
  }
  return groups
    .map(({ lead, others }) => ({ lead, others }))
    .sort((a, b) => b.lead.publishedAt.localeCompare(a.lead.publishedAt));
}
