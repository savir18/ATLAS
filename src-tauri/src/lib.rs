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

/// Switches between your data and a separate demo database, then restarts.
#[tauri::command]
fn set_demo(state: tauri::State<'_, AppState>, app: tauri::AppHandle, on: bool) -> CmdResult<()> {
    let flag = state.data_dir.join("demo.flag");
    if on {
        std::fs::write(&flag, b"1").map_err(|e| e.to_string())?;
    } else {
        let _ = std::fs::remove_file(&flag);
    }
    app.restart();
}

#[tauri::command]
fn app_info(state: tauri::State<'_, AppState>, app: tauri::AppHandle) -> Value {
    let demo = state.data_dir.join("demo.flag").exists();
    json!({
        "demo": demo,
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

/// Writes an exported image or video to a path the user picked.
#[tauri::command]
fn write_binary_file(path: String, base64: String) -> CmdResult<()> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(base64).map_err(|e| e.to_string())?;
    let tmp = format!("{path}.tmp");
    std::fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_text_file(path: String) -> CmdResult<String> {
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

/// One-click backup: a clean single-file copy, encrypted when a passphrase is given.
#[tauri::command]
fn backup_database(state: tauri::State<'_, AppState>, path: Option<String>, pass: Option<String>) -> CmdResult<String> {
    let target = match path {
        Some(p) => PathBuf::from(p),
        None => {
            let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
            let ext = if pass.as_deref().map(|p| !p.is_empty()).unwrap_or(false) { "atlasbak" } else { "sqlite" };
            state.data_dir.join("backups").join(format!("atlas-backup-{secs}.{ext}"))
        }
    };
    atlas_core::backup::backup(&state.db, &target, pass.as_deref()).map(|p| p.to_string_lossy().to_string()).map_err(|e| e.0)
}

fn auto_dir(state: &AppState, dir: Option<String>) -> PathBuf {
    dir.filter(|d| !d.is_empty()).map(PathBuf::from).unwrap_or_else(|| state.data_dir.join("backups").join("auto"))
}

#[tauri::command]
fn backup_rolling(state: tauri::State<'_, AppState>, dir: Option<String>, keep: usize, pass: Option<String>) -> CmdResult<String> {
    atlas_core::backup::rolling(&state.db, &auto_dir(&state, dir), keep, pass.as_deref()).map(|p| p.to_string_lossy().to_string()).map_err(|e| e.0)
}

#[tauri::command]
fn backup_last(state: tauri::State<'_, AppState>, dir: Option<String>) -> Option<String> {
    atlas_core::backup::last_auto(&auto_dir(&state, dir))
}

/// Validates the file, keeps a copy of the current data, then replaces it.
#[tauri::command]
fn restore_backup(state: tauri::State<'_, AppState>, path: String, pass: Option<String>) -> CmdResult<String> {
    let scratch = state.data_dir.join("backups");
    std::fs::create_dir_all(&scratch).map_err(|e| e.to_string())?;
    let plain = atlas_core::backup::prepare_restore(std::path::Path::new(&path), pass.as_deref(), &scratch).map_err(|e| e.0)?;
    let safety = atlas_core::backup::rolling(&state.db, &scratch.join("pre-restore"), 5, None).map_err(|e| e.0)?;
    state.db.restore_from(&plain).map_err(|e| e.0)?;
    let _ = std::fs::remove_file(&plain);
    Ok(safety.to_string_lossy().to_string())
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
            // Demo mode uses its own file; the user's database is never touched.
            let db_file = if data_dir.join("demo.flag").exists() { "demo.sqlite" } else { "atlas.sqlite" };
            let db = Db::open(
                &data_dir.join(db_file),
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
            write_binary_file,
            read_text_file,
            backup_database,
            backup_rolling,
            backup_last,
            restore_backup,
            trek_file_save,
            trek_file_read,
            pack_install,
            pack_remove,
            set_demo
        ])
        .run(tauri::generate_context!())
        .expect("error while running Atlas");
}
