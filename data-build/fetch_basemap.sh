#!/usr/bin/env bash
# Cut zoom 0..MAXZOOM out of the newest Protomaps daily build (ODbL, OSM).
# Needs the `pmtiles` CLI (github.com/protomaps/go-pmtiles).
set -euo pipefail
ASSETS="${ASSETS:-../assets}"
MAXZOOM="${MAXZOOM:-8}"
OUT="$ASSETS/basemap.pmtiles"
if [ -n "${PROTOMAPS_BUILD:-}" ]; then
  candidates=("$PROTOMAPS_BUILD")
else
  candidates=()
  for i in $(seq 0 9); do candidates+=("$(date -u -d "-$i day" +%Y%m%d)"); done
fi
for d in "${candidates[@]}"; do
  url="https://build.protomaps.com/$d.pmtiles"
  if curl -sfI "$url" >/dev/null; then
    echo "Using Protomaps build $d"
    pmtiles extract "$url" "$OUT" --maxzoom="$MAXZOOM" --dry-run
    pmtiles extract "$url" "$OUT.tmp" --maxzoom="$MAXZOOM" --download-threads=8
    mv "$OUT.tmp" "$OUT"
    echo "$d" > "$ASSETS/basemap.build"
    ls -la "$OUT"
    exit 0
  fi
done
echo "No Protomaps build found in the last 10 days" >&2
exit 1
