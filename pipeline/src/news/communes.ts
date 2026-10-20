import rows from "./communes.json" with { type: "json" };

/**
 * Ward and commune centroids used to test an article's "xã X" / "X commune" name.
 * Built offline from OpenStreetMap and committed as compact [name, lat_e4, lon_e4] rows.
 * Administrative units are relations named Xã, Phường, or Thị trấn. After the 2025
 * province merge those units are tagged admin_level 6; older boundaries at 8, 9, and 10
 * are included when OSM still has them. OSM has no old_name on these relations, so the
 * earlier settlement names come from place=village, town, suburb, and quarter nodes.
 */
export const COMMUNES: { name: string; lat: number; lon: number }[] = (rows as [string, number, number][]).map(
  ([name, latE4, lonE4]) => ({ name, lat: latE4 / 10000, lon: lonE4 / 10000 }),
);
