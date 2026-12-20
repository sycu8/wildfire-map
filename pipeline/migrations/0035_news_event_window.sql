-- The news lookback is by end time across all provinces, including long-running fires.
CREATE INDEX IF NOT EXISTS news_event_end ON fire_events(end);
