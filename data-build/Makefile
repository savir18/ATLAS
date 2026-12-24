# Reproducible data build for Atlas. Every source is pinned.
# Usage: make -C data-build all        (needs network; run in CI or locally)
#        make -C data-build size-report

SHELL := /bin/bash
ASSETS ?= ../assets
CACHE  := cache
BUILD  := build
NE_REF ?= v5.1.2
NE_URL := https://raw.githubusercontent.com/nvkelso/natural-earth-vector/$(NE_REF)/geojson
BASEMAPS_ASSETS_REF ?= 028c18f713baecad011301ff7a69acc39bcc2ae7
CITIES ?= cities15000
BASEMAP_MAXZOOM ?= 8
WORLDVIEW ?= iso
PYTHON ?= python3
MAPSHAPER ?= npx --no-install mapshaper

NE_FILES := ne_10m_admin_0_countries ne_10m_admin_0_countries_ind ne_10m_admin_1_states_provinces ne_10m_populated_places_simple ne_10m_geography_regions_elevation_points


# Photos for the photo game: chosen by hand (photos/picks.json), resized by photos.yml, kept as a release file.
PHOTOS_SHA := $(shell cat photos/PIN 2>/dev/null)
photos:
	@mkdir -p $(CACHE) $(ASSETS)/photos
	curl -sfL --retry 3 -o $(CACHE)/photos.zip https://github.com/savir18/ATLAS/releases/download/photos-v1/photos.zip
	echo "$(PHOTOS_SHA)  $(CACHE)/photos.zip" | sha256sum -c -
	unzip -q -o $(CACHE)/photos.zip -d $(ASSETS)/photos

.PHONY: photos climate districts all reference peaks facts borders glyphs basemap terrain packs licenses size-report clean dev

all: reference peaks facts borders climate districts glyphs licenses photos basemap terrain size-report

# Everything except the large basemap download: enough to run the app.
dev: reference peaks facts borders climate glyphs licenses size-report

$(CACHE)/%.geojson:
	@mkdir -p $(CACHE)
	curl -sfL --retry 3 -o $@.tmp $(NE_URL)/$*.geojson && mv $@.tmp $@

$(CACHE)/$(CITIES).txt:
	@mkdir -p $(CACHE)
	curl -sfL --retry 3 -o $(CACHE)/$(CITIES).zip https://download.geonames.org/export/dump/$(CITIES).zip
	cd $(CACHE) && unzip -o -q $(CITIES).zip && rm $(CITIES).zip

CITY_DEP := $(if $(filter ne,$(CITIES)),,$(CACHE)/$(CITIES).txt)

reference: $(addprefix $(CACHE)/,$(addsuffix .geojson,$(NE_FILES))) $(CITY_DEP)
	$(PYTHON) build_reference.py --cache $(CACHE) --out $(ASSETS) --build $(BUILD) \
	  --cities $(if $(filter ne,$(CITIES)),ne,geonames) --worldview $(WORLDVIEW)

PEAKS ?= geonames

$(CACHE)/allCountries.zip:
	@mkdir -p $(CACHE)
	curl -sfL --retry 3 -o $@.tmp https://download.geonames.org/export/dump/allCountries.zip && mv $@.tmp $@

PEAK_DEP := $(if $(filter geonames,$(PEAKS)),$(CACHE)/allCountries.zip,)

# Runs after reference: adds peaks and lists to reference.sqlite.
peaks: reference $(PEAK_DEP)
	$(PYTHON) build_peaks.py --assets $(ASSETS) --cache $(CACHE) $(if $(PEAK_DEP),--geonames $(CACHE)/allCountries.zip,)

TZ_REF ?= 2026f
# The committed snapshot is reviewed; set to 1 to refresh it, then check the diff before committing.
FETCH_WIKIDATA ?= 0

$(CACHE)/zone1970.tab:
	@mkdir -p $(CACHE)
	curl -sfL --retry 3 -o $@.tmp https://raw.githubusercontent.com/eggert/tz/$(TZ_REF)/zone1970.tab && mv $@.tmp $@

# Runs after reference: country facts (CLDR, IANA tz, Natural Earth, Wikidata) and flags.
# Needs `npm ci` first for the CLDR and flag-icons packages.
facts: reference $(CACHE)/zone1970.tab
	$(PYTHON) build_countries.py --assets $(ASSETS) --cache $(CACHE) --build $(BUILD) $(if $(filter 1,$(FETCH_WIKIDATA)),--fetch,)

borders: reference
	@mkdir -p $(ASSETS)/data
	$(MAPSHAPER) $(BUILD)/admin0_full.geojson -simplify 20% weighted keep-shapes -clean \
	  -o $(ASSETS)/data/admin0.geojson precision=0.0001 id-field=fid format=geojson
	$(MAPSHAPER) $(BUILD)/admin1_full.geojson -dissolve2 fid copy-fields=code,iso2,name -simplify 12% weighted keep-shapes -clean \
	  -o $(ASSETS)/data/admin1.geojson precision=0.0001 id-field=fid format=geojson

climate: reference
	gzip -dc snapshots/climate.bin.gz > $(ASSETS)/data/climate.bin

# The district snapshot is too large for this branch; snapshots/PIN names its reviewed commit
# on the data-snapshots branch of this same repository.
SNAPSHOT := $(shell cat snapshots/PIN)
$(CACHE)/snapshot-$(SNAPSHOT)/districts.ndjson.gz:
	@mkdir -p $(@D)
	git cat-file -e $(SNAPSHOT) 2>/dev/null || git fetch -q --depth=1 origin $(SNAPSHOT)
	git -C .. archive $(SNAPSHOT) | tar -x -C $(@D)

districts: peaks facts $(CACHE)/snapshot-$(SNAPSHOT)/districts.ndjson.gz
	node build_districts.mjs $(CACHE)/snapshot-$(SNAPSHOT) $(ASSETS) $(BUILD)
	$(PYTHON) pack_tiles.py $(BUILD)/districts.tiles $(ASSETS)/districts.pmtiles

$(CACHE)/basemaps-assets:
	@mkdir -p $(CACHE)
	git clone -q https://github.com/protomaps/basemaps-assets $@
	git -C $@ checkout -q $(BASEMAPS_ASSETS_REF)

glyphs: $(CACHE)/basemaps-assets
	rm -rf $(ASSETS)/glyphs $(ASSETS)/sprites
	mkdir -p $(ASSETS)/glyphs $(ASSETS)/sprites
	for f in "Noto Sans Regular" "Noto Sans Medium" "Noto Sans Italic" "Noto Sans Devanagari Regular v1"; do \
	  cp -r "$(CACHE)/basemaps-assets/fonts/$$f" $(ASSETS)/glyphs/; done
	cp $(CACHE)/basemaps-assets/sprites/v4/light* $(CACHE)/basemaps-assets/sprites/v4/dark* $(ASSETS)/sprites/

licenses: $(CACHE)/basemaps-assets
	mkdir -p $(ASSETS)/licenses
	cp $(CACHE)/basemaps-assets/fonts/OFL.txt $(ASSETS)/licenses/Noto-Sans-OFL.txt
	cp licenses/*.txt $(ASSETS)/licenses/

basemap:
	ASSETS=$(ASSETS) MAXZOOM=$(BASEMAP_MAXZOOM) ./fetch_basemap.sh

terrain:
	cd terrain && ASSETS=../$(ASSETS) ./fetch_coarse.sh

# Regional packs, published next to the installers (not bundled).
PACKS_OUT ?= ../packs
packs:
	cd terrain && ./make-pack.sh himalaya 72,26,97,37 9 ../$(PACKS_OUT)
	cd terrain && ./make-pack.sh alps 5,43.5,16.5,48.5 10 ../$(PACKS_OUT)
	cd terrain && ./make-pack.sh western-ghats 72.5,8,77.5,21.5 10 ../$(PACKS_OUT)

size-report:
	$(PYTHON) size_report.py --assets $(ASSETS)

clean:
	rm -rf $(BUILD) $(ASSETS)/reference.sqlite $(ASSETS)/data $(ASSETS)/glyphs $(ASSETS)/sprites
