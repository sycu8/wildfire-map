/** Lowercase the Vietnamese admin prefix. The proper name stays as stored. */
export function plainAdmin(name: string | null | undefined): string | null {
  if (!name || !name.trim()) return null;
  return name.replace(/^(Xã|Phường|Đặc khu|Huyện|Thị xã|Thị trấn|Thành phố)\s+/u, (prefix) => `${prefix.trim().toLowerCase()} `);
}

/**
 * English popup line. A stored English commune wins. An empty commune_en
 * falls back to the Vietnamese commune name.
 */
export function communeLabel(
  lang: "vi" | "en",
  communeVi: string | null | undefined,
  communeEn: string | null | undefined,
): string | null {
  if (lang === "vi") return plainAdmin(communeVi);
  const english = communeEn?.trim();
  if (english) return english;
  return plainAdmin(communeVi);
}
