//! Thin Tauri shell: three database commands, file save/backup helpers,
//! and the `atlas://` protocol that serves every map asset from disk.

use atlas_core::{Assets, Db, ExecResult, Stmt};
use serde_json::{json, Map, Value};
use std::path::PathBuf;
use std::sync::Arc;
use tauri::http::{header, Response, StatusCode};
use tauri::Manager;

struct AppState {
    db: Db,
    assets: Arc<Assets>,
    data_dir: PathBuf,
}

type CmdResult<T> = Result<T, String>;

#[tauri::command]
fn db_select(state: tauri::State<'_, AppState>, sql: String, params: Vec<Value>) -> CmdResult<Vec<Map<String, Value>>> {
    state.db.select(&sql, &params).map_err(|e| e.0)
}

#[tauri::command]
fn db_execute(state: tauri::State<'_, AppState>, sql: String, params: Vec<Value>) -> CmdResult<ExecResult> {
    state.db.execute(&sql, &params).map_err(|e| e.0)
}

#[tauri::command]
fn db_batch(state: tauri::State<'_, AppState>, stmts: Vec<Stmt>) -> CmdResult<Vec<ExecResult>> {
    state.db.batch(&stmts).map_err(|e| e.0)
}

#[tauri::command]
fn trek_file_save(state: tauri::State<'_, AppState>, trek_id: String, original_name: String, sha256: String, text: String) -> CmdResult<()> {
    state.db.save_trek_file(&trek_id, &original_name, &sha256, &text).map_err(|e| e.0)
}

#[tauri::command]
fn trek_file_read(state: tauri::State<'_, AppState>, trek_id: String) -> CmdResult<Option<String>> {
    state.db.read_trek_file(&trek_id).map_err(|e| e.0)
}

#[tauri::command]
fn pack_install(state: tauri::State<'_, AppState>, path: String) -> CmdResult<String> {
    let dir = state.assets.packs_dir().ok_or("no packs folder")?.to_path_buf();
    let p = atlas_core::packs::install(std::path::Path::new(&path), &dir)?;
    state.assets.reload_dem();
    Ok(p.to_string_lossy().to_string())
}

#[tauri::command]
fn pack_remove(state: tauri::State<'_, AppState>, name: String) -> CmdResult<()> {
    let dir = state.assets.packs_dir().ok_or("no packs folder")?.to_path_buf();
    atlas_core::packs::remove(&name, &dir)?;
    state.assets.reload_dem();
    Ok(())
}

#[tauri::command]
fn app_info(state: tauri::State<'_, AppState>, app: tauri::AppHandle) -> Value {
    json!({
        "db": state.db.info,
        "assets": state.assets.root(),
        "dataDir": state.data_dir,
        "version": app.package_info().version.to_string(),
        "dev": false,
    })
}

/// Writes text the user chose to export (JSON, GeoJSON, CSV) to a path they picked.
#[tauri::command]
fn write_text_file(path: String, contents: String) -> CmdResult<()> {
    let tmp = format!("{path}.tmp");
    std::fs::write(&tmp, contents).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_text_file(path: String) -> CmdResult<String> {
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

/// One-click backup: a clean single-file copy of the user database.
#[tauri::command]
fn backup_database(state: tauri::State<'_, AppState>, path: Option<String>) -> CmdResult<String> {
    let target = match path {
        Some(p) => PathBuf::from(p),
        None => {
            let secs = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            state.data_dir.join("backups").join(format!("atlas-backup-{secs}.sqlite"))
        }
    };
    state.db.backup_to(&target).map(|p| p.to_string_lossy().to_string()).map_err(|e| e.0)
}

fn resolve_assets(app: &tauri::App) -> PathBuf {
    if let Ok(p) = std::env::var("ATLAS_ASSETS") {
        return PathBuf::from(p);
    }
    if let Ok(res) = app.path().resource_dir() {
        let p = res.join("assets");
        if p.exists() {
            return p;
        }
    }
    PathBuf::from("../assets")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .register_uri_scheme_protocol("atlas", |ctx, request| {
            let state = ctx.app_handle().state::<AppState>();
            let r = state.assets.handle(request.uri().path());
            Response::builder()
                .status(StatusCode::from_u16(r.status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR))
                .header(header::CONTENT_TYPE, r.content_type)
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .body(r.body)
                .unwrap()
        })
        .setup(|app| {
            let assets_dir = resolve_assets(app);
            let data_dir = match std::env::var("ATLAS_DATA_DIR") {
                Ok(p) => PathBuf::from(p),
                Err(_) => app.path().app_data_dir()?,
            };
            let db = Db::open(
                &data_dir.join("atlas.sqlite"),
                Some(&assets_dir.join("reference.sqlite")),
                &data_dir.join("backups"),
            )
            .map_err(|e| Box::new(e) as Box<dyn std::error::Error>)?;
            let packs = data_dir.join("packs");
            app.manage(AppState { db, assets: Arc::new(Assets::new(assets_dir).with_packs(packs)), data_dir });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db_select,
            db_execute,
            db_batch,
            app_info,
            write_text_file,
            read_text_file,
            backup_database,
            trek_file_save,
            trek_file_read,
            pack_install,
            pack_remove
        ])
        .run(tauri::generate_context!())
        .expect("error while running Atlas");
}
