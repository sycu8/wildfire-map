/**
 * Public RSS only. No search API and no paid feed.
 * VTV's thoi-su path is 404; xa-hoi is the working feed.
 * Kiểm lâm (kiemlam.org.vn, kiemlam.gov.vn) did not complete a TLS handshake
 * from this environment, so those hosts are not in the cron.
 * Chính phủ is https://baochinhphu.vn/home.rss. VietnamPlus is TTXVN.
 */
export const NEWS_FEEDS: readonly { source: string; url: string }[] = [
  { source: "VnExpress", url: "https://vnexpress.net/rss/thoi-su.rss" },
  { source: "Tuổi Trẻ", url: "https://tuoitre.vn/rss/thoi-su.rss" },
  { source: "Thanh Niên", url: "https://thanhnien.vn/rss/thoi-su.rss" },
  { source: "VTV", url: "https://vtv.vn/rss/xa-hoi.rss" },
  { source: "VietnamPlus", url: "https://www.vietnamplus.vn/rss/thoi-su.rss" },
  { source: "VietnamPlus", url: "https://www.vietnamplus.vn/rss/xa-hoi.rss" },
  { source: "Nhân Dân", url: "https://nhandan.vn/rss/xa-hoi.rss" },
  { source: "Nhân Dân", url: "https://nhandan.vn/rss/moi-truong.rss" },
  { source: "Chính phủ", url: "https://baochinhphu.vn/home.rss" },
];

export const NEWS_FETCH_HEADERS = {
  accept: "application/rss+xml, application/xml, text/xml",
  "user-agent": "FireTrace/1.0 (forest-fire verification)",
};
