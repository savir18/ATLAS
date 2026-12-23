//! Development-only HTTP wrapper around atlas-core, bound to 127.0.0.1.
//! Lets the UI run in an ordinary browser so Playwright can test and
//! screenshot it. Never shipped.

mod http;

use atlas_core::{Assets, Db, Stmt};
use serde_json::{json, Value};
use std::path::PathBuf;


fn main() {
    let root = std::env::current_dir().unwrap();
    let assets_dir = std::env::var("ATLAS_ASSETS").map(PathBuf::from).unwrap_or_else(|_| root.join("assets"));
    let data_dir = std::env::var("ATLAS_DATA_DIR").map(PathBuf::from).unwrap_or_else(|_| root.join(".devdata"));
    let dist = root.join("dist");
    let port: u16 = std::env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8787);

    let demo = std::env::var("ATLAS_DEMO").is_ok();
    let db = Db::open(
        &data_dir.join(if demo { "demo.sqlite" } else { "atlas.sqlite" }),
        Some(&assets_dir.join("reference.sqlite")),
        &data_dir.join("backups"),
    )
    .expect("open database");
    let assets = Assets::new(assets_dir).with_packs(data_dir.join("packs"));
    let requests = http::serve(port).expect("bind");
    eprintln!("atlas-devserver on http://127.0.0.1:{port}");

    for req in requests {
        let url = req.url.clone();
        let path = url.split('?').next().unwrap_or("").to_string();

        if path.starts_with("/api/") && req.method == "POST" {
            let v: Value = serde_json::from_slice(&req.body).unwrap_or(Value::Null);
            let sql = v["sql"].as_str().unwrap_or("").to_string();
            let params: Vec<Value> = v["params"].as_array().cloned().unwrap_or_default();
            let result: Result<Value, String> = match &path[5..] {
                "db_select" => db.select(&sql, &params).map(|r| json!(r)).map_err(|e| e.0),
                "db_execute" => db.execute(&sql, &params).map(|r| json!(r)).map_err(|e| e.0),
                "db_batch" => {
                    let stmts: Vec<Stmt> = serde_json::from_value(v["stmts"].clone()).unwrap_or_default();
                    db.batch(&stmts).map(|r| json!(r)).map_err(|e| e.0)
                }
                "trek_file_save" => db
                    .save_trek_file(v["trekId"].as_str().unwrap_or(""), v["originalName"].as_str().unwrap_or(""), v["sha256"].as_str().unwrap_or(""), v["text"].as_str().unwrap_or(""))
                    .map(|_| Value::Null)
                    .map_err(|e| e.0),
                "trek_file_read" => db.read_trek_file(v["trekId"].as_str().unwrap_or("")).map(|r| json!(r)).map_err(|e| e.0),
                "pack_install" => atlas_core::packs::install(std::path::Path::new(v["path"].as_str().unwrap_or("")), assets.packs_dir().unwrap())
                    .map(|p| {
                        assets.reload_dem();
                        json!(p)
                    }),
                "pack_remove" => atlas_core::packs::remove(v["name"].as_str().unwrap_or(""), assets.packs_dir().unwrap()).map(|_| {
                    assets.reload_dem();
                    Value::Null
                }),
                "backup_database" => {
                    let target = v["path"].as_str().map(PathBuf::from).unwrap_or_else(|| data_dir.join("backups").join("manual.sqlite"));
                    atlas_core::backup::backup(&db, &target, v["pass"].as_str()).map(|p| json!(p)).map_err(|e| e.0)
                }
                "backup_rolling" => atlas_core::backup::rolling(&db, &data_dir.join("backups").join("auto"), v["keep"].as_u64().unwrap_or(10) as usize, v["pass"].as_str())
                    .map(|p| json!(p))
                    .map_err(|e| e.0),
                "backup_last" => Ok(json!(atlas_core::backup::last_auto(&data_dir.join("backups").join("auto")))),
                "restore_backup" => {
                    let scratch = data_dir.join("backups");
                    atlas_core::backup::prepare_restore(std::path::Path::new(v["path"].as_str().unwrap_or("")), v["pass"].as_str(), &scratch)
                        .and_then(|plain| db.restore_from(&plain))
                        .map(|_| Value::Null)
                        .map_err(|e| e.0)
                }
                "app_info" => Ok(json!({ "demo": demo, "db": db.info, "assets": assets.root(), "version": env!("CARGO_PKG_VERSION"), "dev": true })),
                _ => Err("unknown command".into()),
            };
            let (status, body) = match result {
                Ok(v) => (200, v.to_string()),
                Err(e) => (400, json!({ "error": e }).to_string()),
            };
            req.respond(status, "application/json", body.into_bytes());
            continue;
        }

        if let Some(rest) = path.strip_prefix("/atlas") {
            let r = assets.handle(rest);
            req.respond(r.status, &r.content_type, r.body);
            continue;
        }

        let rel = path.trim_start_matches('/');
        let mut file = dist.join(if rel.is_empty() { "index.html" } else { rel });
        if rel.contains("..") || !file.is_file() {
            file = dist.join("index.html");
        }
        let ct = match file.extension().and_then(|e| e.to_str()).unwrap_or("") {
            "html" => "text/html; charset=utf-8",
            "js" | "mjs" => "text/javascript",
            "css" => "text/css",
            "svg" => "image/svg+xml",
            "png" => "image/png",
            "json" => "application/json",
            "woff2" => "font/woff2",
            _ => "application/octet-stream",
        };
        match std::fs::read(&file) {
            Ok(b) => {
                req.respond(200, ct, b);
            }
            Err(_) => {
                req.respond(404, "text/plain", b"run `npm run build` first".to_vec());
            }
        }
    }
}
