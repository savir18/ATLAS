//! Terrain packs: validate and install a user-chosen .pmtiles file, or remove one.

use crate::pmtiles::Archive;
use std::path::{Path, PathBuf};

fn sanitize(name: &str) -> String {
    let s: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c.to_ascii_lowercase() } else { '-' }).collect();
    let s = s.trim_matches('-').to_string();
    if s.is_empty() || s == "terrain" || s == "basemap" { format!("pack-{s}") } else { s }
}

/// Copies a DEM archive into the packs folder after checking it really is one.
pub fn install(src: &Path, packs: &Path) -> Result<PathBuf, String> {
    let a = Archive::open(src).map_err(|e| format!("not a PMTiles archive: {e}"))?;
    if !matches!(a.header.tile_type, 2 | 4) {
        return Err("this archive holds vector tiles, not terrain (expected PNG or WebP elevation tiles)".into());
    }
    let meta = a.metadata().unwrap_or_default();
    if meta.contains("\"vector_layers\"") {
        return Err("this looks like a vector basemap, not terrain".into());
    }
    let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("pack");
    std::fs::create_dir_all(packs).map_err(|e| e.to_string())?;
    let target = packs.join(format!("{}.pmtiles", sanitize(stem)));
    let tmp = target.with_extension("pmtiles.tmp");
    std::fs::copy(src, &tmp).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &target).map_err(|e| e.to_string())?;
    Ok(target)
}

pub fn remove(name: &str, packs: &Path) -> Result<(), String> {
    let n = sanitize(name);
    if n != name {
        return Err("invalid pack name".into());
    }
    std::fs::remove_file(packs.join(format!("{n}.pmtiles"))).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn installs_the_test_dem_and_serves_its_tiles() {
        let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures/test-kilimanjaro.pmtiles");
        let d = tempfile::tempdir().unwrap();
        let packs = d.path().join("packs");
        let p = install(&fixture, &packs).unwrap();
        assert!(p.ends_with("test-kilimanjaro.pmtiles"));
        let a = crate::Assets::new(d.path().to_path_buf()).with_packs(packs.clone());
        // Tile over Kilimanjaro at z8: x=154, y=130.
        let r = a.handle("/dem/8/154/130");
        assert_eq!(r.status, 200);
        assert_eq!(&r.body[1..4], b"PNG");
        assert_eq!(a.handle("/dem/8/10/10").status, 204);
        assert!(a.handle("/packs").body.windows(16).any(|w| w == b"test-kilimanjaro"));
        remove("test-kilimanjaro", &packs).unwrap();
        a.reload_dem();
        assert_eq!(a.handle("/dem/8/154/130").status, 204);
    }

    #[test]
    fn rejects_non_archives_and_bad_names() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("x.pmtiles");
        std::fs::write(&f, b"not pmtiles at all, long enough to read a header................................................................................................").unwrap();
        assert!(install(&f, &d.path().join("packs")).unwrap_err().contains("not a PMTiles"));
        assert!(remove("../etc", d.path()).is_err());
        assert_eq!(sanitize("Himalaya Z9"), "himalaya-z9");
        assert_eq!(sanitize("terrain"), "pack-terrain");
    }
}
