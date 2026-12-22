//! Minimal PMTiles v3 reader: local file, no network, no async.

use flate2::read::GzDecoder;
use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::Mutex;

#[derive(Debug, Clone, serde::Serialize)]
pub struct Header {
    pub root_offset: u64,
    pub root_length: u64,
    pub metadata_offset: u64,
    pub metadata_length: u64,
    pub leaf_offset: u64,
    pub leaf_length: u64,
    pub data_offset: u64,
    pub data_length: u64,
    pub internal_compression: u8,
    pub tile_compression: u8,
    pub tile_type: u8,
    pub min_zoom: u8,
    pub max_zoom: u8,
    pub bounds: [f64; 4],
    pub center_zoom: u8,
    pub center: [f64; 2],
}

#[derive(Debug, Clone, Copy)]
struct Entry {
    tile_id: u64,
    offset: u64,
    length: u32,
    run_length: u32,
}

pub struct Archive {
    file: Mutex<File>,
    pub header: Header,
    root: Vec<Entry>,
    leaves: Mutex<HashMap<(u64, u64), Vec<Entry>>>,
}

pub fn zxy_to_tile_id(z: u8, x: u32, y: u32) -> u64 {
    if z == 0 {
        return 0;
    }
    let acc: u64 = ((1u64 << (2 * z as u64)) - 1) / 3;
    let n: u64 = 1 << z;
    let (mut tx, mut ty) = (x as u64, y as u64);
    let mut d: u64 = 0;
    let mut s: u64 = n / 2;
    while s > 0 {
        let rx: u64 = if tx & s > 0 { 1 } else { 0 };
        let ry: u64 = if ty & s > 0 { 1 } else { 0 };
        d += s * s * ((3 * rx) ^ ry);
        if ry == 0 {
            if rx == 1 {
                tx = n - 1 - tx;
                ty = n - 1 - ty;
            }
            std::mem::swap(&mut tx, &mut ty);
        }
        s /= 2;
    }
    acc + d
}

fn read_varint(buf: &[u8], pos: &mut usize) -> std::io::Result<u64> {
    let mut result: u64 = 0;
    let mut shift = 0;
    loop {
        let b = *buf.get(*pos).ok_or_else(|| err("truncated varint"))?;
        *pos += 1;
        result |= ((b & 0x7f) as u64) << shift;
        if b & 0x80 == 0 {
            return Ok(result);
        }
        shift += 7;
        if shift > 63 {
            return Err(err("varint too long"));
        }
    }
}

fn err(m: &str) -> std::io::Error {
    std::io::Error::new(std::io::ErrorKind::InvalidData, m.to_string())
}

const MAX_UNPACKED: u64 = 256 << 20;

fn decompress(data: Vec<u8>, compression: u8) -> std::io::Result<Vec<u8>> {
    match compression {
        0 | 1 => Ok(data),
        2 => {
            let mut out = Vec::with_capacity(data.len() * 3);
            // Tiles and directories are far below this; it only stops a decompression bomb.
            GzDecoder::new(&data[..]).take(MAX_UNPACKED + 1).read_to_end(&mut out)?;
            if out.len() as u64 > MAX_UNPACKED {
                return Err(err("compressed block is too large"));
            }
            Ok(out)
        }
        _ => Err(err("unsupported compression (only none and gzip)")),
    }
}

fn parse_directory(raw: &[u8]) -> std::io::Result<Vec<Entry>> {
    let mut pos = 0;
    let n = read_varint(raw, &mut pos)? as usize;
    // Every entry takes at least four bytes, so a larger count is nonsense.
    if n > raw.len() / 4 {
        return Err(err("damaged tile directory"));
    }
    let mut entries = vec![Entry { tile_id: 0, offset: 0, length: 0, run_length: 0 }; n];
    let mut last = 0u64;
    for e in entries.iter_mut() {
        last = last.checked_add(read_varint(raw, &mut pos)?).ok_or_else(|| err("damaged tile directory"))?;
        e.tile_id = last;
    }
    for e in entries.iter_mut() {
        e.run_length = read_varint(raw, &mut pos)? as u32;
    }
    for e in entries.iter_mut() {
        e.length = read_varint(raw, &mut pos)? as u32;
    }
    for i in 0..n {
        let v = read_varint(raw, &mut pos)?;
        entries[i].offset = if v == 0 && i > 0 {
            entries[i - 1].offset.saturating_add(entries[i - 1].length as u64)
        } else {
            v.saturating_sub(1)
        };
    }
    Ok(entries)
}

fn find(entries: &[Entry], tile_id: u64) -> Option<Entry> {
    let idx = entries.partition_point(|e| e.tile_id <= tile_id);
    if idx == 0 {
        return None;
    }
    let e = entries[idx - 1];
    if e.run_length == 0 || tile_id < e.tile_id.saturating_add(e.run_length as u64) {
        Some(e)
    } else {
        None
    }
}

fn u64_at(b: &[u8], o: usize) -> u64 {
    u64::from_le_bytes(b[o..o + 8].try_into().unwrap())
}
fn i32_at(b: &[u8], o: usize) -> i32 {
    i32::from_le_bytes(b[o..o + 4].try_into().unwrap())
}

impl Archive {
    pub fn open(path: &Path) -> std::io::Result<Archive> {
        let mut f = File::open(path)?;
        let mut h = [0u8; 127];
        f.read_exact(&mut h)?;
        if &h[0..7] != b"PMTiles" || h[7] != 3 {
            return Err(err("not a PMTiles v3 archive"));
        }
        let header = Header {
            root_offset: u64_at(&h, 8),
            root_length: u64_at(&h, 16),
            metadata_offset: u64_at(&h, 24),
            metadata_length: u64_at(&h, 32),
            leaf_offset: u64_at(&h, 40),
            leaf_length: u64_at(&h, 48),
            data_offset: u64_at(&h, 56),
            data_length: u64_at(&h, 64),
            internal_compression: h[97],
            tile_compression: h[98],
            tile_type: h[99],
            min_zoom: h[100],
            max_zoom: h[101],
            bounds: [
                i32_at(&h, 102) as f64 / 1e7,
                i32_at(&h, 106) as f64 / 1e7,
                i32_at(&h, 110) as f64 / 1e7,
                i32_at(&h, 114) as f64 / 1e7,
            ],
            center_zoom: h[118],
            center: [i32_at(&h, 119) as f64 / 1e7, i32_at(&h, 123) as f64 / 1e7],
        };
        let raw = read_at(&mut f, header.root_offset, header.root_length)?;
        let root = parse_directory(&decompress(raw, header.internal_compression)?)?;
        Ok(Archive { file: Mutex::new(f), header, root, leaves: Mutex::new(HashMap::new()) })
    }

    pub fn metadata(&self) -> std::io::Result<String> {
        let mut f = self.file.lock().unwrap();
        let raw = read_at(&mut f, self.header.metadata_offset, self.header.metadata_length)?;
        Ok(String::from_utf8_lossy(&decompress(raw, self.header.internal_compression)?).into_owned())
    }

    /// Decompressed tile bytes, or None when the archive has no such tile.
    pub fn tile(&self, z: u8, x: u32, y: u32) -> std::io::Result<Option<Vec<u8>>> {
        if z < self.header.min_zoom || z > self.header.max_zoom || z > 30 || x >> z != 0 || y >> z != 0 {
            return Ok(None);
        }
        let id = zxy_to_tile_id(z, x, y);
        let mut dir_entries = self.root.clone();
        for _depth in 0..4 {
            let Some(e) = find(&dir_entries, id) else { return Ok(None) };
            if e.run_length > 0 {
                let mut f = self.file.lock().unwrap();
                let raw = read_at(&mut f, self.header.data_offset.saturating_add(e.offset), e.length as u64)?;
                return Ok(Some(decompress(raw, self.header.tile_compression)?));
            }
            let key = (e.offset, e.length as u64);
            let cached = self.leaves.lock().unwrap().get(&key).cloned();
            dir_entries = match cached {
                Some(d) => d,
                None => {
                    let raw = {
                        let mut f = self.file.lock().unwrap();
                        read_at(&mut f, self.header.leaf_offset.saturating_add(e.offset), e.length as u64)?
                    };
                    let d = parse_directory(&decompress(raw, self.header.internal_compression)?)?;
                    let mut cache = self.leaves.lock().unwrap();
                    if cache.len() > 4096 {
                        cache.clear();
                    }
                    cache.insert(key, d.clone());
                    d
                }
            };
        }
        Ok(None)
    }

    pub fn content_type(&self) -> &'static str {
        match self.header.tile_type {
            1 => "application/x-protobuf",
            2 => "image/png",
            3 => "image/jpeg",
            4 => "image/webp",
            5 => "image/avif",
            _ => "application/octet-stream",
        }
    }
}

fn read_at(f: &mut File, offset: u64, len: u64) -> std::io::Result<Vec<u8>> {
    // Never trust a length from the file: a damaged one could ask for terabytes.
    let size = f.metadata()?.len();
    if offset.checked_add(len).map_or(true, |end| end > size) {
        return Err(err("the archive is damaged or incomplete"));
    }
    f.seek(SeekFrom::Start(offset))?;
    let mut buf = vec![0u8; len as usize];
    f.read_exact(&mut buf)?;
    Ok(buf)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn next(seed: &mut u64) -> u64 {
        *seed ^= *seed << 13;
        *seed ^= *seed >> 7;
        *seed ^= *seed << 17;
        *seed
    }

    #[test]
    fn damaged_archives_give_errors_not_crashes() {
        let good = std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures/test-kilimanjaro.pmtiles")).unwrap();
        // Header, root directory and the first tiles; the rest is only pixels.
        let good = &good[..good.len().min(400_000)];
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("x.pmtiles");
        let mut seed = 0x9E3779B97F4A7C15u64;
        let mut opened = 0;
        for _ in 0..600 {
            let mut b = good.to_vec();
            for _ in 0..1 + next(&mut seed) % 6 {
                let at = (if next(&mut seed) % 3 == 0 { next(&mut seed) % b.len() as u64 } else { 8 + next(&mut seed) % 600 }) as usize;
                b[at] = next(&mut seed) as u8;
            }
            if next(&mut seed) % 5 == 0 {
                b.truncate((next(&mut seed) % b.len() as u64) as usize);
            }
            std::fs::write(&p, &b).unwrap();
            if let Ok(a) = Archive::open(&p) {
                opened += 1;
                let _ = a.metadata();
                for (z, x, y) in [(0, 0, 0), (8, 154, 130), (5, 19, 16), (30, 1 << 29, 5), (255, u32::MAX, u32::MAX), (8, 9999, 9999)] {
                    let _ = a.tile(z, x, y);
                }
            }
        }
        assert!(opened > 50, "only {opened} variants opened; the test is not exercising tile reads");
    }

    #[test]
    fn tile_ids_match_spec() {
        assert_eq!(zxy_to_tile_id(0, 0, 0), 0);
        assert_eq!(zxy_to_tile_id(1, 0, 0), 1);
        assert_eq!(zxy_to_tile_id(1, 0, 1), 2);
        assert_eq!(zxy_to_tile_id(1, 1, 1), 3);
        assert_eq!(zxy_to_tile_id(1, 1, 0), 4);
        assert_eq!(zxy_to_tile_id(2, 0, 0), 5);
        // Cross-checked against the reference JavaScript implementation.
        for (z, x, y, id) in include!("../testdata/tileid_fixture.in") {
            assert_eq!(zxy_to_tile_id(z, x, y), id, "z{z} x{x} y{y}");
        }
    }
}

#[cfg(test)]
mod real_archive {
    use super::*;

    /// Runs in CI after the data build; skipped when no basemap is present.
    #[test]
    fn reads_real_basemap_if_present() {
        let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../assets/basemap.pmtiles");
        if !p.exists() {
            eprintln!("no basemap; skipped");
            return;
        }
        let a = Archive::open(&p).expect("open basemap");
        assert_eq!(a.header.tile_type, 1, "vector tiles");
        assert!(a.header.max_zoom >= 6);
        let t = a.tile(0, 0, 0).unwrap().expect("tile 0/0/0");
        assert!(t.len() > 1000, "decompressed MVT");
        // A tile over Delhi at the max zoom must exist.
        let z = a.header.max_zoom;
        let n = 1u32 << z;
        let (lon, lat) = (77.2f64, 28.6f64);
        let x = ((lon + 180.0) / 360.0 * n as f64) as u32;
        let y = ((1.0 - (lat.to_radians().tan() + 1.0 / lat.to_radians().cos()).ln() / std::f64::consts::PI) / 2.0 * n as f64) as u32;
        assert!(a.tile(z, x, y).unwrap().is_some(), "tile over Delhi at z{z}");
        assert!(a.metadata().unwrap().contains("vector_layers"));
    }
}
