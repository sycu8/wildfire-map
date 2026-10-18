/**
 * Public detections for map reads and both daily rollups.
 * A null province is outside Vietnam. Hoàng Sa and Trường Sa stay.
 * Rows are not deleted.
 *
 * #13 adds `AND ${alias}.filter_reason IS NULL` in this function only.
 * The column is not on `detections` until that migration, so the fragment
 * does not name it yet. Detection reads, the province rollup, the rebuild,
 * and the cron day fill all call this helper, so that one edit covers them.
 */
export function publicDetectionWhere(alias = "d"): string {
  const province = alias ? `${alias}.province` : "province";
  return `${province} IS NOT NULL`;
}
