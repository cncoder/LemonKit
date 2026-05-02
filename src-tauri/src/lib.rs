mod mole_bridge;
mod system_info;
mod duplicate_finder;
mod app_uninstaller;
mod browser_cleaner;
mod network_monitor;
mod privacy_guard;
mod similar_photos;
mod ai_advisor;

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

// Phase 3: 网络监控
#[tauri::command]
fn get_network_info() -> network_monitor::NetworkInfo {
    network_monitor::collect()
}

// Phase 3: 隐私守卫
#[tauri::command]
fn get_privacy_status() -> privacy_guard::PrivacyStatus {
    privacy_guard::check()
}

// Phase 2: 相似照片
#[tauri::command]
async fn scan_similar_photos() -> Result<Vec<similar_photos::PhotoGroup>, String> {
    Ok(similar_photos::scan_similar_photos().await)
}

// 通用: 移动文件到 trashllm
#[tauri::command]
async fn move_to_trashllm(paths: Vec<String>) -> Result<String, String> {
    let trash_dir = dirs::home_dir()
        .unwrap_or_default()
        .join("Documents/trashllm");
    std::fs::create_dir_all(&trash_dir).map_err(|e| e.to_string())?;
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default().as_secs();
    let mut moved = 0u32;
    let mut freed = 0u64;
    for path_str in &paths {
        let p = std::path::Path::new(path_str);
        if !p.exists() { continue; }
        let size = p.metadata().map(|m| m.len()).unwrap_or(0);
        let name = p.file_name().unwrap_or_default().to_string_lossy();
        let dest = trash_dir.join(format!("{}_{}", name, ts));
        if std::fs::rename(p, &dest).is_ok() {
            moved += 1;
            freed += size;
        }
    }
    Ok(format!("已移动 {} 个文件，释放 {}", moved, mole_bridge::format_size_pub(freed)))
}

// Mole 集成: 检测是否安装
#[tauri::command]
fn check_mole_installed() -> bool {
    std::path::Path::new("/opt/homebrew/bin/mo").exists()
        || std::path::Path::new("/usr/local/bin/mo").exists()
}

// Mole: mo optimize --dry-run
#[tauri::command]
async fn mole_optimize_scan() -> Result<String, String> {
    mole_bridge::run_mole_command(&["optimize", "--dry-run"]).await.map_err(|e| e.to_string())
}

// Mole: mo optimize
#[tauri::command]
async fn mole_optimize_run() -> Result<String, String> {
    mole_bridge::run_mole_command(&["optimize"]).await.map_err(|e| e.to_string())
}

// Mole: mo purge --dry-run
#[tauri::command]
async fn mole_purge_scan() -> Result<String, String> {
    mole_bridge::run_mole_command(&["purge", "--dry-run"]).await.map_err(|e| e.to_string())
}

// Mole: mo purge
#[tauri::command]
async fn mole_purge_run() -> Result<String, String> {
    mole_bridge::run_mole_command(&["purge"]).await.map_err(|e| e.to_string())
}

// Mole: mo installer --dry-run
#[tauri::command]
async fn mole_installer_scan() -> Result<String, String> {
    mole_bridge::run_mole_command(&["installer", "--dry-run"]).await.map_err(|e| e.to_string())
}

// Mole: mo installer
#[tauri::command]
async fn mole_installer_run() -> Result<String, String> {
    mole_bridge::run_mole_command(&["installer"]).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn clean_browser_data(paths: Vec<String>) -> u64 {
    browser_cleaner::clean_browser(paths)
}

// AI 建议：统一入口
#[tauri::command]
async fn get_ai_advice(advice_type: String, items: serde_json::Value) -> ai_advisor::AIAdviceResponse {
    ai_advisor::get_advice(&advice_type, items).await
}

#[tauri::command]
fn clear_ai_cache() -> Result<(), String> {
    ai_advisor::clear_cache()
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
            get_network_info,
            get_privacy_status,
            scan_similar_photos,
            move_to_trashllm,
            check_mole_installed,
            mole_optimize_scan,
            mole_optimize_run,
            mole_purge_scan,
            mole_purge_run,
            mole_installer_scan,
            mole_installer_run,
            // AI 建议
            get_ai_advice,
            clear_ai_cache,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
