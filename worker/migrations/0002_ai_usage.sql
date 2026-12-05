-- How many AI questions each device has asked each day (UTC), so a lost or misbehaving
-- phone can't run up the bill. One row per device per day.
CREATE TABLE ai_usage (
  device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  day       TEXT NOT NULL,           -- "YYYY-MM-DD", UTC
  count     INTEGER NOT NULL,
  PRIMARY KEY (device_id, day)
);
