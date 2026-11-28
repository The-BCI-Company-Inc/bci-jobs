ALTER TABLE roles ADD COLUMN misses INTEGER NOT NULL DEFAULT 0;

ALTER TABLE roles ADD COLUMN missing_since TEXT;

ALTER TABLE roles ADD COLUMN change_stamp TEXT;

CREATE TABLE sources (
  organisation_id TEXT PRIMARY KEY,
  etag TEXT,
  checked_at TEXT,
  last_ok_at TEXT,
  status TEXT NOT NULL,
  open_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX roles_by_organisation ON roles (organisation_id);
