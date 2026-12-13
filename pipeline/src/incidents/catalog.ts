export const FIELD_CHECK = `CASE WHEN i.evidence_state='confirmed' AND i.fire_kind='forest' THEN EXISTS(
  SELECT 1 FROM incident_evidence e WHERE e.incident_id=i.id AND e.kind='field'
  AND e.id IN (SELECT value FROM json_each((SELECT a.evidence_json FROM incident_actions a
    WHERE a.incident_id=i.id AND a.action='verify' ORDER BY a.expected_version DESC LIMIT 1)))
  ) ELSE 0 END AS field_verified`;
// Only reviewed or suspected public cases. Never export observation IDs, reports,
// free text, internal decisions or reviewer names from this projection.
export const CATALOG=`WITH base AS (
 SELECT i.id,i.province_code AS province,i.lat,i.lon,i.evidence_state,i.fire_kind,i.suggested_type,
 i.updated_at, f.start_day, coalesce(f.start_day,date(i.observed_from,'+7 hours')) AS day,
 ${FIELD_CHECK}
 FROM incidents i LEFT JOIN press_followups f ON f.incident_id=i.id AND f.decision='approved'
 WHERE i.is_public=1 AND NOT EXISTS
 (SELECT 1 FROM incident_links l WHERE l.from_id=i.id AND l.relation='merged_into')
), catalog AS (
 SELECT *, CASE
 WHEN evidence_state='confirmed' AND fire_kind='forest' THEN CASE WHEN field_verified=1 THEN 'verified' ELSE 'source' END
 WHEN evidence_state='suspected' AND start_day IS NOT NULL THEN 'source'
 WHEN evidence_state='suspected' AND suggested_type IN ('forest','unknown') THEN 'suspected'
 END layer FROM base
)`;
