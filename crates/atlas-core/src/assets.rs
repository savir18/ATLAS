//! Serves everything the map loads (tiles, glyphs, sprites, data files) from
//! the local assets folder. Shared by the Tauri `atlas://` protocol and the
//! development HTTP server, so both behave identically.

use crate::pmtiles::Archive;
use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex};

pub struct Response {
    pub status: u16,
    pub content_type: &'static str,
    pub body: Vec<u8>,
}

impl Response {
    fn ok(content_type: &'static str, body: Vec<u8>) -> Self {
        Response { status: 200, content_type, body }
    }
    fn status(status: u16) -> Self {
        Response { status, content_type: "text/plain", body: Vec::new() }
    }
}

pub struct Assets {
    root: PathBuf,
    packs: Option<PathBuf>,
    archives: Mutex<HashMap<String, Arc<Archive>>>,
    dem: Mutex<Option<Vec<(String, Arc<Archive>)>>>,
}

/// Lon/lat bounds of a web-mercator tile.
pub fn tile_bounds(z: u8, x: u32, y: u32) -> [f64; 4] {
    let n = (1u64 << z) as f64;
    let lon = |x: f64| x / n * 360.0 - 180.0;
    let lat = |y: f64| (std::f64::consts::PI * (1.0 - 2.0 * y / n)).sinh().atan().to_degrees();
    [lon(x as f64), lat(y as f64 + 1.0), lon(x as f64 + 1.0), lat(y as f64)]
}

fn overlaps(a: [f64; 4], b: [f64; 4]) -> bool {
    a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(if b[i] == b'+' { b' ' } else { b[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn safe_join(root: &Path, rel: &str) -> Option<PathBuf> {
    let p = Path::new(rel);
    if p.components().any(|c| !matches!(c, Component::Normal(_))) {
        return None;
    }
    Some(root.join(p))
}

fn mime_for(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "pbf" => "application/x-protobuf",
        "json" | "geojson" => "application/json",
        "png" => "image/png",
        "svg" => "image/svg+xml",
        "webp" => "image/webp",
        "txt" | "md" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

impl Assets {
    pub fn new(root: PathBuf) -> Self {
        Assets { root, packs: None, archives: Mutex::new(HashMap::new()), dem: Mutex::new(None) }
    }

    /// Adds a folder of user-installed terrain packs (`*.pmtiles`).
    pub fn with_packs(mut self, packs: PathBuf) -> Self {
        let _ = std::fs::create_dir_all(&packs);
        self.packs = Some(packs);
        self
    }

    pub fn packs_dir(&self) -> Option<&Path> {
        self.packs.as_deref()
    }

    /// Forget cached terrain sources after a pack is installed or removed.
    pub fn reload_dem(&self) {
        *self.dem.lock().unwrap() = None;
    }

    /// Terrain sources, most detailed first: user packs, then the bundled coarse `terrain.pmtiles`.
    fn dem_sources(&self) -> Vec<(String, Arc<Archive>)> {
        let mut guard = self.dem.lock().unwrap();
        if let Some(v) = guard.as_ref() {
            return v.clone();
        }
        let mut out: Vec<(String, Arc<Archive>)> = Vec::new();
        if let Some(dir) = &self.packs {
            if let Ok(rd) = std::fs::read_dir(dir) {
                for e in rd.flatten() {
                    let p = e.path();
                    if p.extension().and_then(|x| x.to_str()) == Some("pmtiles") {
                        if let Ok(a) = Archive::open(&p) {
                            if matches!(a.header.tile_type, 2 | 4) {
                                out.push((p.file_stem().unwrap().to_string_lossy().to_string(), Arc::new(a)));
                            }
                        }
                    }
                }
            }
        }
        out.sort_by(|a, b| b.1.header.max_zoom.cmp(&a.1.header.max_zoom));
        if let Ok(a) = Archive::open(&self.root.join("terrain.pmtiles")) {
            out.push(("terrain".into(), Arc::new(a)));
        }
        *guard = Some(out.clone());
        out
    }

    pub fn packs_json(&self) -> String {
        let list: Vec<serde_json::Value> = self
            .dem_sources()
            .iter()
            .map(|(name, a)| {
                let path = if name == "terrain" { self.root.join("terrain.pmtiles") } else { self.packs.as_ref().unwrap().join(format!("{name}.pmtiles")) };
                let size = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
                serde_json::json!({ "name": name, "bundled": name == "terrain", "size": size, "header": a.header })
            })
            .collect();
        serde_json::Value::Array(list).to_string()
    }

    fn dem_tile(&self, z: u8, x: u32, y: u32) -> Response {
        let tb = tile_bounds(z, x, y);
        for (_, a) in self.dem_sources() {
            if z < a.header.min_zoom || z > a.header.max_zoom || !overlaps(tb, a.header.bounds) {
                continue;
            }
            if let Ok(Some(b)) = a.tile(z, x, y) {
                return Response::ok(a.content_type(), b);
            }
        }
        Response::status(204)
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    fn archive(&self, name: &str) -> Option<Arc<Archive>> {
        if !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
            return None;
        }
        let mut map = self.archives.lock().unwrap();
        if let Some(a) = map.get(name) {
            return Some(a.clone());
        }
        let path = self.root.join(format!("{name}.pmtiles"));
        let a = Arc::new(Archive::open(&path).ok()?);
        map.insert(name.to_string(), a.clone());
        Some(a)
    }

    /// Lists installed .pmtiles archives with their headers.
    pub fn archives_json(&self) -> String {
        let mut list = Vec::new();
        if let Ok(rd) = std::fs::read_dir(&self.root) {
            for e in rd.flatten() {
                let p = e.path();
                if p.extension().and_then(|x| x.to_str()) == Some("pmtiles") {
                    let name = p.file_stem().unwrap().to_string_lossy().to_string();
                    if let Some(a) = self.archive(&name) {
                        let size = e.metadata().map(|m| m.len()).unwrap_or(0);
                        list.push(serde_json::json!({
                            "name": name, "size": size, "header": a.header,
                            "content_type": a.content_type(),
                        }));
                    }
                }
            }
        }
        list.sort_by(|a, b| a["name"].as_str().cmp(&b["name"].as_str()));
        serde_json::Value::Array(list).to_string()
    }

    /// `path` is the URL path without scheme and host, e.g. `/tiles/basemap/3/4/2`.
    pub fn handle(&self, path: &str) -> Response {
        let path = path.split(['?', '#']).next().unwrap_or("");
        let path = percent_decode(path.trim_start_matches('/'));
        let mut parts = path.splitn(2, '/');
        let kind = parts.next().unwrap_or("");
        let rest = parts.next().unwrap_or("");
        match kind {
            "tiles" => {
                let seg: Vec<&str> = rest.split('/').collect();
                if seg.len() != 4 {
                    return Response::status(400);
                }
                let y = seg[3].split('.').next().unwrap_or("");
                let (Ok(z), Ok(x), Ok(y)) = (seg[1].parse::<u8>(), seg[2].parse::<u32>(), y.parse::<u32>()) else {
                    return Response::status(400);
                };
                let Some(a) = self.archive(seg[0]) else { return Response::status(404) };
                match a.tile(z, x, y) {
                    Ok(Some(b)) => Response::ok(a.content_type(), b),
                    Ok(None) => Response::status(204),
                    Err(_) => Response::status(500),
                }
            }
            "archives" => Response::ok("application/json", self.archives_json().into_bytes()),
            "packs" => Response::ok("application/json", self.packs_json().into_bytes()),
            // "demc" is the same data for the contour builder, which needs a plain 404 where there is none.
            "dem" | "demc" => {
                let seg: Vec<&str> = rest.split('/').collect();
                if seg.len() != 3 {
                    return Response::status(400);
                }
                let y = seg[2].split('.').next().unwrap_or("");
                match (seg[0].parse::<u8>(), seg[1].parse::<u32>(), y.parse::<u32>()) {
                    (Ok(z), Ok(x), Ok(y)) => match self.dem_tile(z, x, y) {
                        r if r.status == 204 && kind == "demc" => Response::status(404),
                        r => r,
                    },
                    _ => Response::status(400),
                }
            }
            "metadata" => match self.archive(rest) {
                Some(a) => match a.metadata() {
                    Ok(m) => Response::ok("application/json", m.into_bytes()),
                    Err(_) => Response::status(500),
                },
                None => Response::status(404),
            },
            "glyphs" | "sprites" | "data" | "flags" | "licenses" | "photos" => {
                let Some(p) = safe_join(&self.root.join(kind), rest) else { return Response::status(400) };
                match std::fs::read(&p) {
                    Ok(b) => Response::ok(mime_for(&p), b),
                    // Missing glyph ranges are normal (unused scripts): answer empty.
                    Err(_) if kind == "glyphs" => Response::status(204),
                    // A build without photos: the photo game stays hidden.
                    Err(_) if kind == "photos" && rest == "photos.json" => Response::ok("application/json", b"[]".to_vec()),
                    Err(_) => Response::status(404),
                }
            }
            _ => Response::status(404),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_path_traversal() {
        let d = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(d.path().join("data")).unwrap();
        std::fs::write(d.path().join("secret.txt"), b"x").unwrap();
        std::fs::write(d.path().join("data/a.json"), b"{}").unwrap();
        let a = Assets::new(d.path().to_path_buf());
        assert_eq!(a.handle("/data/../secret.txt").status, 400);
        assert_eq!(a.handle("/data/%2e%2e/secret.txt").status, 400);
        assert_eq!(a.handle("/data/a.json").status, 200);
        assert!(a.handle("/tiles/../../x/1/1/1").status >= 400);
        assert_eq!(a.handle("/glyphs/Noto%20Sans%20Regular/0-255.pbf").status, 204);
    }

    #[test]
    fn tile_bounds_are_right() {
        let b = tile_bounds(0, 0, 0);
        assert!((b[0] + 180.0).abs() < 1e-9 && (b[2] - 180.0).abs() < 1e-9);
        assert!((b[3] - 85.0511).abs() < 1e-3);
        let k = tile_bounds(10, 731, 427); // around Delhi
        assert!(k[0] < 77.2 && k[2] > 77.0 && k[1] < 28.7 && k[3] > 28.4, "{k:?}");
    }

    #[test]
    fn dem_answers_empty_without_packs() {
        let d = tempfile::tempdir().unwrap();
        let a = Assets::new(d.path().to_path_buf()).with_packs(d.path().join("packs"));
        assert_eq!(a.handle("/dem/3/4/2").status, 204);
        assert_eq!(a.handle("/demc/3/4/2").status, 404);
        assert_eq!(a.handle("/packs").body, b"[]");
    }

    #[test]
    fn decodes_percent_escapes() {
        assert_eq!(percent_decode("Noto%20Sans%20Regular"), "Noto Sans Regular");
        assert_eq!(percent_decode("a%2"), "a%2");
    }
}
