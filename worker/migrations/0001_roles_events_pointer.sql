CREATE TABLE roles (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  listed_on TEXT NOT NULL,
  closed_on TEXT,
  confirmed_open_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  record TEXT NOT NULL
);

CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,
  role_id TEXT,
  detail TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX events_by_time ON events (at);
CREATE INDEX events_by_role ON events (role_id, at);

CREATE TABLE pointer (
  name TEXT PRIMARY KEY,
  snapshot_key TEXT,
  previous_key TEXT,
  moved_at TEXT NOT NULL
);

INSERT INTO pointer (name, snapshot_key, previous_key, moved_at) VALUES ('published', NULL, NULL, '1970-01-01T00:00:00Z');
