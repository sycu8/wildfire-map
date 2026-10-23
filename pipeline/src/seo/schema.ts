import { CANONICAL_ORIGIN, DISCLAIMER, PERSON_ID } from "./copy.ts";
import type { SchemaNode } from "./jsonld.ts";

const INDEXABLE = ["WebSite", "Organization", "Dataset", "FAQPage", "BreadcrumbList"] as const;

function asRecord(value: unknown, label: string, problems: string[]): Record<string, unknown> | null {
  if (typeof value !== "object" || value == null || Array.isArray(value)) {
    problems.push(`${label} is not an object`);
    return null;
  }
  return value as Record<string, unknown>;
}

function needString(node: Record<string, unknown>, field: string, label: string, problems: string[]): string {
  const value = node[field];
  if (typeof value !== "string" || value.trim() === "") {
    problems.push(`${label} missing ${field}`);
    return "";
  }
  return value;
}

function checkWebsite(node: Record<string, unknown>, problems: string[]): void {
  needString(node, "name", "WebSite", problems);
  const url = needString(node, "url", "WebSite", problems);
  if (url && !url.startsWith(`${CANONICAL_ORIGIN}/`)) problems.push("WebSite url is not canonical");
  if (node.inLanguage !== "vi") problems.push("WebSite inLanguage must be vi");
}

function checkOrganization(node: Record<string, unknown>, problems: string[]): void {
  const name = needString(node, "name", "Organization", problems);
  const url = needString(node, "url", "Organization", problems);
  if (name === "FireTrace" && url && !url.startsWith(CANONICAL_ORIGIN)) problems.push("Organization url is not canonical");
  if (name === "NASA FIRMS" && (typeof node.url !== "string" || !node.url.startsWith("https://"))) {
    problems.push("NASA FIRMS organization needs an https url");
  }
}

function checkDataset(node: Record<string, unknown>, problems: string[]): void {
  const id = needString(node, "@id", "Dataset", problems);
  if (id && (!id.startsWith(`${CANONICAL_ORIGIN}/`) || !id.endsWith("#dataset"))) {
    problems.push("Dataset @id must be a canonical page fragment");
  }
  needString(node, "name", "Dataset", problems);
  const description = needString(node, "description", "Dataset", problems);
  if (description && !description.includes(DISCLAIMER)) problems.push("Dataset description missing disclaimer");
  const license = needString(node, "license", "Dataset", problems);
  if (license && !license.startsWith("https://")) problems.push("Dataset license must be an https URL");
  const citation = needString(node, "citation", "Dataset", problems);
  if (citation && !citation.includes("FIRMS")) problems.push("Dataset citation missing FIRMS attribution");
  if (node.isAccessibleForFree !== true) problems.push("Dataset isAccessibleForFree must be true");
  const creator = asRecord(node.creator, "Dataset creator", problems);
  if (creator) {
    if (creator["@type"] !== "Organization") problems.push("Dataset creator @type must be Organization");
    const name = needString(creator, "name", "Dataset creator", problems);
    if (name && !name.includes("NASA FIRMS")) problems.push("Dataset creator must be NASA FIRMS");
  }
  const place = asRecord(node.spatialCoverage, "Dataset spatialCoverage", problems);
  if (place && place["@type"] !== "Place") problems.push("Dataset spatialCoverage @type must be Place");
  if (place) needString(place, "name", "Dataset spatialCoverage", problems);
}

function checkFaq(node: Record<string, unknown>, problems: string[], skipDisclaimer: boolean): void {
  const id = needString(node, "@id", "FAQPage", problems);
  if (id && (!id.startsWith(`${CANONICAL_ORIGIN}/`) || !id.endsWith("#faq"))) {
    problems.push("FAQPage @id must be a canonical page fragment");
  }
  if (!Array.isArray(node.mainEntity) || node.mainEntity.length === 0) {
    problems.push("FAQPage mainEntity must be a non-empty array");
    return;
  }
  let sawDisclaimer = false;
  for (const [index, entry] of node.mainEntity.entries()) {
    const question = asRecord(entry, `FAQ question ${index}`, problems);
    if (!question) continue;
    if (question["@type"] !== "Question") problems.push(`FAQ question ${index} @type must be Question`);
    const questionId = needString(question, "@id", `FAQ question ${index}`, problems);
    if (id && questionId && !questionId.startsWith(`${id}-`)) {
      problems.push(`FAQ question ${index} @id must belong to this page`);
    }
    needString(question, "name", `FAQ question ${index}`, problems);
    const answer = asRecord(question.acceptedAnswer, `FAQ answer ${index}`, problems);
    if (!answer) continue;
    if (answer["@type"] !== "Answer") problems.push(`FAQ answer ${index} @type must be Answer`);
    const text = needString(answer, "text", `FAQ answer ${index}`, problems);
    if (text.includes(DISCLAIMER)) sawDisclaimer = true;
  }
  if (!skipDisclaimer && !sawDisclaimer) problems.push("FAQPage must include the hotspot disclaimer");
}

function checkBreadcrumb(node: Record<string, unknown>, problems: string[]): void {
  if (!Array.isArray(node.itemListElement) || node.itemListElement.length === 0) {
    problems.push("BreadcrumbList itemListElement must be a non-empty array");
    return;
  }
  node.itemListElement.forEach((entry, index) => {
    const item = asRecord(entry, `Breadcrumb ${index}`, problems);
    if (!item) return;
    if (item["@type"] !== "ListItem") problems.push(`Breadcrumb ${index} @type must be ListItem`);
    if (item.position !== index + 1) problems.push(`Breadcrumb ${index} position must be ${index + 1}`);
    needString(item, "name", `Breadcrumb ${index}`, problems);
    const url = needString(item, "item", `Breadcrumb ${index}`, problems);
    if (url && !url.startsWith(`${CANONICAL_ORIGIN}/`)) problems.push(`Breadcrumb ${index} item is not canonical`);
  });
}

function checkArticle(node: Record<string, unknown>, problems: string[]): void {
  needString(node, "headline", "Article", problems);
  needString(node, "description", "Article", problems);
  const modified = needString(node, "dateModified", "Article", problems);
  if (modified && !/^\d{4}-\d{2}-\d{2}$/.test(modified)) problems.push("Article dateModified must be YYYY-MM-DD");
  if (node.inLanguage !== "vi") problems.push("Article inLanguage must be vi");
  const page = needString(node, "mainEntityOfPage", "Article", problems);
  if (page && !page.startsWith(`${CANONICAL_ORIGIN}/bai-viet/`)) problems.push("Article mainEntityOfPage is not a canonical article URL");
  const body = node.articleBody;
  if (typeof body === "string" && (body.includes("**") || /\[[a-z0-9]+(?:-[a-z0-9]+)*\]/.test(body))) {
    problems.push("Article articleBody still contains markdown");
  }
  const image = needString(node, "image", "Article", problems);
  if (image && !image.startsWith(`${CANONICAL_ORIGIN}/`)) problems.push("Article image must be on the canonical host");
  if (image && /eox|googleapis|gstatic|esri|bing\.com|openfreemap/i.test(image)) {
    problems.push("Article image must be our own art");
  }
  const author = asRecord(node.author, "Article author", problems);
  if (author && author["@id"] !== PERSON_ID) problems.push("Article author @id must be the Orange Cloud person");
  const publisher = asRecord(node.publisher, "Article publisher", problems);
  if (publisher && publisher["@id"] !== PERSON_ID) problems.push("Article publisher @id must be the Orange Cloud person");
}

/**
 * Returns a list of shape problems. An empty list means the graph has the
 * required Schema.org nodes and fields.
 */
export function validateGraph(graph: unknown, expectArticle: boolean, expectFaq = true): string[] {
  const problems: string[] = [];
  if (!Array.isArray(graph)) return ["graph is not an array"];
  const nodes = graph.flatMap((entry) => {
    const node = asRecord(entry, "node", problems);
    if (!node) return [];
    if (typeof node["@type"] !== "string" || node["@type"] === "") {
      problems.push("node missing @type");
      return [];
    }
    return [node as SchemaNode];
  });
  const types = new Set(nodes.map((node) => node["@type"]));
  for (const type of INDEXABLE) {
    if (type === "FAQPage") continue;
    if (!types.has(type)) problems.push(`missing ${type}`);
  }
  if (expectFaq && !types.has("FAQPage")) problems.push("missing FAQPage");
  if (!expectFaq && types.has("FAQPage")) problems.push("unexpected FAQPage");
  if (expectArticle && !types.has("Article")) problems.push("missing Article");
  if (!expectArticle && types.has("Article")) problems.push("unexpected Article");
  for (const node of nodes) {
    if (node["@type"] === "WebSite") checkWebsite(node, problems);
    if (node["@type"] === "Organization" && node.name === "FireTrace") checkOrganization(node, problems);
    if (node["@type"] === "Dataset") checkDataset(node, problems);
    if (node["@type"] === "FAQPage") checkFaq(node, problems, expectArticle);
    if (node["@type"] === "BreadcrumbList") checkBreadcrumb(node, problems);
    if (node["@type"] === "Article") checkArticle(node, problems);
  }
  return problems;
}
