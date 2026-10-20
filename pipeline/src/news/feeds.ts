/**
 * Public RSS and each site's own search. No Google, Bing, or other search API.
 * Tuổi Trẻ and Thanh Niên disallow /tim-kiem.htm in robots.txt, so those two stay on RSS.
 * Kiểm lâm hosts (kiemlam.org.vn, kiemlam.gov.vn) did not complete TLS from this environment.
 * lamnghiep.gov.vn, forest.gov.vn, and tongcuclamnghiep.gov.vn do not resolve.
 * mae.gov.vn refuses the fetch and mard.gov.vn times out, so Bộ NN&MT is read through
 * Báo Chính phủ instead of the ministry origin.
 */
export interface NewsSource {
  source: string;
  kind: "rss" | "html";
  url: string;
}

export const NEWS_FEEDS: readonly NewsSource[] = [
  { source: "VnExpress", kind: "rss", url: "https://vnexpress.net/rss/thoi-su.rss" },
  { source: "Tuổi Trẻ", kind: "rss", url: "https://tuoitre.vn/rss/thoi-su.rss" },
  { source: "Thanh Niên", kind: "rss", url: "https://thanhnien.vn/rss/thoi-su.rss" },
  { source: "VTV", kind: "rss", url: "https://vtv.vn/rss/xa-hoi.rss" },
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
  { source: "Báo Gia Lai", kind: "rss", url: "https://www.baogialai.com.vn/rss/tin-moi.rss" },
];

export const NEWS_FETCH_HEADERS = {
  accept: "application/rss+xml, application/xml, text/xml, text/html;q=0.9",
  "user-agent": "FireTrace/1.0 (forest-fire verification; +https://firetrace.orangecloud.vn)",
};

/** Minimum gap between requests to one host. robots.txt Crawl-delay can raise it. */
export const NEWS_HOST_GAP_MS = 1500;
