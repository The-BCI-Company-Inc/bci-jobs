CREATE TABLE shadow_reads (
  day TEXT NOT NULL,
  channel TEXT NOT NULL,
  outcome TEXT NOT NULL,
  status INTEGER NOT NULL,
  bytes INTEGER NOT NULL,
  hash TEXT,
  items_total INTEGER NOT NULL,
  items_kept INTEGER NOT NULL,
  items_new INTEGER NOT NULL,
  PRIMARY KEY (day, channel)
);

CREATE TABLE shadow_items (
  channel TEXT NOT NULL,
  item_key TEXT NOT NULL,
  title TEXT NOT NULL,
  published TEXT,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  PRIMARY KEY (channel, item_key)
);
