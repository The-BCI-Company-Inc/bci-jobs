CREATE TABLE subscribers (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  scope TEXT NOT NULL,
  query TEXT NOT NULL,
  confirmed_at TEXT NOT NULL,
  last_digest_on TEXT
);
