-- Sync: one row per record (an expense, a journal entry...) of each account, so the person's
-- data follows them to a new phone or survives cleared browser data. The server stores each
-- record as JSON and never looks inside it (the app validates what it receives).
CREATE TABLE sync_records (
  user_id    TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  tbl        TEXT NOT NULL,      -- which kind of record: expenses, journal...
  id         TEXT NOT NULL,      -- its key within that kind
  data       TEXT,               -- the record as JSON; NULL once deleted
  deleted    INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,   -- when the person changed it (ms): the newer edit wins
  seq        INTEGER NOT NULL,   -- this account's change counter: what a phone asks "anything after N?" about
  PRIMARY KEY (user_id, tbl, id)
);
CREATE INDEX sync_records_seq ON sync_records (user_id, seq);
