/** Canonical /tinh/{slug} segment. Prefers the API slug. */
export function pageSlug(item: { code: string; nameEn: string; slug?: string }): string {
  if (item.slug && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.slug)) return item.slug;
  if (item.code === "hoang-sa" || item.code === "truong-sa") return item.code;
  const fromName = item.nameEn
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return fromName || item.code;
}

export function slugFromPath(pathname: string): string | null {
  const match = /^\/tinh\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(pathname);
  return match?.[1] ?? null;
}
