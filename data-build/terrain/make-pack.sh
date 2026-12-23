#!/usr/bin/env bash
# Build a terrain pack from Mapterhorn's planet.pmtiles by bounding box.
# Usage: make-pack.sh <name> <min_lon,min_lat,max_lon,max_lat> <maxzoom> [outdir]
# Terrarium encoding, 512 px WebP tiles, as Mapterhorn publishes them.
set -euo pipefail
NAME="$1"; BBOX="$2"; MAXZOOM="$3"; OUT="${4:-../packs}"
SRC="${MAPTERHORN_URL:-https://download.mapterhorn.com/planet.pmtiles}"
mkdir -p "$OUT"
echo "== $NAME ($BBOX, z0-$MAXZOOM)"
pmtiles extract "$SRC" "$OUT/$NAME.pmtiles.tmp" --bbox="$BBOX" --maxzoom="$MAXZOOM" --dry-run
pmtiles extract "$SRC" "$OUT/$NAME.pmtiles.tmp" --bbox="$BBOX" --maxzoom="$MAXZOOM" --download-threads=8
mv "$OUT/$NAME.pmtiles.tmp" "$OUT/$NAME.pmtiles"
ls -la "$OUT/$NAME.pmtiles"
