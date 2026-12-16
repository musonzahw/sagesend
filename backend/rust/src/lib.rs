pub mod ble_handoff;
pub mod chunk_engine;
pub mod discovery;
pub mod http_server;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::sync::RwLock;

#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct SharedFileRecord {
    pub token: String,
    pub file_name: String,
    pub file_path: PathBuf,
    pub file_size: u64,
    pub sha256: String,
    pub pin: Option<String>,
    pub max_downloads: u32,
    pub downloads: u32,
}

#[derive(Clone, Default)]
pub struct AppState {
    pub links: Arc<RwLock<HashMap<String, SharedFileRecord>>>,
}
