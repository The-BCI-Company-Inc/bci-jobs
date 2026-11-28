CREATE TABLE leads (
  id TEXT PRIMARY KEY,
  list TEXT NOT NULL,
  title TEXT NOT NULL,
  posted_on TEXT,
  message_url TEXT NOT NULL,
  link TEXT,
  state TEXT NOT NULL,
  reason TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  role_id TEXT,
  first_seen_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX leads_by_state ON leads (state, first_seen_at);
