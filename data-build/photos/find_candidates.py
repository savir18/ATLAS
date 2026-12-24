#!/usr/bin/env python3
"""Finds openly licensed, high-resolution photo candidates on Wikimedia Commons for the photo game.
Writes candidates.json and numbered contact sheets for a person to choose from. Run by .github/workflows/photos.yml."""
import html, io, json, os, re, sys, time, urllib.parse, urllib.request
from PIL import Image, ImageDraw

UA = {"User-Agent": "AtlasDataBuild/1.3 (https://github.com/savir18/ATLAS)"}
OK = re.compile(r"^(cc0|public domain|pd\b|cc[ -]by([ -]sa)?[ -]\d)", re.I)
out = sys.argv[1]
os.makedirs(out, exist_ok=True)


def get(url, raw=False):
    for i in range(9):
        try:
            b = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read()
            if raw:
                return b
            d = json.loads(b)
            if "error" in d:  # a busy server answers "maxlag" with status 200
                raise RuntimeError(str(d["error"])[:120])
            return d
        except Exception as e:  # noqa: BLE001
            err = e
            time.sleep(4 * (i + 1))
    print("  gave up:", err, url[:120])
    return None


def api(host, **q):
    time.sleep(0.15)
    return get(f"https://{host}/w/api.php?" + urllib.parse.urlencode({"format": "json", "formatversion": 2, "maxlag": 5, **q})) or {}


text = lambda s: re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s or ""))).strip()
IMG = {"prop": "imageinfo", "iiprop": "size|url|mime|extmetadata", "iiurlwidth": 500, "iiextmetadatafilter": "LicenseShortName|LicenseUrl|Artist|Credit|Assessments|ImageDescription|DateTimeOriginal"}


def usable(p, bonus):
    ii = (p.get("imageinfo") or [None])[0]
    if not ii or ii.get("mime") != "image/jpeg":
        return None
    m = {k: v.get("value", "") for k, v in ii.get("extmetadata", {}).items()}
    w, h, lic = ii["width"], ii["height"], text(m.get("LicenseShortName"))
    if w < 3840 or not 1.25 <= w / h <= 2.4 or not OK.match(lic):
        return None
    a = m.get("Assessments", "")
    score = bonus + (3 if "featured" in a or "potd" in a else 0) + (2 if "quality" in a else 0)
    return {"file": p["title"], "w": w, "h": h, "licence": lic, "licence_url": m.get("LicenseUrl", ""), "author": text(m.get("Artist"))[:120], "page": ii["descriptionurl"], "thumb": ii["thumburl"], "score": score, "about": text(m.get("ImageDescription"))[:160]}


names = [l.strip() for l in open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "landmarks.txt"), encoding="utf-8") if l.strip()]
if len(sys.argv) > 2:  # only these
    names = [l.strip() for l in open(sys.argv[2], encoding="utf-8") if l.strip()]
found = []
for n, name in enumerate(names):
    d = api("en.wikipedia.org", action="query", titles=name, redirects=1, prop="coordinates|pageimages", piprop="name", colimit=1)
    page = ((d.get("query") or {}).get("pages") or [{}])[0]
    c = (page.get("coordinates") or [None])[0]
    rec = {"name": name, "title": page.get("title"), "lat": c and c["lat"], "lon": c and c["lon"], "photos": []}
    pool = {}
    short = re.sub(r" ?\(.*?\)|,.*", "", name)
    for cat, bonus in (("Featured pictures on Wikimedia Commons", 1), ("Quality images", 0)):
        r = api("commons.wikimedia.org", action="query", generator="search", gsrnamespace=6, gsrlimit=12, gsrsearch=f'"{short}" incategory:"{cat}"', **IMG)
        for p in (r.get("query") or {}).get("pages") or []:
            u = usable(p, bonus - p.get("index", 0) * 0.05)
            if u and u["file"] not in pool:
                pool[u["file"]] = u
    if page.get("pageimage"):
        r = api("commons.wikimedia.org", action="query", titles="File:" + page["pageimage"], **IMG)
        for p in (r.get("query") or {}).get("pages") or []:
            u = usable(p, 2.5)
            if u:
                pool[u["file"]] = u
    if len(pool) < 6:
        r = api("commons.wikimedia.org", action="query", generator="search", gsrnamespace=6, gsrlimit=20, gsrsearch=f'"{short}" filew:>3839 filemime:jpeg', **IMG)
        for p in (r.get("query") or {}).get("pages") or []:
            u = usable(p, -p.get("index", 0) * 0.05)
            if u and u["file"] not in pool:
                pool[u["file"]] = u
    rec["photos"] = sorted(pool.values(), key=lambda u: -u["score"])[:6]
    found.append(rec)
    print(n, name, rec["lat"], len(rec["photos"]), flush=True)
json.dump(found, open(f"{out}/candidates.json", "w"), ensure_ascii=False, indent=1)

# Contact sheets: 7 landmarks a page, up to 6 photos each.
W, H, ROWS = 300, 200, 7
for s in range(0, len(found), ROWS):
    sheet = Image.new("RGB", (6 * W, ROWS * (H + 22)), "white")
    dr = ImageDraw.Draw(sheet)
    for r, rec in enumerate(found[s:s + ROWS]):
        y = r * (H + 22)
        dr.text((4, y + 5), f"#{s + r}  {rec['name']}".encode("latin-1", "replace").decode("latin-1"), fill="black")
        for k, ph in enumerate(rec["photos"]):
            time.sleep(0.1)
            b = get(ph["thumb"], raw=True)
            if not b:
                continue
            im = Image.open(io.BytesIO(b)).convert("RGB")
            im.thumbnail((W - 4, H - 4))
            sheet.paste(im, (k * W + 2, y + 20))
            dr.text((k * W + 6, y + 24), str(k), fill="yellow", stroke_width=2, stroke_fill="black")
    sheet.save(f"{out}/sheet-{s // ROWS:02d}.jpg", quality=82)
