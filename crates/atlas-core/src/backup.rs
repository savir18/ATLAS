//! Backups: rolling automatic copies, optional passphrase encryption, and
//! validated restore into the live database.

use crate::db::{Db, DbError, Result};
use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use std::path::{Path, PathBuf};

const MAGIC: &[u8; 9] = b"ATLASENC1";
const ITER: u32 = 200_000;

fn err<E: std::fmt::Display>(e: E) -> DbError {
    DbError(e.to_string())
}

fn key(pass: &str, salt: &[u8]) -> [u8; 32] {
    let mut k = [0u8; 32];
    pbkdf2::pbkdf2_hmac::<sha2::Sha256>(pass.as_bytes(), salt, ITER, &mut k);
    k
}

pub fn encrypt(plain: &[u8], pass: &str) -> Result<Vec<u8>> {
    let mut salt = [0u8; 16];
    let mut nonce = [0u8; 12];
    getrandom::getrandom(&mut salt).map_err(err)?;
    getrandom::getrandom(&mut nonce).map_err(err)?;
    let cipher = Aes256Gcm::new_from_slice(&key(pass, &salt)).map_err(err)?;
    let ct = cipher.encrypt(Nonce::from_slice(&nonce), plain).map_err(|_| DbError("encryption failed".into()))?;
    let mut out = Vec::with_capacity(MAGIC.len() + 28 + ct.len());
    out.extend_from_slice(MAGIC);
    out.extend_from_slice(&salt);
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&ct);
    Ok(out)
}

pub fn is_encrypted(bytes: &[u8]) -> bool {
    bytes.starts_with(MAGIC)
}

pub fn decrypt(data: &[u8], pass: &str) -> Result<Vec<u8>> {
    if !is_encrypted(data) || data.len() < MAGIC.len() + 28 {
        return Err(DbError("not an encrypted Atlas backup".into()));
    }
    let salt = &data[9..25];
    let nonce = &data[25..37];
    let cipher = Aes256Gcm::new_from_slice(&key(pass, salt)).map_err(err)?;
    cipher.decrypt(Nonce::from_slice(nonce), &data[37..]).map_err(|_| DbError("wrong passphrase, or the file is damaged".into()))
}

fn stamp() -> String {
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    // YYYYMMDD-HHMMSS in UTC without a date crate.
    let days = secs / 86400;
    let (y, m, d) = civil(days as i64);
    let s = secs % 86400;
    format!("{y:04}{m:02}{d:02}-{:02}{:02}{:02}", s / 3600, (s / 60) % 60, s % 60)
}

/// Days since 1970-01-01 to (year, month, day). Howard Hinnant's algorithm.
fn civil(z: i64) -> (i64, u32, u32) {
    let z = z + 719468;
    let era = z.div_euclid(146097);
    let doe = z.rem_euclid(146097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (yoe + era * 400 + if m <= 2 { 1 } else { 0 }, m, d)
}

/// Writes a backup to `target` (encrypted when a passphrase is given).
pub fn backup(db: &Db, target: &Path, pass: Option<&str>) -> Result<PathBuf> {
    match pass.filter(|p| !p.is_empty()) {
        None => db.backup_to(target),
        Some(p) => {
            let tmp = target.with_extension("plain.tmp");
            db.backup_to(&tmp)?;
            let bytes = std::fs::read(&tmp).map_err(err)?;
            let _ = std::fs::remove_file(&tmp);
            let enc = encrypt(&bytes, p)?;
            let part = target.with_extension("part");
            std::fs::write(&part, enc).map_err(err)?;
            std::fs::rename(&part, target).map_err(err)?;
            Ok(target.to_path_buf())
        }
    }
}

/// Automatic backup into `dir`, keeping the newest `keep` automatic copies.
pub fn rolling(db: &Db, dir: &Path, keep: usize, pass: Option<&str>) -> Result<PathBuf> {
    std::fs::create_dir_all(dir).map_err(err)?;
    let ext = if pass.map(|p| !p.is_empty()).unwrap_or(false) { "atlasbak" } else { "sqlite" };
    let target = dir.join(format!("atlas-auto-{}.{ext}", stamp()));
    backup(db, &target, pass)?;
    let mut autos: Vec<PathBuf> = std::fs::read_dir(dir)
        .map_err(err)?
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.file_name().and_then(|n| n.to_str()).map(|n| n.starts_with("atlas-auto-")).unwrap_or(false))
        .collect();
    autos.sort();
    while autos.len() > keep.max(1) {
        let old = autos.remove(0);
        let _ = std::fs::remove_file(old);
    }
    Ok(target)
}

/// Newest automatic backup time as "YYYYMMDD-HHMMSS", if any.
pub fn last_auto(dir: &Path) -> Option<String> {
    let mut names: Vec<String> = std::fs::read_dir(dir).ok()?.flatten().filter_map(|e| e.file_name().to_str().map(|s| s.to_string())).filter(|n| n.starts_with("atlas-auto-")).collect();
    names.sort();
    names.pop().map(|n| n.trim_start_matches("atlas-auto-").chars().take(15).collect())
}

/// Checks a backup before anything is replaced: readable SQLite, an Atlas
/// schema, and not newer than this app. Decrypts to a temp file when needed.
pub fn prepare_restore(src: &Path, pass: Option<&str>, scratch: &Path) -> Result<PathBuf> {
    let bytes = std::fs::read(src).map_err(err)?;
    let plain_path = scratch.join("restore-check.sqlite");
    if is_encrypted(&bytes) {
        let p = pass.ok_or_else(|| DbError("this backup is encrypted: enter its passphrase".into()))?;
        std::fs::write(&plain_path, decrypt(&bytes, p)?).map_err(err)?;
    } else {
        std::fs::write(&plain_path, &bytes).map_err(err)?;
    }
    let c = rusqlite::Connection::open_with_flags(&plain_path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|_| DbError("not a database file".into()))?;
    let ok: std::result::Result<i64, _> = c.query_row("SELECT COALESCE(MAX(version),0) FROM schema_migrations", [], |r| r.get(0));
    let v = ok.map_err(|_| DbError("this is not an Atlas database".into()))?;
    let latest = crate::db::MIGRATIONS.iter().map(|m| m.version).max().unwrap_or(0);
    if v > latest {
        return Err(DbError("this backup comes from a newer version of Atlas".into()));
    }
    let integrity: String = c.query_row("PRAGMA integrity_check", [], |r| r.get(0)).map_err(err)?;
    if integrity != "ok" {
        return Err(DbError(format!("the backup is damaged: {integrity}")));
    }
    let places: i64 = c.query_row("SELECT count(*) FROM places", [], |r| r.get(0)).map_err(err)?;
    let _ = places;
    Ok(plain_path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn damaged_or_foreign_backups_are_refused_and_change_nothing() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("a.sqlite");
        let db = Db::open(&p, None, &d.path().join("b")).unwrap();
        db.execute("INSERT INTO places(id,type,name,created_at,updated_at) VALUES ('p','town','Goa','t','t')", &[]).unwrap();
        let sealed = encrypt(&std::fs::read(backup(&db, &d.path().join("plain.sqlite"), None).unwrap()).unwrap(), "pw").unwrap();
        // One flipped byte anywhere must be noticed.
        for at in [9usize, 25, 37, sealed.len() / 2, sealed.len() - 1] {
            let mut b = sealed.clone();
            b[at] ^= 1;
            assert!(decrypt(&b, "pw").is_err(), "flip at {at} went unnoticed");
        }
        for cut in [0usize, 5, 9, 36, 37, 60, sealed.len() - 1] {
            assert!(decrypt(&sealed[..cut], "pw").is_err());
        }
        for (name, bytes) in [("empty", vec![]), ("text", b"hello".to_vec()), ("half", std::fs::read(d.path().join("plain.sqlite")).unwrap()[..5000].to_vec())] {
            let f = d.path().join(name);
            std::fs::write(&f, bytes).unwrap();
            assert!(prepare_restore(&f, None, d.path()).is_err(), "{name} was accepted");
        }
        // A valid database that is not Atlas data.
        let other = d.path().join("other.sqlite");
        rusqlite::Connection::open(&other).unwrap().execute_batch("CREATE TABLE t(x)").unwrap();
        assert!(prepare_restore(&other, None, d.path()).is_err());
        assert_eq!(db.select("SELECT name FROM places", &[]).unwrap().len(), 1);
    }

    #[test]
    fn encryption_round_trips_and_rejects_wrong_passphrase() {
        let data = b"hello atlas".repeat(100);
        let enc = encrypt(&data, "correct horse").unwrap();
        assert!(is_encrypted(&enc));
        assert_eq!(decrypt(&enc, "correct horse").unwrap(), data);
        assert!(decrypt(&enc, "wrong").unwrap_err().0.contains("wrong passphrase"));
    }

    #[test]
    fn rolling_keeps_the_newest_n_and_restore_validates() {
        let d = tempfile::tempdir().unwrap();
        let db = Db::open(&d.path().join("a.sqlite"), None, &d.path().join("b")).unwrap();
        db.execute("INSERT INTO places(id,type,name,created_at,updated_at) VALUES ('p','town','Kochi','x','x')", &[]).unwrap();
        let dir = d.path().join("auto");
        for i in 0..4 {
            std::fs::write(dir.join(format!("atlas-auto-2020010{i}-000000.sqlite")), b"x").or_else(|_| {
                std::fs::create_dir_all(&dir).unwrap();
                std::fs::write(dir.join(format!("atlas-auto-2020010{i}-000000.sqlite")), b"x")
            }).unwrap();
        }
        let newest = rolling(&db, &dir, 3, None).unwrap();
        let n = std::fs::read_dir(&dir).unwrap().count();
        assert_eq!(n, 3);
        assert!(newest.exists());
        assert!(last_auto(&dir).unwrap().len() == 15);
        // Encrypted backup restores into a fresh database.
        let enc = d.path().join("x.atlasbak");
        backup(&db, &enc, Some("pw")).unwrap();
        assert!(prepare_restore(&enc, None, d.path()).unwrap_err().0.contains("encrypted"));
        let plain = prepare_restore(&enc, Some("pw"), d.path()).unwrap();
        let db2 = Db::open(&d.path().join("c.sqlite"), None, &d.path().join("b2")).unwrap();
        db2.restore_from(&plain).unwrap();
        assert_eq!(db2.select("SELECT name FROM places", &[]).unwrap()[0]["name"], json!("Kochi"));
        // Junk is refused before anything is replaced.
        let junk = d.path().join("junk.sqlite");
        std::fs::write(&junk, b"nope").unwrap();
        assert!(prepare_restore(&junk, None, d.path()).is_err());
    }

    #[test]
    fn civil_dates() {
        assert_eq!(civil(0), (1970, 1, 1));
        assert_eq!(civil(20_809), (2026, 12, 22));
        assert_eq!(civil(11_016), (2000, 2, 29));
    }
}
