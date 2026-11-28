CREATE TABLE lab_pages (
  url TEXT PRIMARY KEY,
  lab TEXT,
  institution TEXT,
  source TEXT NOT NULL,
  text_hash TEXT,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  added_at TEXT NOT NULL,
  checked_at TEXT,
  changed_at TEXT
);

CREATE INDEX lab_pages_by_check ON lab_pages (checked_at);
