-- Read-only reference data shipped with Atlas. Rebuilt by build_reference.py.
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE countries (
  iso2 TEXT PRIMARY KEY, iso3 TEXT, adm0_a3 TEXT, name TEXT NOT NULL, official_name TEXT,
  continent TEXT, subregion TEXT, region_un TEXT, population INTEGER, area_km2 REAL,
  region_count INTEGER NOT NULL DEFAULT 0, un_member INTEGER NOT NULL, un_observer INTEGER NOT NULL,
  lon REAL, lat REAL, bbox TEXT, wikidata_id TEXT
);

-- Display features of the admin-0 layer; several may share one iso2 (France + Clipperton).
CREATE TABLE country_features (fid INTEGER PRIMARY KEY, iso2 TEXT, adm0_a3 TEXT, name TEXT, type TEXT);
CREATE INDEX country_features_iso2 ON country_features(iso2);

CREATE TABLE admin1 (
  code TEXT PRIMARY KEY, fid INTEGER NOT NULL UNIQUE, iso2 TEXT NOT NULL, name TEXT NOT NULL, local_name TEXT,
  type TEXT, iso_3166_2 TEXT, area_km2 REAL, lon REAL, lat REAL
);
CREATE INDEX admin1_iso2 ON admin1(iso2);

-- Full-detail polygons for point-in-polygon lookups.
CREATE TABLE admin_geom (fid INTEGER PRIMARY KEY, level TEXT NOT NULL, code TEXT NOT NULL, iso2 TEXT, geojson TEXT NOT NULL);
CREATE VIRTUAL TABLE admin_rtree USING rtree(fid, minx, maxx, miny, maxy);

CREATE TABLE cities (
  geonameid INTEGER PRIMARY KEY, name TEXT NOT NULL, ascii_name TEXT, alt_names TEXT,
  country_iso2 TEXT, admin1_code TEXT, lat REAL NOT NULL, lon REAL NOT NULL,
  population INTEGER, elevation INTEGER, timezone TEXT, search_text TEXT NOT NULL
);
CREATE VIRTUAL TABLE cities_fts USING fts5(search_text, content='', tokenize='unicode61 remove_diacritics 2', prefix='2 3 4');
CREATE VIRTUAL TABLE cities_tri USING fts5(search_text, content='', tokenize='trigram');
CREATE VIRTUAL TABLE cities_rtree USING rtree(id, minx, maxx, miny, maxy);
