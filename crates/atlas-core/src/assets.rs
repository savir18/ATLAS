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
    archives: Mutex<HashMap<String, Arc<Archive>>>,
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
        Assets { root, archives: Mutex::new(HashMap::new()) }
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
            "metadata" => match self.archive(rest) {
                Some(a) => match a.metadata() {
                    Ok(m) => Response::ok("application/json", m.into_bytes()),
                    Err(_) => Response::status(500),
                },
                None => Response::status(404),
            },
            "glyphs" | "sprites" | "data" | "flags" | "licenses" => {
                let Some(p) = safe_join(&self.root.join(kind), rest) else { return Response::status(400) };
                match std::fs::read(&p) {
                    Ok(b) => Response::ok(mime_for(&p), b),
                    // Missing glyph ranges are normal (unused scripts): answer empty.
                    Err(_) if kind == "glyphs" => Response::status(204),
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
    fn decodes_percent_escapes() {
        assert_eq!(percent_decode("Noto%20Sans%20Regular"), "Noto Sans Regular");
        assert_eq!(percent_decode("a%2"), "a%2");
    }
}
