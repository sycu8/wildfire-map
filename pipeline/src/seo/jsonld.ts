import { FIRMS_ATTRIBUTION } from "../config.ts";
import type { Article } from "./articles.ts";
import {
  CANONICAL_ORIGIN,
  DISCLAIMER,
  FIRMS_DATASET_URL,
  FIRMS_LICENSE_URL,
  OG_IMAGE_URL,
  SITE_NAME,
  canonicalUrl,
} from "./copy.ts";
import { provinceBox, type ProvincePage } from "./provinces.ts";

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

/** FAQ copy that names this page, so each URL is its own FAQPage. */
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
    publisher: { "@id": `${CANONICAL_ORIGIN}/#organization` },
  };
}

function dataset(path: string, placeName: string, code: string | null): SchemaNode {
  const box = code ? provinceBox(code) : { south: 6.5, west: 102, north: 23.5, east: 117.5 };
  const place: SchemaNode = { "@type": "Place", name: placeName };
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

function shared(
  path: string,
  crumbs: readonly Crumb[],
  placeName: string,
  code: string | null,
  subjectVi: string,
  subjectEn: string,
): SchemaNode[] {
  return [
    website(),
    organization(),
    dataset(path, placeName, code),
    faq(path, pageFaqs(subjectVi, subjectEn)),
    breadcrumbs(path, crumbs),
  ];
}

export function homeGraph(): SchemaNode[] {
  return shared("/", [{ name: "FireTrace", path: "/" }], "Việt Nam", null, "Việt Nam", "Vietnam");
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
    "FireTrace",
    "FireTrace",
  );
}

export function provinceGraph(page: ProvincePage): SchemaNode[] {
  const path = `/tinh/${page.slug}`;
  return shared(
    path,
    [
      { name: "FireTrace", path: "/" },
      { name: page.fullNameVi, path },
    ],
    page.fullNameEn,
    page.code,
    page.fullNameVi,
    page.fullNameEn,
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
    articleBody: `${article.bodyVi}\n\n${article.bodyEn}`,
    image: OG_IMAGE_URL,
    author: { "@type": "Organization", name: SITE_NAME, url: canonicalUrl("/") },
    publisher: { "@id": `${CANONICAL_ORIGIN}/#organization` },
  };
  return [
    ...shared(
      path,
      [
        { name: "FireTrace", path: "/" },
        { name: article.titleVi, path },
      ],
      "Việt Nam",
      null,
      article.titleVi,
      article.titleEn,
    ),
    articleNode,
  ];
}
