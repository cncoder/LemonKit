mod mole_bridge;
mod system_info;
mod duplicate_finder;
mod app_uninstaller;
mod browser_cleaner;

// Phase 1: 系统清理 + 大文件
#[tauri::command]
async fn scan_cleanable() -> Result<Vec<mole_bridge::CleanupItem>, String> {
    mole_bridge::scan_cleanable().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn execute_clean() -> Result<mole_bridge::MoleCleanResult, String> {
    mole_bridge::execute_clean().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_mole_status() -> Result<serde_json::Value, String> {
    mole_bridge::get_status_json().await.map_err(|e| e.to_string())
}

#[tauri::command]
fn get_system_info() -> system_info::SystemInfo {
    system_info::collect()
}

#[tauri::command]
async fn scan_large_files(min_size_mb: u64) -> Result<Vec<mole_bridge::LargeFile>, String> {
    mole_bridge::scan_large_files(min_size_mb).await.map_err(|e| e.to_string())
}

// Phase 2: 重复文件
#[tauri::command]
async fn find_duplicates(root: String, min_size_mb: f64) -> Result<Vec<duplicate_finder::DuplicateGroup>, String> {
    duplicate_finder::find_duplicates(&root, min_size_mb).await.map_err(|e| e.to_string())
}

// Phase 2: 应用卸载
#[tauri::command]
async fn scan_installed_apps() -> Result<Vec<app_uninstaller::InstalledApp>, String> {
    Ok(app_uninstaller::scan_installed_apps().await)
}

#[tauri::command]
async fn uninstall_app(app_path: String, remnant_paths: Vec<String>) -> Result<String, String> {
    app_uninstaller::uninstall_app(&app_path, remnant_paths).await.map_err(|e| e.to_string())
}

// Phase 2: 浏览器隐私
#[tauri::command]
fn scan_browsers() -> Vec<browser_cleaner::BrowserProfile> {
    browser_cleaner::scan_browsers()
}

#[tauri::command]
fn clean_browser_data(paths: Vec<String>) -> u64 {
    browser_cleaner::clean_browser(paths)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            // Phase 1
            scan_cleanable,
            execute_clean,
            get_mole_status,
            get_system_info,
            scan_large_files,
            // Phase 2
            find_duplicates,
            scan_installed_apps,
            uninstall_app,
            scan_browsers,
            clean_browser_data,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
