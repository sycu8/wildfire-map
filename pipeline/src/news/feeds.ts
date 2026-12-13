/**
 * Public RSS and each site's own search. No Google, Bing, or other search API.
 * VTV robots allow /tim-kiem.htm, so those queries are fetched here.
 * Tuổi Trẻ and Thanh Niên disallow /tim-kiem.htm. Nhân Dân, Quảng Ninh, and Gia Lai
 * disallow their search paths. VnExpress search returns 406 and VietnamPlus search
 * returns 502 for this client, so those sites stay on RSS.
 * Kiểm lâm hosts (kiemlam.org.vn, kiemlam.gov.vn) did not complete TLS from this environment.
 * lamnghiep.gov.vn, forest.gov.vn, and tongcuclamnghiep.gov.vn do not resolve.
 * mae.gov.vn refuses the fetch and mard.gov.vn times out, so Bộ NN&MT is read through
 * Báo Chính phủ instead of the ministry origin.
 */
export interface NewsSource {
  source: string;
  kind: "rss" | "html" | "sitemap";
  url: string;
}

export const NEWS_FEEDS: readonly NewsSource[] = [
  { source: "VOV", kind: "sitemap", url: "https://vov.vn/news-sitemap.xml" },
  { source: "Cục Lâm nghiệp và Kiểm lâm", kind: "rss", url: "https://vnforest.gov.vn/feed/" },
  { source: "Báo Hà Tĩnh", kind: "rss", url: "https://baohatinh.vn/rss/home.rss" },
  { source: "Báo Lào Cai", kind: "rss", url: "https://baolaocai.vn/rss/home.rss" },
  { source: "VnExpress", kind: "rss", url: "https://vnexpress.net/rss/thoi-su.rss" },
  { source: "Tuổi Trẻ", kind: "rss", url: "https://tuoitre.vn/rss/thoi-su.rss" },
  { source: "Thanh Niên", kind: "rss", url: "https://thanhnien.vn/rss/thoi-su.rss" },
  { source: "VTV", kind: "rss", url: "https://vtv.vn/rss/xa-hoi.rss" },
  { source: "VTV", kind: "html", url: "https://vtv.vn/tim-kiem.htm?keywords=ch%C3%A1y%20r%E1%BB%ABng" },
  { source: "VTV", kind: "html", url: "https://vtv.vn/tim-kiem.htm?keywords=ch%C3%A1y%20th%E1%BB%B1c%20b%C3%AC" },
  { source: "VTV", kind: "html", url: "https://vtv.vn/tim-kiem.htm?keywords=ch%C3%A1y%20%C4%91%E1%BB%93i" },
  { source: "VietnamPlus", kind: "rss", url: "https://www.vietnamplus.vn/rss/thoi-su.rss" },
  { source: "VietnamPlus", kind: "rss", url: "https://www.vietnamplus.vn/rss/xa-hoi.rss" },
  { source: "Nhân Dân", kind: "rss", url: "https://nhandan.vn/rss/xa-hoi.rss" },
  { source: "Nhân Dân", kind: "rss", url: "https://nhandan.vn/rss/moi-truong.rss" },
  { source: "Chính phủ", kind: "rss", url: "https://baochinhphu.vn/home.rss" },
  { source: "Dân trí", kind: "rss", url: "https://dantri.com.vn/rss/xa-hoi.rss" },
  { source: "Dân trí", kind: "html", url: "https://dantri.com.vn/tim-kiem/cháy-rừng.htm" },
  { source: "Dân trí", kind: "html", url: "https://dantri.com.vn/tim-kiem/cháy-thực-bì.htm" },
  { source: "Dân trí", kind: "html", url: "https://dantri.com.vn/tim-kiem/cháy-đồi.htm" },
  { source: "Báo Quảng Ninh", kind: "rss", url: "https://baoquangninh.vn/rss/home.rss" },
  { source: "Báo Gia Lai", kind: "rss", url: "https://baogialai.com.vn/rss/home.rss" },
];

export const NEWS_FETCH_HEADERS = {
  accept: "application/rss+xml, application/xml, text/xml, text/html;q=0.9",
  "user-agent": "FireTrace/1.0 (forest-fire verification; +https://chayrung.vn)",
};

/** Minimum gap between requests to one host. robots.txt Crawl-delay can raise it. */
export const NEWS_HOST_GAP_MS = 1500;

const hostNext=new Map<string,number>();
export async function waitTurn(host: string, delayMs: number): Promise<void> {
  if (delayMs <= 0) return;
  const now = Date.now();
  const at = hostNext.get(host) ?? 0;
  const start = Math.max(now, at);
  hostNext.set(host, start + delayMs);
  if (start > now) await new Promise((resolve) => setTimeout(resolve, start - now));
}
