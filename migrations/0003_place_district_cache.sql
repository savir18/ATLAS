-- Schema version 3: remembers which district each place falls in, so the lookup runs once.
-- A cache only: it is worked out from the coordinates and the reference data, can be emptied
-- at any time, and is not part of exports. Never edit this file after release. Add 0004_... instead.
CREATE TABLE place_district_cache (
  place_id TEXT PRIMARY KEY REFERENCES places(id) ON DELETE CASCADE,
  code     TEXT,
  lat      REAL NOT NULL,
  lon      REAL NOT NULL,
  dataset  TEXT NOT NULL
);
