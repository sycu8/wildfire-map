import { FIRMS_ATTRIBUTION } from "../config.ts";
import { articleCoverUrl, type Article } from "./articles.ts";
import {
  CANONICAL_ORIGIN,
  DISCLAIMER,
  FIRMS_DATASET_URL,
  FIRMS_LICENSE_URL,
  PERSON_ID,
  PLAIN_A_EN,
  PLAIN_A_VI,
  PLAIN_Q_EN,
  PLAIN_Q_VI,
  SITE_NAME,
  canonicalUrl,
} from "./copy.ts";
import { provinceBox, provinceCrumbs, type ProvincePage } from "./provinces.ts";

export interface SchemaNode {
  "@type": string;
  [key: string]: unknown;
}

export interface Crumb {
  name: string;
  path: string;
}

export interface FaqEntry {
  name: string;
  text: string;
}

/** About page. "trên FireTrace" is the site, not a place name. */
export function aboutFaqs(): readonly FaqEntry[] {
  return [
    {
      name: "Điểm nhiệt trên FireTrace có phải đám cháy đã xác nhận không? / Is a hotspot on FireTrace a confirmed fire?",
      text: `${DISCLAIMER}. Mỗi điểm trên FireTrace là chỗ vệ tinh thấy nhiệt. Each dot on FireTrace is a place a satellite saw heat, not a fire someone has confirmed on the ground.`,
    },
    {
      name: "FireTrace lấy dữ liệu nhiệt từ đâu? / Where does FireTrace get its hotspot data?",
      text: `FireTrace lấy điểm nhiệt từ NASA FIRMS (MODIS và VIIRS). FireTrace gets its hotspots from NASA FIRMS (MODIS and VIIRS). ${FIRMS_ATTRIBUTION}`,
    },
    {
      name: "Tên tỉnh trên FireTrace theo văn bản nào? / Which text sets the province names on FireTrace?",
      text: "Tên tỉnh trên FireTrace theo Nghị quyết 202/2025/QH15 và Quyết định 19/2025/QĐ-TTg. Province names on FireTrace follow Resolution 202/2025/QH15 and Decision 19/2025/QĐ-TTg. Ranh giới là OpenStreetMap, giấy phép ODbL 1.0. Boundaries are OpenStreetMap under the Open Database License 1.0.",
    },
  ];
}

/** FAQ copy that names this place, so each URL is its own FAQPage. */
export function pageFaqs(subjectVi: string, subjectEn: string): readonly FaqEntry[] {
  return [
    {
      name: `Điểm nhiệt tại ${subjectVi} có phải đám cháy đã xác nhận không? / Is a hotspot in ${subjectEn} a confirmed fire?`,
      text: `${DISCLAIMER}. Mỗi điểm tại ${subjectVi} là chỗ vệ tinh thấy nhiệt. Each dot in ${subjectEn} is a place a satellite saw heat, not a fire someone has confirmed on the ground.`,
    },
    {
      name: `Dữ liệu nhiệt tại ${subjectVi} lấy từ đâu? / Where do the hotspots for ${subjectEn} come from?`,
      text: `Các điểm nhiệt tại ${subjectVi} lấy từ NASA FIRMS (MODIS và VIIRS). The hotspots for ${subjectEn} come from NASA FIRMS (MODIS and VIIRS). ${FIRMS_ATTRIBUTION}`,
    },
    {
      name: `Tên trên trang ${subjectVi} theo văn bản nào? / Which text sets the names on the ${subjectEn} page?`,
      text: `Tên trên trang ${subjectVi} theo Nghị quyết 202/2025/QH15 và Quyết định 19/2025/QĐ-TTg. Names on the ${subjectEn} page follow Resolution 202/2025/QH15 and Decision 19/2025/QĐ-TTg. Ranh giới là OpenStreetMap, giấy phép ODbL 1.0. Boundaries are OpenStreetMap under the Open Database License 1.0.`,
    },
  ];
}

function person(): SchemaNode {
  return {
    "@type": "Person",
    "@id": PERSON_ID,
    name: "Cường Lê Sỹ",
    url: "https://orangecloud.vn/about/",
  };
}

function organization(): SchemaNode {
  return {
    "@type": "Organization",
    "@id": `${CANONICAL_ORIGIN}/#organization`,
    name: SITE_NAME,
    url: canonicalUrl("/"),
    description: `FireTrace publishes a public map of satellite hotspots in Vietnam. FireTrace công bố bản đồ điểm nhiệt vệ tinh tại Việt Nam. ${DISCLAIMER}`,
  };
}

function website(): SchemaNode {
  return {
    "@type": "WebSite",
    "@id": `${CANONICAL_ORIGIN}/#website`,
    name: SITE_NAME,
    url: canonicalUrl("/"),
    inLanguage: "vi",
    description: `Bản đồ điểm nhiệt vệ tinh tại Việt Nam. A map of satellite hotspots in Vietnam. ${DISCLAIMER}`,
    author: { "@id": PERSON_ID },
    publisher: { "@id": PERSON_ID },
  };
}

function dataset(
  path: string,
  placeName: string,
  code: string | null,
  parent: { name: string; url: string } | null,
): SchemaNode {
  const box = code ? provinceBox(code) : { south: 6.5, west: 102, north: 23.5, east: 117.5 };
  const place: SchemaNode = { "@type": "Place", name: placeName };
  if (parent) {
    place.containedInPlace = { "@type": "Place", name: parent.name, url: parent.url };
  }
  if (box) {
    place.geo = {
      "@type": "GeoShape",
      box: `${box.south} ${box.west} ${box.north} ${box.east}`,
    };
  }
  const url = canonicalUrl(path);
  return {
    "@type": "Dataset",
    "@id": `${url}#dataset`,
    name: `NASA FIRMS hotspots in ${placeName}`,
    description: `Satellite hotspot detections from NASA FIRMS for ${placeName}. Điểm nhiệt vệ tinh NASA FIRMS tại ${placeName}. ${DISCLAIMER}`,
    url,
    creator: {
      "@type": "Organization",
      name: "NASA FIRMS",
      url: FIRMS_DATASET_URL,
    },
    license: FIRMS_LICENSE_URL,
    citation: FIRMS_ATTRIBUTION,
    isAccessibleForFree: true,
    spatialCoverage: place,
    inLanguage: "vi",
  };
}

function faq(path: string, items: readonly FaqEntry[]): SchemaNode {
  const url = canonicalUrl(path);
  return {
    "@type": "FAQPage",
    "@id": `${url}#faq`,
    inLanguage: "vi",
    mainEntity: items.map((item, index) => ({
      "@type": "Question",
      "@id": `${url}#faq-${index + 1}`,
      name: item.name,
      acceptedAnswer: { "@type": "Answer", text: item.text },
    })),
  };
}

function breadcrumbs(path: string, crumbs: readonly Crumb[]): SchemaNode {
  return {
    "@type": "BreadcrumbList",
    "@id": `${canonicalUrl(path)}#breadcrumb`,
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: canonicalUrl(crumb.path),
    })),
  };
}

/** One direct answer, in both languages, for answer engines. */
export function plainFaq(): FaqEntry {
  return {
    name: `${PLAIN_Q_VI} / ${PLAIN_Q_EN}`,
    text: `${PLAIN_A_VI} ${PLAIN_A_EN}`,
  };
}

function withPlain(items: readonly FaqEntry[]): FaqEntry[] {
  return [...items, plainFaq()];
}

function shared(
  path: string,
  crumbs: readonly Crumb[],
  placeName: string,
  code: string | null,
  faqs: readonly FaqEntry[],
  parent: { name: string; url: string } | null = null,
): SchemaNode[] {
  const nodes = [person(), website(), organization(), dataset(path, placeName, code, parent), breadcrumbs(path, crumbs)];
  if (faqs.length > 0) nodes.splice(4, 0, faq(path, faqs));
  return nodes;
}

/** Questions from the article file. An empty list means the page has no FAQ block. */
export function articleFaqs(article: Article): FaqEntry[] {
  return article.faqs.map((item) => ({
    name: `${item.qVi} / ${item.qEn}`,
    text: `${item.aVi} ${item.aEn}`,
  }));
}

/** Article schema text, without the citation ids and bold markers kept in the markdown. */
export function articleSchemaBody(article: Article): string {
  const plain = (text: string) =>
    text.replace(/^!\[([^\]\n]+)\]\(\/article-media\/[a-z0-9-]+\.webp\)$/gm, "$1").replace(/`([^`]*)`/g, "$1").replace(/\s*\[[a-z0-9]+(?:-[a-z0-9]+)*\](?!\()/g, "").replace(/\*\*/g, "");
  return `${plain(article.bodyVi)}\n\n${plain(article.bodyEn)}`;
}

export function homeGraph(): SchemaNode[] {
  return shared("/", [{ name: "FireTrace", path: "/" }], "Việt Nam", null, withPlain(pageFaqs("Việt Nam", "Vietnam")));
}

export function aboutGraph(): SchemaNode[] {
  return shared(
    "/about",
    [
      { name: "FireTrace", path: "/" },
      { name: "Giới thiệu / About", path: "/about" },
    ],
    "Việt Nam",
    null,
    withPlain(aboutFaqs()),
  );
}

export function provinceGraph(page: ProvincePage): SchemaNode[] {
  const path = `/tinh/${page.slug}`;
  const parent =
    page.parentSlug && page.parentNameVi
      ? {
          name: page.parentNameEn ? `${page.parentNameVi} / ${page.parentNameEn}` : page.parentNameVi,
          url: canonicalUrl(`/tinh/${page.parentSlug}`),
        }
      : null;
  return shared(
    path,
    provinceCrumbs(page),
    page.fullNameEn,
    page.code,
    withPlain(pageFaqs(page.fullNameVi, page.fullNameEn)),
    parent,
  );
}

export function articlesIndexGraph(): SchemaNode[] {
  return shared(
    "/bai-viet",
    [
      { name: "FireTrace", path: "/" },
      { name: "Bài viết", path: "/bai-viet" },
    ],
    "Việt Nam",
    null,
    withPlain(aboutFaqs()),
  );
}

export function articleGraph(article: Article): SchemaNode[] {
  const path = `/bai-viet/${article.slug}`;
  const url = canonicalUrl(path);
  const articleNode: SchemaNode = {
    "@type": "Article",
    "@id": `${url}#article`,
    headline: article.titleVi,
    name: article.titleVi,
    description: `${article.descriptionVi} ${article.descriptionEn}`,
    inLanguage: "vi",
    datePublished: article.updated,
    dateModified: article.updated,
    mainEntityOfPage: url,
    articleBody: articleSchemaBody(article),
    image: articleCoverUrl(article.slug),
    author: article.topic ? { "@type": "Organization", name: "FireTrace" } : { "@id": PERSON_ID },
    publisher: { "@id": PERSON_ID },
  };
  const faqs = articleFaqs(article);
  return [
    ...shared(
      path,
      [
        { name: "FireTrace", path: "/" },
        { name: article.titleVi, path },
      ],
      "Việt Nam",
      null,
      faqs.length > 0 ? withPlain(faqs) : faqs,
    ),
    articleNode,
  ];
}
