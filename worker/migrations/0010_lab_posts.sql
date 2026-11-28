CREATE TABLE lab_posts (
  id TEXT PRIMARY KEY,
  email_hash TEXT NOT NULL,
  domain TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  confirmed_at TEXT,
  ends_on TEXT,
  slug TEXT,
  record TEXT
);

CREATE INDEX lab_posts_by_address ON lab_posts (email_hash, created_at);
CREATE INDEX lab_posts_by_domain ON lab_posts (domain, created_at);
CREATE INDEX lab_posts_by_slug ON lab_posts (slug);
