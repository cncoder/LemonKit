mod mole_bridge;
mod system_info;

use mole_bridge::{CleanupItem, MoleCleanResult};
use system_info::SystemInfo;

#[tauri::command]
async fn scan_cleanable() -> Result<Vec<CleanupItem>, String> {
    mole_bridge::scan_cleanable().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn execute_clean() -> Result<MoleCleanResult, String> {
    mole_bridge::execute_clean().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_mole_status() -> Result<serde_json::Value, String> {
    mole_bridge::get_status_json().await.map_err(|e| e.to_string())
}

#[tauri::command]
fn get_system_info() -> SystemInfo {
    system_info::collect()
}

#[tauri::command]
async fn scan_large_files(min_size_mb: u64) -> Result<Vec<mole_bridge::LargeFile>, String> {
    mole_bridge::scan_large_files(min_size_mb).await.map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            scan_cleanable,
            execute_clean,
            get_mole_status,
            get_system_info,
            scan_large_files,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
