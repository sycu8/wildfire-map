-- Drop heat in an urban admin unit unless it is forest and news-verified.
-- Urban units are phường, and old thành phố, thị xã, or thị trấn.
-- Xã, đặc khu, and huyện stay under the existing mask.
-- An existing urban, industrial, or static reason is left as it is.
-- Idempotent. A later news match can clear urban_unit; this statement will not set it again
-- while that match still scores at least 0.75.
-- Do not apply from a pull request. Run after 01_commune_*.sql.
UPDATE detections
SET filter_reason = CASE
  WHEN filter_reason IS NULL OR filter_reason = '' THEN 'urban_unit'
  ELSE filter_reason
END
WHERE (
  commune_kind = 'phuong'
  OR district_kind IN ('thanh_pho', 'thi_xa', 'thi_tran')
)
AND NOT (
  landcover_class IN (10, 95)
  AND EXISTS (
    SELECT 1
    FROM event_detections ed
    INNER JOIN news_matches n ON n.event_id = ed.event_id
    WHERE ed.detection_id = detections.id
      AND n.match_score >= 0.75
      AND (
        lower(substr(n.url, 1, 8)) = 'https://'
        OR lower(substr(n.url, 1, 7)) = 'http://'
      )
  )
);
