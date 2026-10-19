/**
 * Public detections for map reads and both daily rollups.
 * A null province is outside Vietnam. Hoàng Sa and Trường Sa stay.
 * Rows are not deleted.
 *
 * `vietnamScopeWhere` is the geography check. `publicWhere` stays that
 * check so SQL written before migration 0009 still runs. `storedPublicReason`
 * is the forest predicate (#13, ESA WorldCover). Call it only when
 * `detections.filter_reason` exists.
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

/**
 * A stored row the forest filter kept. Empty is the same as null.
 * A non-empty `filter_reason` is cropland, built-up, not forest, persistent,
 * or another drop. Public reads also require landcover_class 10 or 95 when
 * that column exists, so Sơn La cropland and a null class stay hidden even
 * when this fill has not stored a reason yet.
 */
export function storedPublicReason(alias = ""): string {
  const column = alias ? `${alias}.filter_reason` : "filter_reason";
  return `(${column} IS NULL OR ${column} = '')`;
}
