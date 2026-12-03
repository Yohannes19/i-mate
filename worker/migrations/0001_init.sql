-- personalOS server: just enough to deliver reminders as push notifications.
-- D1 is SQLite, so this is plain SQLite SQL. Times are milliseconds since the epoch.

-- One row per paired phone/browser. Only a HASH of its token is stored, so a leaked
-- database cannot be used to act as a device.
CREATE TABLE devices (
  id           TEXT PRIMARY KEY,
  token_hash   TEXT NOT NULL UNIQUE,
  push_endpoint TEXT,                 -- where the push service wants messages for this device
  created_at   INTEGER NOT NULL,
  last_seen_at INTEGER
);

-- The reminder's title and time, and nothing else: this is all the server needs to
-- fire it while the app is closed. Everything else stays on the device.
CREATE TABLE reminders (
  id         TEXT PRIMARY KEY,
  device_id  TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  due_at     INTEGER NOT NULL,
  repeat     TEXT NOT NULL CHECK (repeat IN ('none', 'daily', 'weekly', 'monthly')),
  anchor_day INTEGER,                 -- day of month for 'monthly' (keeps "the 31st" a 31st)
  timezone   TEXT NOT NULL,           -- IANA name, so repeats follow the wall clock across DST
  status     TEXT NOT NULL CHECK (status IN ('scheduled', 'fired')),
  updated_at INTEGER NOT NULL
);
-- The once-a-minute job asks "what is due?"; this makes that cheap.
CREATE INDEX reminders_due ON reminders (status, due_at);
CREATE INDEX reminders_device ON reminders (device_id);

-- Messages waiting to be shown. A push carries no text (so Apple's and Google's push
-- services never see it); the phone fetches the text from here when the push arrives.
CREATE TABLE notifications (
  id          TEXT PRIMARY KEY,
  device_id   TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  reminder_id TEXT,
  title       TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  delivered_at INTEGER
);
CREATE INDEX notifications_pending ON notifications (device_id, delivered_at);
