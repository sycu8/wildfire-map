-- Drop heat in an urban admin unit unless it is forest and news-verified.
-- Urban units are phường, and old thành phố, thị xã, or thị trấn.
-- Xã, đặc khu, and huyện stay under the existing mask.
-- One uncorrelated semi-join. Rows that already have a filter_reason are not updated.
-- Needs migration 0013 (index on event_detections.detection_id).
-- Idempotent. A later news match can clear urban_unit; this statement will not set it again
-- while that match still scores at least 0.75 with an http(s) URL.
-- Do not apply from a pull request. Run after 01_commune_*.sql and migration 0013.
-- Do not re-run 0012 or the 01_commune files.
UPDATE detections
SET filter_reason = 'urban_unit'
WHERE (filter_reason IS NULL OR filter_reason = '')
  AND (
    commune_kind = 'phuong'
    OR district_kind IN ('thanh_pho', 'thi_xa', 'thi_tran')
  )
  AND NOT (
    landcover_class IN (10, 95)
    AND id IN (
      SELECT ed.detection_id
      FROM event_detections ed
      INNER JOIN news_matches n ON n.event_id = ed.event_id
      WHERE ed.detection_id IS NOT NULL
        AND n.match_score >= 0.75
        AND (
          lower(substr(n.url, 1, 8)) = 'https://'
          OR lower(substr(n.url, 1, 7)) = 'http://'
        )
    )
  );
