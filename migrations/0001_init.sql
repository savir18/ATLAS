-- Atlas user database, schema version 1.
-- Never edit this file after release. Add 0002_... instead.
-- Derived state (visited, shading, stats) is never stored here.

CREATE TABLE places (
  id                TEXT PRIMARY KEY,
  type              TEXT NOT NULL CHECK (type IN ('country','region','district','town','trek','peak','custom')),
  name              TEXT NOT NULL,
  lat               REAL,
  lon               REAL,
  ref_kind          TEXT CHECK (ref_kind IN ('country','admin1','admin2','city','peak')),
  ref_id            TEXT,
  country_iso2      TEXT,
  admin1_code       TEXT,
  admin2_code       TEXT,
  located_with      TEXT,
  wishlist          INTEGER NOT NULL DEFAULT 0,
  wishlist_added_at TEXT,
  priority          TEXT CHECK (priority IN ('low','med','high')),
  notes             TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  deleted_at        TEXT
);
CREATE INDEX places_country ON places(country_iso2) WHERE deleted_at IS NULL;
CREATE INDEX places_admin1 ON places(admin1_code) WHERE deleted_at IS NULL;
CREATE INDEX places_ref ON places(ref_kind, ref_id);

CREATE TABLE trips (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  start_date TEXT,
  end_date   TEXT,
  date_precision TEXT NOT NULL DEFAULT 'day' CHECK (date_precision IN ('day','month','year','unknown')),
  status     TEXT NOT NULL DEFAULT 'idea' CHECK (status IN ('idea','planned','ongoing','completed')),
  notes      TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE visits (
  id             TEXT PRIMARY KEY,
  place_id       TEXT NOT NULL REFERENCES places(id),
  start_date     TEXT,
  end_date       TEXT,
  date_precision TEXT NOT NULL CHECK (date_precision IN ('day','month','year','unknown')),
  notes          TEXT,
  rating         INTEGER CHECK (rating BETWEEN 1 AND 5),
  trip_id        TEXT REFERENCES trips(id),
  batch_id       TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  deleted_at     TEXT
);
CREATE INDEX visits_place ON visits(place_id) WHERE deleted_at IS NULL;
CREATE INDEX visits_start ON visits(start_date);
CREATE INDEX visits_batch ON visits(batch_id);

CREATE TABLE region_overrides (
  level      TEXT NOT NULL CHECK (level IN ('country','admin1','admin2')),
  code       TEXT NOT NULL,
  state      TEXT NOT NULL CHECK (state IN ('visited','not_visited','wishlist')),
  note       TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (level, code)
);

CREATE TABLE companions (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE TABLE visit_companions (
  visit_id     TEXT NOT NULL REFERENCES visits(id),
  companion_id TEXT NOT NULL REFERENCES companions(id),
  PRIMARY KEY (visit_id, companion_id)
);
CREATE TABLE place_tags (
  place_id TEXT NOT NULL REFERENCES places(id),
  tag      TEXT NOT NULL COLLATE NOCASE,
  PRIMARY KEY (place_id, tag)
);
CREATE TABLE visit_tags (
  visit_id TEXT NOT NULL REFERENCES visits(id),
  tag      TEXT NOT NULL COLLATE NOCASE,
  PRIMARY KEY (visit_id, tag)
);

CREATE TABLE trip_stops (
  id          TEXT PRIMARY KEY,
  trip_id     TEXT NOT NULL REFERENCES trips(id),
  position    INTEGER NOT NULL,
  place_id    TEXT NOT NULL REFERENCES places(id),
  arrive_date TEXT,
  depart_date TEXT,
  notes       TEXT,
  links       TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE INDEX trip_stops_trip ON trip_stops(trip_id, position);

CREATE TABLE trip_legs (
  id           TEXT PRIMARY KEY,
  trip_id      TEXT NOT NULL REFERENCES trips(id),
  from_stop_id TEXT NOT NULL REFERENCES trip_stops(id),
  to_stop_id   TEXT NOT NULL REFERENCES trip_stops(id),
  mode         TEXT NOT NULL DEFAULT 'other' CHECK (mode IN ('flight','train','road','bus','ferry','trek','other')),
  notes        TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  deleted_at   TEXT
);

CREATE TABLE treks (
  id            TEXT PRIMARY KEY,
  place_id      TEXT NOT NULL REFERENCES places(id),
  name          TEXT NOT NULL,
  track_geojson TEXT,
  distance_km   REAL,
  ascent_m      REAL,
  descent_m     REAL,
  min_elev_m    REAL,
  max_elev_m    REAL,
  duration_s    REAL,
  moving_time_s REAL,
  stats_version INTEGER NOT NULL DEFAULT 1,
  difficulty    TEXT,
  start_date    TEXT,
  end_date      TEXT,
  date_precision TEXT NOT NULL DEFAULT 'day' CHECK (date_precision IN ('day','month','year','unknown')),
  weather       TEXT,
  gear          TEXT,
  rating        INTEGER CHECK (rating BETWEEN 1 AND 5),
  notes         TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  deleted_at    TEXT
);
CREATE TABLE trek_files (
  trek_id       TEXT PRIMARY KEY REFERENCES treks(id),
  gpx_gzip      BLOB NOT NULL,
  original_name TEXT,
  sha256        TEXT
);
CREATE TABLE trek_companions (
  trek_id      TEXT NOT NULL REFERENCES treks(id),
  companion_id TEXT NOT NULL REFERENCES companions(id),
  PRIMARY KEY (trek_id, companion_id)
);
CREATE TABLE trek_stops (
  id          TEXT PRIMARY KEY,
  trek_id     TEXT NOT NULL REFERENCES treks(id),
  position    INTEGER NOT NULL,
  name        TEXT,
  lat         REAL,
  lon         REAL,
  elevation_m REAL,
  day_number  INTEGER,
  type        TEXT CHECK (type IN ('camp','pass','summit','village','other')),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);

CREATE TABLE peak_ascents (
  id                 TEXT PRIMARY KEY,
  peak_id            TEXT NOT NULL,
  visit_id           TEXT REFERENCES visits(id),
  trek_id            TEXT REFERENCES treks(id),
  date               TEXT,
  date_precision     TEXT NOT NULL DEFAULT 'day' CHECK (date_precision IN ('day','month','year','unknown')),
  detected_from_gpx  INTEGER NOT NULL DEFAULT 0,
  notes              TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  deleted_at         TEXT
);
CREATE TABLE user_peak_lists (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE TABLE user_peak_list_items (
  list_id  TEXT NOT NULL REFERENCES user_peak_lists(id),
  peak_id  TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (list_id, peak_id)
);

CREATE TABLE achievements_unlocked (
  achievement_id TEXT PRIMARY KEY,
  unlocked_at    TEXT NOT NULL,
  approximate    INTEGER NOT NULL DEFAULT 0,
  context_json   TEXT
);

CREATE TABLE attachments (
  id         TEXT PRIMARY KEY,
  owner_kind TEXT NOT NULL,
  owner_id   TEXT NOT NULL,
  path       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE activity_log (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  at      TEXT NOT NULL,
  kind    TEXT NOT NULL,
  detail  TEXT
);
