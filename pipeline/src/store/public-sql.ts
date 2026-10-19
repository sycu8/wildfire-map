/**
 * Public detections for map reads and both daily rollups.
 * A null province is outside Vietnam. Hoàng Sa and Trường Sa stay.
 * Rows are not deleted.
 *
 * `vietnamScopeWhere` is the geography check. `publicWhere` composes it.
 * #13 adds `AND ${alias}.filter_reason IS NULL` in `publicWhere` only.
 * The column is not on `detections` until that migration, so this file
 * does not name it yet.
 */

/** Province is inside Vietnam, including Hoàng Sa and Trường Sa. */
export function vietnamScopeWhere(alias = "d"): string {
  const province = alias ? `${alias}.province` : "province";
  return `${province} IS NOT NULL`;
}

/**
 * Rows the map and the rollups count. Compose the Vietnam scope here so a
 * later public filter stays in this function.
 */
export function publicWhere(alias = "d"): string {
  return vietnamScopeWhere(alias);
}

/** Same predicate as `publicWhere`. Call sites and #13 share this name. */
export function publicDetectionWhere(alias = "d"): string {
  return publicWhere(alias);
}
