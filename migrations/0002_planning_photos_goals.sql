-- Schema version 2: packing lists, trip budgets, photos, yearly goals, best months.
-- Never edit this file after release. Add 0003_... instead.

-- Comma-separated month numbers chosen by the user, e.g. "4,5,10".
ALTER TABLE places ADD COLUMN best_months TEXT;

CREATE TABLE trip_items (
  id         TEXT PRIMARY KEY,
  trip_id    TEXT NOT NULL REFERENCES trips(id),
  category   TEXT NOT NULL,
  name       TEXT NOT NULL,
  qty        INTEGER NOT NULL DEFAULT 1 CHECK (qty >= 1),
  packed     INTEGER NOT NULL DEFAULT 0 CHECK (packed IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX trip_items_trip ON trip_items(trip_id) WHERE deleted_at IS NULL;

-- Rates are typed in by the user: how much one unit of `currency` is worth in the trip's base currency.
CREATE TABLE trip_budgets (
  trip_id       TEXT PRIMARY KEY REFERENCES trips(id),
  base_currency TEXT NOT NULL,
  planned       REAL CHECK (planned >= 0),
  rates_json    TEXT NOT NULL DEFAULT '{}',
  updated_at    TEXT NOT NULL
);
CREATE TABLE trip_expenses (
  id         TEXT PRIMARY KEY,
  trip_id    TEXT NOT NULL REFERENCES trips(id),
  date       TEXT,
  category   TEXT NOT NULL CHECK (category IN ('transport','stay','food','activities','shopping','fees','other')),
  amount     REAL NOT NULL CHECK (amount >= 0),
  currency   TEXT NOT NULL,
  note       TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX trip_expenses_trip ON trip_expenses(trip_id) WHERE deleted_at IS NULL;

-- Only a small preview is stored; the original photo is never copied or changed.
CREATE TABLE photos (
  id         TEXT PRIMARY KEY,
  place_id   TEXT NOT NULL REFERENCES places(id),
  visit_id   TEXT REFERENCES visits(id),
  file_name  TEXT NOT NULL,
  taken_at   TEXT,
  lat        REAL,
  lon        REAL,
  caption    TEXT,
  thumb      TEXT NOT NULL,
  sha256     TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX photos_place ON photos(place_id) WHERE deleted_at IS NULL;
CREATE INDEX photos_sha ON photos(sha256);

CREATE TABLE goals (
  id         TEXT PRIMARY KEY,
  year       INTEGER NOT NULL,
  metric     TEXT NOT NULL CHECK (metric IN ('newCountries','newRegions','newPlaces','visits','daysAway','trekKm','ascentM','peaks')),
  target     REAL NOT NULL CHECK (target > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (year, metric)
);
