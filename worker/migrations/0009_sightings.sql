CREATE TABLE sightings (
  hidden_id TEXT PRIMARY KEY,
  role_id TEXT NOT NULL,
  organisation_id TEXT NOT NULL,
  apply_url TEXT NOT NULL,
  listed_on TEXT NOT NULL,
  reason TEXT NOT NULL,
  first_seen_at TEXT NOT NULL
);

CREATE INDEX sightings_by_role ON sightings (role_id);
