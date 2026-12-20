-- Seek only events crossing a calendar year when opening an annual export.
CREATE INDEX IF NOT EXISTS fire_export_carry ON fire_events(start, id, end)
  WHERE substr(start, 1, 4) <> substr(end, 1, 4);
