//! atlas-core: the only code in Atlas that touches the disk.
//! No Tauri dependency, so `cargo test` covers it without a window.

pub mod assets;
pub mod backup;
pub mod db;
pub mod packs;
pub mod pmtiles;

pub use assets::{Assets, Response};
pub use db::{Db, ExecResult, OpenInfo, Stmt};
