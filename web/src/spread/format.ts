const COMPASS = [
  { at: 22.5, vi: "bắc", en: "north" },
  { at: 67.5, vi: "đông bắc", en: "northeast" },
  { at: 112.5, vi: "đông", en: "east" },
  { at: 157.5, vi: "đông nam", en: "southeast" },
  { at: 202.5, vi: "nam", en: "south" },
  { at: 247.5, vi: "tây nam", en: "southwest" },
  { at: 292.5, vi: "tây", en: "west" },
  { at: 337.5, vi: "tây bắc", en: "northwest" },
] as const;

export function compassName(deg: number, lang: "vi" | "en"): string {
  const turn = ((deg % 360) + 360) % 360;
  for (const point of COMPASS) {
    if (turn < point.at) return point[lang];
  }
  return lang === "vi" ? "bắc" : "north";
}
