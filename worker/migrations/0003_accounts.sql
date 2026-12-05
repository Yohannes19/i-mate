-- Accounts. The first five tables are exactly what Better Auth generates for SQLite
-- (`getMigrations` in better-auth/db/migration), so the library and this file agree.
create table "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null);

create table "session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade);

create table "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null);

create table "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null);

-- Login attempts per address, kept in the database because a Worker has no memory
-- that lasts between requests.
create table "rateLimit" ("id" text not null primary key, "key" text not null unique, "count" integer not null, "lastRequest" bigint not null);

create index "session_userId_idx" on "session" ("userId");
create index "account_userId_idx" on "account" ("userId");
create index "verification_identifier_idx" on "verification" ("identifier");

-- Devices now belong to a user instead of being paired with a shared code. The old
-- tables held only copies of reminders (the phones still have the originals, and
-- re-send them when the person signs in), so they are rebuilt rather than migrated.
DROP TABLE ai_usage;
DROP TABLE notifications;
DROP TABLE reminders;
DROP TABLE devices;

-- One row per signed-in phone or browser. Signing the user out or deleting the
-- account removes it, and with it that device's reminders and waiting messages.
CREATE TABLE devices (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  push_endpoint TEXT,                 -- where the push service wants messages for this device
  created_at    INTEGER NOT NULL,
  last_seen_at  INTEGER
);
CREATE INDEX devices_user ON devices (user_id);

CREATE TABLE reminders (
  id         TEXT PRIMARY KEY,
  device_id  TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  due_at     INTEGER NOT NULL,
  repeat     TEXT NOT NULL CHECK (repeat IN ('none', 'daily', 'weekly', 'monthly')),
  anchor_day INTEGER,
  timezone   TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('scheduled', 'fired')),
  updated_at INTEGER NOT NULL
);
CREATE INDEX reminders_due ON reminders (status, due_at);
CREATE INDEX reminders_device ON reminders (device_id);

CREATE TABLE notifications (
  id           TEXT PRIMARY KEY,
  device_id    TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  reminder_id  TEXT,
  title        TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  delivered_at INTEGER
);
CREATE INDEX notifications_pending ON notifications (device_id, delivered_at);

-- AI questions per USER per day (UTC): the allowance follows the person, not the phone.
CREATE TABLE ai_usage (
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  day     TEXT NOT NULL,
  count   INTEGER NOT NULL,
  PRIMARY KEY (user_id, day)
);
