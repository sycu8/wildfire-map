import { codes, object, urn } from "./common.mjs";
const area = {
  province: { type: "string", enum: codes },
  commune: { type: "string", minLength: 2, maxLength: 90 },
};
const window = {
  period: { type: "string", enum: ["24h", "7d"], default: "24h" },
};
const page = {
  limit: { type: "integer", minimum: 1, maximum: 50, default: 25 },
  cursor: { type: "string", maxLength: 128 },
};
const definitions = [
  [
    "get_fire_summary",
    "Count observations, reviewed cases and warning areas separately. Missing data never means safe.",
    { ...area, ...window },
  ],
  [
    "list_hotspots",
    "Unverified observations rounded to the hour and approximately 1 km.",
    { ...area, ...window, ...page },
    ["province"],
  ],
  [
    "list_wildfires",
    "Reviewed forest cases. A case does not establish current fire activity.",
    {
      ...area,
      ...window,
      ...page,
      id: { type: "string", pattern: "^ft_w_[0-9a-f]{32}$" },
      date: { type: "string", format: "date" },
      verification: { type: "string", enum: ["document", "field"] },
    },
    ["province"],
  ],
  [
    "get_fire_danger",
    "Warning areas and experimental FT-RI-1 scores (0–100, not probabilities).",
    { ...area, ...page },
    ["province"],
  ],
  [
    "check_nearby",
    "Approximate distances from a shared position. Only geocoded records are included.",
    {
      ...window,
      ...page,
      lat: { type: "number", minimum: 6.5, maximum: 23.5 },
      lon: { type: "number", minimum: 102, maximum: 117.5 },
      radius_km: { type: "number", minimum: 1, maximum: 25, default: 5 },
    },
    ["lat", "lon"],
  ],
  [
    "get_changes",
    "Read ordered change events. Save next_cursor even on an empty page. Apply withdrawals.",
    { ...page },
  ],
];
export const tools = definitions.map(
  ([name, description, properties, required = []]) => ({
    name,
    description,
    inputSchema: {
      type: "object",
      properties,
      required,
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
  }),
);
export function valid(name, args) {
  const schema = tools.find((x) => x.name === name)?.inputSchema;
  if (
    !object(args) ||
    !schema ||
    schema.required.some((k) => !Object.hasOwn(args, k))
  )
    return false;
  for (const [k, v] of Object.entries(args)) {
    if (!Object.hasOwn(schema.properties, k)) return false;
    const s = schema.properties[k];
    if (s.enum && !s.enum.includes(v)) return false;
    if (s.type === "string") {
      if (
        typeof v !== "string" ||
        v.length > (s.maxLength ?? 128) ||
        v.trim().length < (s.minLength ?? 1)
      )
        return false;
      if (k === "id" && (!urn.test(v) || !v.startsWith("ft_w_"))) return false;
      if (
        k === "date" &&
        (!/^20\d\d-\d\d-\d\d$/.test(v) ||
          !Number.isFinite(Date.parse(v)) ||
          new Date(v).toISOString().slice(0, 10) !== v)
      )
        return false;
    } else if (
      !Number.isFinite(v) ||
      v < s.minimum ||
      v > s.maximum ||
      (s.type === "integer" && !Number.isInteger(v))
    )
      return false;
  }
  return true;
}
