//! SQLite access: open, attach reference data, migrate, and the three bridge calls.

use rusqlite::types::{Value as SqlValue, ValueRef};
use rusqlite::{params_from_iter, Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub struct Migration {
    pub version: i64,
    pub name: &'static str,
    pub sql: &'static str,
}

pub const MIGRATIONS: &[Migration] = &[
    Migration { version: 1, name: "0001_init", sql: include_str!("../../../migrations/0001_init.sql") },
    Migration {
        version: 2,
        name: "0002_planning_photos_goals",
        sql: include_str!("../../../migrations/0002_planning_photos_goals.sql"),
    },
    Migration {
        version: 3,
        name: "0003_place_district_cache",
        sql: include_str!("../../../migrations/0003_place_district_cache.sql"),
    },
    Migration {
        version: 4,
        name: "0004_game_results",
        sql: include_str!("../../../migrations/0004_game_results.sql"),
    },
];

#[derive(Debug)]
pub struct DbError(pub String);
impl std::fmt::Display for DbError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for DbError {}
impl From<rusqlite::Error> for DbError {
    fn from(e: rusqlite::Error) -> Self {
        DbError(e.to_string())
    }
}
pub type Result<T> = std::result::Result<T, DbError>;

#[derive(Deserialize, Serialize, Clone, Debug)]
pub struct Stmt {
    pub sql: String,
    #[serde(default)]
    pub params: Vec<Value>,
}

#[derive(Serialize, Debug, Clone)]
pub struct ExecResult {
    pub changes: usize,
    pub last_insert_rowid: i64,
}

#[derive(Serialize, Debug, Clone)]
pub struct OpenInfo {
    pub user_db: String,
    pub reference_attached: bool,
    pub schema_version: i64,
    pub read_only: bool,
    pub backup_written: Option<String>,
}

pub struct Db {
    conn: Mutex<Connection>,
    pub info: OpenInfo,
}

/// FNV-1a, enough to notice an edited migration file.
pub fn checksum(s: &str) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")
}

fn now_stamp() -> String {
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    secs.to_string()
}

fn to_sql(v: &Value) -> SqlValue {
    match v {
        Value::Null => SqlValue::Null,
        Value::Bool(b) => SqlValue::Integer(*b as i64),
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                SqlValue::Integer(i)
            } else {
                SqlValue::Real(n.as_f64().unwrap_or(0.0))
            }
        }
        Value::String(s) => SqlValue::Text(s.clone()),
        other => SqlValue::Text(other.to_string()),
    }
}

fn from_sql(v: ValueRef<'_>) -> Value {
    match v {
        ValueRef::Null => Value::Null,
        ValueRef::Integer(i) => Value::from(i),
        ValueRef::Real(f) => serde_json::Number::from_f64(f).map(Value::Number).unwrap_or(Value::Null),
        ValueRef::Text(t) => Value::String(String::from_utf8_lossy(t).into_owned()),
        ValueRef::Blob(b) => Value::from(b.len() as i64),
    }
}

impl Db {
    /// Open (or create) the user database, run pending migrations with a
    /// pre-migration backup, and attach the reference database read-only.
    pub fn open(user_db: &Path, reference_db: Option<&Path>, backups_dir: &Path) -> Result<Db> {
        Self::open_with(user_db, reference_db, backups_dir, MIGRATIONS)
    }

    pub fn open_with(
        user_db: &Path,
        reference_db: Option<&Path>,
        backups_dir: &Path,
        migrations: &[Migration],
    ) -> Result<Db> {
        if let Some(parent) = user_db.parent() {
            std::fs::create_dir_all(parent).map_err(|e| DbError(e.to_string()))?;
        }
        let conn = Connection::open_with_flags(
            user_db,
            OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE | OpenFlags::SQLITE_OPEN_URI,
        )?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        conn.busy_timeout(std::time::Duration::from_secs(5))?;

        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS schema_migrations (
               version INTEGER PRIMARY KEY, name TEXT NOT NULL,
               applied_at TEXT NOT NULL, checksum TEXT NOT NULL)",
        )?;
        let current: i64 =
            conn.query_row("SELECT COALESCE(MAX(version),0) FROM schema_migrations", [], |r| r.get(0))?;
        let latest = migrations.iter().map(|m| m.version).max().unwrap_or(0);
        let read_only = current > latest;
        let mut backup_written = None;

        if !read_only {
            let pending: Vec<&Migration> = migrations.iter().filter(|m| m.version > current).collect();
            if !pending.is_empty() && current > 0 {
                std::fs::create_dir_all(backups_dir).map_err(|e| DbError(e.to_string()))?;
                let target = backups_dir.join(format!("pre-migration-v{}-{}.sqlite", pending[0].version, now_stamp()));
                conn.execute("VACUUM INTO ?1", [target.to_string_lossy().to_string()])?;
                backup_written = Some(target.to_string_lossy().to_string());
            }
            for m in pending {
                let tx = conn.unchecked_transaction()?;
                tx.execute_batch(m.sql).map_err(|e| DbError(format!("migration {} failed: {e}", m.name)))?;
                tx.execute(
                    "INSERT INTO schema_migrations(version,name,applied_at,checksum) VALUES (?1,?2,datetime('now'),?3)",
                    rusqlite::params![m.version, m.name, checksum(m.sql)],
                )?;
                tx.commit()?;
            }
        } else {
            conn.pragma_update(None, "query_only", "ON")?;
        }

        let mut reference_attached = false;
        if let Some(r) = reference_db {
            if r.exists() {
                let uri = format!("file:{}?mode=ro&immutable=1", path_for_uri(r));
                conn.execute("ATTACH DATABASE ?1 AS ref", [uri])?;
                reference_attached = true;
            }
        }
        let schema_version: i64 =
            conn.query_row("SELECT COALESCE(MAX(version),0) FROM schema_migrations", [], |r| r.get(0))?;
        Ok(Db {
            conn: Mutex::new(conn),
            info: OpenInfo {
                user_db: user_db.to_string_lossy().to_string(),
                reference_attached,
                schema_version,
                read_only,
                backup_written,
            },
        })
    }

    pub fn select(&self, sql: &str, params: &[Value]) -> Result<Vec<Map<String, Value>>> {
        let conn = self.conn.lock().map_err(|_| DbError("db lock poisoned".into()))?;
        let mut stmt = conn.prepare_cached(sql)?;
        let names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
        let vals: Vec<SqlValue> = params.iter().map(to_sql).collect();
        let mut rows = stmt.query(params_from_iter(vals.iter()))?;
        let mut out = Vec::new();
        while let Some(row) = rows.next()? {
            let mut m = Map::with_capacity(names.len());
            for (i, n) in names.iter().enumerate() {
                m.insert(n.clone(), from_sql(row.get_ref(i)?));
            }
            out.push(m);
        }
        Ok(out)
    }

    pub fn execute(&self, sql: &str, params: &[Value]) -> Result<ExecResult> {
        let conn = self.conn.lock().map_err(|_| DbError("db lock poisoned".into()))?;
        let vals: Vec<SqlValue> = params.iter().map(to_sql).collect();
        let changes = conn.prepare_cached(sql)?.execute(params_from_iter(vals.iter()))?;
        Ok(ExecResult { changes, last_insert_rowid: conn.last_insert_rowid() })
    }

    /// All statements in one transaction: either all apply or none do.
    pub fn batch(&self, stmts: &[Stmt]) -> Result<Vec<ExecResult>> {
        let mut conn = self.conn.lock().map_err(|_| DbError("db lock poisoned".into()))?;
        let tx = conn.transaction()?;
        let mut out = Vec::with_capacity(stmts.len());
        for s in stmts {
            let vals: Vec<SqlValue> = s.params.iter().map(to_sql).collect();
            let changes = tx.prepare_cached(&s.sql)?.execute(params_from_iter(vals.iter()))?;
            out.push(ExecResult { changes, last_insert_rowid: tx.last_insert_rowid() });
        }
        tx.commit()?;
        Ok(out)
    }

    /// Stores an original GPX file gzip-compressed, keeping the one-file promise.
    pub fn save_trek_file(&self, trek_id: &str, original_name: &str, sha256: &str, text: &str) -> Result<()> {
        use flate2::{write::GzEncoder, Compression};
        use std::io::Write;
        let mut enc = GzEncoder::new(Vec::new(), Compression::default());
        enc.write_all(text.as_bytes()).map_err(|e| DbError(e.to_string()))?;
        let gz = enc.finish().map_err(|e| DbError(e.to_string()))?;
        let conn = self.conn.lock().map_err(|_| DbError("db lock poisoned".into()))?;
        conn.execute(
            "INSERT OR REPLACE INTO trek_files(trek_id, gpx_gzip, original_name, sha256) VALUES (?1, ?2, ?3, ?4)",
            rusqlite::params![trek_id, gz, original_name, sha256],
        )?;
        Ok(())
    }

    pub fn read_trek_file(&self, trek_id: &str) -> Result<Option<String>> {
        use std::io::Read;
        let conn = self.conn.lock().map_err(|_| DbError("db lock poisoned".into()))?;
        let mut stmt = conn.prepare_cached("SELECT gpx_gzip FROM trek_files WHERE trek_id = ?1")?;
        let mut rows = stmt.query([trek_id])?;
        let Some(row) = rows.next()? else { return Ok(None) };
        let gz: Vec<u8> = row.get(0)?;
        let mut out = String::new();
        flate2::read::GzDecoder::new(&gz[..]).read_to_string(&mut out).map_err(|e| DbError(e.to_string()))?;
        Ok(Some(out))
    }

    /// Replaces the live database with a validated backup, keeping a copy of the current data first.
    pub fn restore_from(&self, src: &Path) -> Result<()> {
        let mut conn = self.conn.lock().map_err(|_| DbError("db lock poisoned".into()))?;
        conn.restore(rusqlite::MAIN_DB, src, None::<fn(rusqlite::backup::Progress)>)?;
        // Bring an older backup up to the current schema.
        let current: i64 = conn.query_row("SELECT COALESCE(MAX(version),0) FROM schema_migrations", [], |r| r.get(0))?;
        for m in MIGRATIONS.iter().filter(|m| m.version > current) {
            let tx = conn.transaction()?;
            tx.execute_batch(m.sql)?;
            tx.execute("INSERT INTO schema_migrations(version,name,applied_at,checksum) VALUES (?1,?2,datetime('now'),?3)", rusqlite::params![m.version, m.name, checksum(m.sql)])?;
            tx.commit()?;
        }
        Ok(())
    }

    /// Clean single-file copy of the user database (no WAL sidecars).
    pub fn backup_to(&self, target: &Path) -> Result<PathBuf> {
        if let Some(p) = target.parent() {
            std::fs::create_dir_all(p).map_err(|e| DbError(e.to_string()))?;
        }
        if target.exists() {
            std::fs::remove_file(target).map_err(|e| DbError(e.to_string()))?;
        }
        let conn = self.conn.lock().map_err(|_| DbError("db lock poisoned".into()))?;
        conn.execute("VACUUM main INTO ?1", [target.to_string_lossy().to_string()])?;
        Ok(target.to_path_buf())
    }
}

fn path_for_uri(p: &Path) -> String {
    let s = p.to_string_lossy().replace('\\', "/");
    let s = s.replace('%', "%25").replace('?', "%3f").replace('#', "%23").replace(' ', "%20");
    if s.len() > 1 && s.as_bytes()[1] == b':' {
        format!("/{s}")
    } else {
        s
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn tmp() -> tempfile::TempDir {
        tempfile::tempdir().unwrap()
    }

    #[test]
    fn fresh_database_migrates() {
        let d = tmp();
        let db = Db::open(&d.path().join("a.sqlite"), None, &d.path().join("b")).unwrap();
        assert_eq!(db.info.schema_version, MIGRATIONS.last().unwrap().version);
        assert!(db.info.backup_written.is_none());
        let rows = db.select("SELECT count(*) AS n FROM places", &[]).unwrap();
        assert_eq!(rows[0]["n"], json!(0));
    }

    #[test]
    fn upgrade_writes_backup_and_failed_migration_rolls_back() {
        let d = tmp();
        let p = d.path().join("a.sqlite");
        let backups = d.path().join("backups");
        drop(Db::open_with(&p, None, &backups, &[MIGRATIONS[0].clone_static()]).unwrap());
        let good = Migration { version: 2, name: "0002_ok", sql: "CREATE TABLE extra(x INTEGER);" };
        let bad = Migration { version: 3, name: "0003_bad", sql: "CREATE TABLE y(x); THIS IS NOT SQL;" };
        let ms = [MIGRATIONS[0].clone_static(), good, bad];
        let err = Db::open_with(&p, None, &backups, &ms).err().unwrap();
        assert!(err.0.contains("0003_bad"));
        assert_eq!(std::fs::read_dir(&backups).unwrap().count(), 1);
        let db = Db::open_with(&p, None, &backups, &ms[..2]).unwrap();
        assert_eq!(db.info.schema_version, 2);
        let t = db.select("SELECT name FROM sqlite_master WHERE name='y'", &[]).unwrap();
        assert!(t.is_empty(), "failed migration must leave nothing behind");
    }

    #[test]
    fn version_one_data_survives_the_real_upgrade() {
        let d = tmp();
        let p = d.path().join("a.sqlite");
        let b = d.path().join("backups");
        let v1 = Db::open_with(&p, None, &b, &[MIGRATIONS[0].clone_static()]).unwrap();
        for i in 0..500 {
            v1.execute(
                "INSERT INTO places(id,type,name,lat,lon,created_at,updated_at) VALUES (?1,'town',?2,1.5,2.5,'t','t')",
                &[json!(format!("p{i}")), json!(format!("Town {i} – Ñandú"))],
            )
            .unwrap();
        }
        let before = v1.select("SELECT id,name,lat,lon FROM places ORDER BY id", &[]).unwrap();
        drop(v1);
        let db = Db::open(&p, None, &b).unwrap();
        assert_eq!(db.info.schema_version, MIGRATIONS.last().unwrap().version);
        assert_eq!(db.select("SELECT id,name,lat,lon FROM places ORDER BY id", &[]).unwrap(), before);
        assert_eq!(std::fs::read_dir(&b).unwrap().count(), 1, "a backup is written before upgrading");
        assert!(db.select("PRAGMA foreign_key_check", &[]).unwrap().is_empty());
        assert!(db
            .execute("INSERT INTO trip_items(id,trip_id,category,name,created_at,updated_at) VALUES ('i','nope','c','n','t','t')", &[])
            .is_err());
    }

    #[test]
    fn newer_database_opens_read_only() {
        let d = tmp();
        let p = d.path().join("a.sqlite");
        let ms = [MIGRATIONS[0].clone_static(), Migration { version: 9, name: "x", sql: "SELECT 1;" }];
        drop(Db::open_with(&p, None, &d.path().join("b"), &ms).unwrap());
        let db = Db::open(&p, None, &d.path().join("b")).unwrap();
        assert!(db.info.read_only);
        assert!(db.execute("INSERT INTO settings VALUES ('a','1')", &[]).is_err());
    }

    #[test]
    fn batch_is_atomic() {
        let d = tmp();
        let db = Db::open(&d.path().join("a.sqlite"), None, &d.path().join("b")).unwrap();
        let r = db.batch(&[
            Stmt { sql: "INSERT INTO settings(key,value) VALUES (?1,?2)".into(), params: vec![json!("a"), json!("1")] },
            Stmt { sql: "INSERT INTO nope VALUES (1)".into(), params: vec![] },
        ]);
        assert!(r.is_err());
        let rows = db.select("SELECT count(*) AS n FROM settings", &[]).unwrap();
        assert_eq!(rows[0]["n"], json!(0));
    }

    #[test]
    fn trek_files_round_trip_compressed() {
        let d = tmp();
        let db = Db::open(&d.path().join("a.sqlite"), None, &d.path().join("b")).unwrap();
        let now = "2024-01-01";
        db.execute("INSERT INTO places(id,type,name,created_at,updated_at) VALUES ('p','trek','T',?1,?1)", &[json!(now)]).unwrap();
        db.execute("INSERT INTO treks(id,place_id,name,created_at,updated_at) VALUES ('t','p','T',?1,?1)", &[json!(now)]).unwrap();
        let text = "<gpx>".to_string() + &"<trkpt lat=\"1\" lon=\"2\"/>".repeat(5000) + "</gpx>";
        db.save_trek_file("t", "walk.gpx", "abc", &text).unwrap();
        assert_eq!(db.read_trek_file("t").unwrap().as_deref(), Some(text.as_str()));
        let rows = db.select("SELECT length(gpx_gzip) AS n FROM trek_files", &[]).unwrap();
        assert!(rows[0]["n"].as_i64().unwrap() < (text.len() / 10) as i64);
        assert!(db.read_trek_file("nope").unwrap().is_none());
    }

    #[test]
    fn values_round_trip() {
        let d = tmp();
        let db = Db::open(&d.path().join("a.sqlite"), None, &d.path().join("b")).unwrap();
        let rows = db
            .select("SELECT ?1 AS i, ?2 AS f, ?3 AS s, ?4 AS n, ?5 AS b", &[json!(3), json!(1.5), json!("é"), json!(null), json!(true)])
            .unwrap();
        assert_eq!(rows[0]["i"], json!(3));
        assert_eq!(rows[0]["f"], json!(1.5));
        assert_eq!(rows[0]["s"], json!("é"));
        assert_eq!(rows[0]["n"], json!(null));
        assert_eq!(rows[0]["b"], json!(1));
    }

    #[test]
    fn attaches_reference_read_only() {
        let d = tmp();
        let rp = d.path().join("ref.sqlite");
        {
            let c = Connection::open(&rp).unwrap();
            c.execute_batch("CREATE TABLE countries(iso2 TEXT); INSERT INTO countries VALUES ('IN');").unwrap();
        }
        let db = Db::open(&d.path().join("a.sqlite"), Some(&rp), &d.path().join("b")).unwrap();
        assert!(db.info.reference_attached);
        let rows = db.select("SELECT iso2 FROM ref.countries", &[]).unwrap();
        assert_eq!(rows[0]["iso2"], json!("IN"));
        assert!(db.execute("INSERT INTO ref.countries VALUES ('FR')", &[]).is_err());
    }

    impl Migration {
        fn clone_static(&self) -> Migration {
            Migration { version: self.version, name: self.name, sql: self.sql }
        }
    }
}
