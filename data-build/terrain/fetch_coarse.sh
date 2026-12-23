#!/usr/bin/env bash
# Coarse world terrain for the base install: zoom 0-5, falling back to 0-4 if over budget.
set -euo pipefail
ASSETS="${ASSETS:-../assets}"
SRC="${MAPTERHORN_URL:-https://download.mapterhorn.com/planet.pmtiles}"
BUDGET=$((150 * 1000 * 1000))
for z in 5 4; do
  pmtiles extract "$SRC" "$ASSETS/terrain.pmtiles.tmp" --maxzoom="$z" --download-threads=8
  size=$(stat -c %s "$ASSETS/terrain.pmtiles.tmp")
  echo "terrain z0-$z: $((size / 1000000)) MB"
  if [ "$size" -le "$BUDGET" ]; then mv "$ASSETS/terrain.pmtiles.tmp" "$ASSETS/terrain.pmtiles"; break; fi
  rm -f "$ASSETS/terrain.pmtiles.tmp"
done
mkdir -p "$ASSETS/licenses"
curl -sfL https://download.mapterhorn.com/attribution.json -o "$ASSETS/licenses/terrain-sources.json"
python3 - "$ASSETS/licenses/terrain-sources.json" "$ASSETS/licenses/TERRAIN.txt" <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
items = data if isinstance(data, list) else data.get("sources", data.get("items", list(data.values()) if isinstance(data, dict) else []))
lines = ["Terrain: Mapterhorn (https://mapterhorn.com), built from these open elevation sources:", ""]
for it in items if isinstance(items, list) else []:
    if isinstance(it, dict):
        lines.append(f"- {it.get('name') or it.get('source') or it.get('id','')}: {it.get('producer','')} ({it.get('license','')})")
open(sys.argv[2], "w").write("\n".join(lines) + "\n")
PY
