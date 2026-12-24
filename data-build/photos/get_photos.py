#!/usr/bin/env python3
"""Downloads the photos chosen in picks.json and makes the three sizes the app uses. Run by .github/workflows/photos.yml."""
import io, json, os, sys, time, urllib.parse, urllib.request
from PIL import Image, ImageCms, ImageOps

UA = {"User-Agent": "AtlasDataBuild/1.3 (https://github.com/savir18/ATLAS)"}
HERE = os.path.dirname(os.path.abspath(__file__))
Image.MAX_IMAGE_PIXELS = 400_000_000
# width -> most bytes allowed, highest and lowest quality
SIZES = {3840: (1_050_000, 80, 56), 1920: (380_000, 80, 60), 480: (45_000, 74, 55)}
out = sys.argv[1]
os.makedirs(out, exist_ok=True)


def get(url):
    for i in range(10):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180).read()
        except Exception as e:  # noqa: BLE001
            err = e
            time.sleep(5 * (i + 1))
    raise SystemExit(f"could not download {url}: {err}")


def query(**q):
    for i in range(10):
        d = json.loads(get("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode({"action": "query", "format": "json", "formatversion": 2, "maxlag": 5, **q})))
        if "error" not in d:
            return d
        time.sleep(5 * (i + 1))
    raise SystemExit(str(d["error"]))


def srgb(im):
    icc = im.info.get("icc_profile")
    im = ImageOps.exif_transpose(im)
    if icc:
        try:
            return ImageCms.profileToProfile(im, ImageCms.ImageCmsProfile(io.BytesIO(icc)), ImageCms.createProfile("sRGB"), outputMode="RGB")
        except ImageCms.PyCMSError:
            pass
    return im.convert("RGB")


rows, total = [], 0
for p in json.load(open(os.path.join(HERE, "picks.json"), encoding="utf-8")):
    ii = query(titles=p["file"], prop="imageinfo", iiprop="url|size", iiurlwidth=3840)["query"]["pages"][0]["imageinfo"][0]
    time.sleep(1.5)
    im = srgb(Image.open(io.BytesIO(get(ii["url"] if ii["width"] <= 3840 else ii["thumburl"]))))
    if im.width < 3800:
        raise SystemExit(f"{p['name']}: only {im.width} pixels wide")
    sizes = []
    for width, (limit, hi, lo) in SIZES.items():
        s = im if im.width == width else im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
        for q in range(hi, lo - 1, -4):
            b = io.BytesIO()
            s.save(b, "WEBP", quality=q, method=4)
            if b.tell() <= limit:
                break
        open(f"{out}/{p['id']}-{width}.webp", "wb").write(b.getvalue())
        sizes.append(b.tell())
        total += b.tell()
        if width == 3840:
            size = s.size
    rows.append({k: p[k] for k in ("id", "name", "iso2", "lat", "lon", "author", "licence", "licence_url", "page")} | {"w": size[0], "h": size[1]})
    print(len(rows), p["name"], [n // 1000 for n in sizes], "kB", flush=True)
json.dump(rows, open(f"{out}/photos.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print(len(rows), "photos,", total // 10**6, "MB")
