CREATE TABLE seen_postings (
  organisation_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  stamp TEXT NOT NULL,
  seen_on TEXT NOT NULL,
  PRIMARY KEY (organisation_id, source_id, stamp)
);
