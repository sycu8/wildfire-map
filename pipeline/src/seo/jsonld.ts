import { FIRMS_ATTRIBUTION } from "../config.ts";
import type { Article } from "./articles.ts";
import {
  CANONICAL_ORIGIN,
  DISCLAIMER,
  FIRMS_DATASET_URL,
  FIRMS_LICENSE_URL,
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

export const FAQS: readonly { name: string; text: string }[] = [
  {
    name: "Điểm nhiệt có phải đám cháy đã xác nhận không? / Is a hotspot a confirmed fire?",
    text: `${DISCLAIMER}. Mỗi điểm là chỗ vệ tinh thấy nhiệt. Each dot is a place a satellite saw heat, not a fire someone has confirmed on the ground.`,
  },
  {
    name: "Dữ liệu nhiệt lấy từ đâu? / Where do the hotspots come from?",
    text: `Các điểm nhiệt lấy từ NASA FIRMS (MODIS và VIIRS). The hotspots come from NASA FIRMS (MODIS and VIIRS). ${FIRMS_ATTRIBUTION}`,
  },
  {
    name: "Tên tỉnh theo văn bản nào? / Which text sets the province names?",
    text: "Tên tỉnh theo Nghị quyết 202/2025/QH15 và Quyết định 19/2025/QĐ-TTg. Province names follow Resolution 202/2025/QH15 and Decision 19/2025/QĐ-TTg. Ranh giới là OpenStreetMap, giấy phép ODbL 1.0. Boundaries are OpenStreetMap under the Open Database License 1.0.",
  },
];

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

function dataset(placeName: string, code: string | null): SchemaNode {
  const box = code ? provinceBox(code) : { south: 6.5, west: 102, north: 23.5, east: 117.5 };
  const place: SchemaNode = { "@type": "Place", name: placeName };
  if (box) {
    place.geo = {
      "@type": "GeoShape",
      box: `${box.south} ${box.west} ${box.north} ${box.east}`,
    };
  }
  return {
    "@type": "Dataset",
    "@id": `${CANONICAL_ORIGIN}/#dataset`,
    name: "NASA FIRMS hotspots in Vietnam",
    description: `Satellite hotspot detections from NASA FIRMS for ${placeName}. Điểm nhiệt vệ tinh NASA FIRMS tại ${placeName}. ${DISCLAIMER}`,
    url: canonicalUrl("/"),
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

function faq(path: string): SchemaNode {
  return {
    "@type": "FAQPage",
    "@id": `${canonicalUrl(path)}#faq`,
    inLanguage: "vi",
    mainEntity: FAQS.map((faq) => ({
      "@type": "Question",
      name: faq.name,
      acceptedAnswer: { "@type": "Answer", text: faq.text },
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

function shared(path: string, crumbs: readonly Crumb[], placeName: string, code: string | null): SchemaNode[] {
  return [website(), organization(), dataset(placeName, code), faq(path), breadcrumbs(path, crumbs)];
}

export function homeGraph(): SchemaNode[] {
  return shared("/", [{ name: "FireTrace", path: "/" }], "Việt Nam", null);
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
    ),
    articleNode,
  ];
}
