-- Five-year /api/stats filters event_daily_stats by day. The primary key
-- (event_id, day) does not serve that filter.
CREATE INDEX IF NOT EXISTS idx_event_daily_stats_day ON event_daily_stats (day);
