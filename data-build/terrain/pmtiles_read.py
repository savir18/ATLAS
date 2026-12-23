"""Minimal PMTiles v3 reader."""
import gzip, os, struct


class Reader:
    def __init__(self, path):
        self.fd = os.open(path, os.O_RDONLY)
        h = os.pread(self.fd, 127, 0)
        assert h[:7] == b"PMTiles" and h[7] == 3, path
        self.root, self.root_len, self.meta, self.meta_len, self.leaves, _, self.data, _ = struct.unpack_from("<8Q", h, 8)
        self.tile_compression, self.tile_type, self.min_zoom, self.max_zoom = h[98], h[99], h[100], h[101]
        self.bounds = [v / 1e7 for v in struct.unpack_from("<4i", h, 102)]

    def metadata(self):
        return gzip.decompress(os.pread(self.fd, self.meta_len, self.meta))

    def _directory(self, off, length):
        b = gzip.decompress(os.pread(self.fd, length, off))
        p = 0

        def varint():
            nonlocal p
            shift = r = 0
            while True:
                c = b[p]
                p += 1
                r |= (c & 127) << shift
                shift += 7
                if c < 128:
                    return r
        n = varint()
        ids, last = [], 0
        for _ in range(n):
            last += varint()
            ids.append(last)
        runs = [varint() for _ in range(n)]
        lens = [varint() for _ in range(n)]
        offs = []
        for i in range(n):
            v = varint()
            offs.append(offs[-1] + lens[i - 1] if v == 0 and i else v - 1)
        return zip(ids, runs, lens, offs)

    def entries(self, below, off=None, length=None):
        """(tile id, bytes) for every tile with an id under `below`, in order."""
        for tid, run, ln, o in self._directory(self.root if off is None else off, length or self.root_len):
            if tid >= below:
                return
            if run == 0:
                yield from self.entries(below, self.leaves + o, ln)
            else:
                data = os.pread(self.fd, ln, self.data + o)
                for k in range(run):
                    if tid + k < below:
                        yield tid + k, data


def id_to_zxy(t):
    z, acc = 0, 0
    while acc + 4 ** z <= t:
        acc += 4 ** z
        z += 1
    t -= acc
    x = y = 0
    s = 1
    while s < 1 << z:
        rx = 1 & (t // 2)
        ry = 1 & (t ^ rx)
        if ry == 0:
            if rx == 1:
                x, y = s - 1 - x, s - 1 - y
            x, y = y, x
        x += s * rx
        y += s * ry
        t //= 4
        s *= 2
    return z, x, y
