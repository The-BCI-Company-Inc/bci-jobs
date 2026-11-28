CREATE TABLE visits (
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  country TEXT NOT NULL,
  client TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, kind, country, client)
);
