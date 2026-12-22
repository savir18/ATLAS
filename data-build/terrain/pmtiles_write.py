"""Minimal PMTiles v3 writer (single root directory), for test fixtures."""
import gzip, json, struct


def zxy_to_id(z, x, y):
    acc = ((1 << (2 * z)) - 1) // 3 if z else 0
    n = 1 << z
    d = 0
    s = n // 2
    tx, ty = x, y
    while s > 0:
        rx = 1 if tx & s else 0
        ry = 1 if ty & s else 0
        d += s * s * ((3 * rx) ^ ry)
        if ry == 0:
            if rx == 1:
                tx, ty = n - 1 - tx, n - 1 - ty
            tx, ty = ty, tx
        s //= 2
    return acc + d


def varint(n):
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def write(path, tiles, tile_type, min_zoom, max_zoom, bounds, metadata):
    """tiles: dict {(z,x,y): bytes}; tile_type 1=mvt 2=png 4=webp."""
    entries = sorted((zxy_to_id(z, x, y), data) for (z, x, y), data in tiles.items())
    data_blob = bytearray()
    dir_entries = []
    for tid, data in entries:
        dir_entries.append((tid, len(data_blob), len(data)))
        data_blob += data
    d = bytearray(varint(len(dir_entries)))
    last = 0
    for tid, _, _ in dir_entries:
        d += varint(tid - last)
        last = tid
    for _ in dir_entries:
        d += varint(1)
    for _, _, ln in dir_entries:
        d += varint(ln)
    prev_end = None
    for off, ln in [(o, l) for _, o, l in dir_entries]:
        d += varint(0 if prev_end == off else off + 1)
        prev_end = off + ln
    root = gzip.compress(bytes(d))
    meta = gzip.compress(json.dumps(metadata).encode())
    root_off = 127
    meta_off = root_off + len(root)
    leaf_off = meta_off + len(meta)
    data_off = leaf_off
    h = bytearray(b"PMTiles") + bytes([3])
    h += struct.pack("<QQQQQQQQQQQ", root_off, len(root), meta_off, len(meta), leaf_off, 0, data_off, len(data_blob), len(entries), len(entries), len(entries))
    h += bytes([1, 2, 1, tile_type, min_zoom, max_zoom])
    h += struct.pack("<iiii", *[round(v * 1e7) for v in bounds])
    cz = min_zoom
    h += bytes([cz]) + struct.pack("<ii", round((bounds[0] + bounds[2]) / 2 * 1e7), round((bounds[1] + bounds[3]) / 2 * 1e7))
    assert len(h) == 127, len(h)
    with open(path, "wb") as f:
        f.write(h + root + meta + data_blob)
