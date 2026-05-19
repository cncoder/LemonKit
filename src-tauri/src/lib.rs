mod mole_bridge;
mod system_info;
mod duplicate_finder;
mod app_uninstaller;
mod browser_cleaner;
mod network_monitor;
mod privacy_guard;
mod similar_photos;
mod ai_advisor;
mod deep_clean;
mod dev_projects;
mod security_scanner;
mod local_services;
mod startup_manager;
mod health_check;
mod docker_manager;
mod mcp_manager;
mod system_updates;
mod tray;
mod idle_detector;
mod background_scanner;
mod privacy_audit;
mod proxy_inspector;
mod ssh_manager;
mod bedrock_usage;
mod cron_manager;
mod dev_caches;
mod git_repos;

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
    // 路径边界保护：只允许操作 $HOME / /Applications / tmp / cache 下的路径
    let home = dirs::home_dir().unwrap_or_default();
    let allowed_roots: Vec<std::path::PathBuf> = vec![
        home.clone(),
        std::env::temp_dir(),
        std::path::PathBuf::from("/Applications"),
        std::path::PathBuf::from("/Library/Caches"),
        std::path::PathBuf::from("/private/var/folders"),
    ];
    for path_str in &paths {
        let p = std::path::Path::new(path_str);
        if !p.exists() { continue; }
        let canon = match p.canonicalize() { Ok(c) => c, Err(_) => continue };
        if !allowed_roots.iter().any(|r| canon.starts_with(r)) { continue; }
        if canon.starts_with(&trash_dir) { continue; }
        let size = canon.metadata().map(|m| m.len()).unwrap_or(0);
        let name = canon.file_name().unwrap_or_default().to_string_lossy();
        let dest = trash_dir.join(format!("{}_{}", name, ts));
        if std::fs::rename(&canon, &dest).is_ok() {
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

#[tauri::command(rename_all = "camelCase")]
async fn get_ai_advice_stream(app: tauri::AppHandle, request_id: String, advice_type: String, items: serde_json::Value) {
    ai_advisor::get_advice_stream(app, request_id, advice_type, items).await;
}

// === 深度清理 ===
#[tauri::command]
async fn scan_deep_items() -> Vec<deep_clean::DeepItem> {
    deep_clean::scan_deep().await
}

#[tauri::command]
async fn scan_deep_items_stream(app: tauri::AppHandle) {
    deep_clean::scan_deep_stream(app).await;
}

#[tauri::command(rename_all = "camelCase")]
async fn migrate_to_external_stream(app: tauri::AppHandle, src: String, ext_dir: String) -> Result<String, String> {
    deep_clean::migrate_to_external_stream(app, &src, &ext_dir).await
}

#[tauri::command]
async fn clean_deep_path(path: String) -> Result<String, String> {
    deep_clean::clean_directory_contents(&path).await
}

#[tauri::command]
async fn list_time_machine_snapshots() -> Vec<deep_clean::LocalSnapshot> {
    deep_clean::list_local_snapshots().await
}

#[tauri::command]
async fn delete_all_time_machine_snapshots() -> Result<String, String> {
    deep_clean::delete_all_local_snapshots().await
}

// === 外挂迁移 ===
#[tauri::command]
fn list_external_volumes() -> Vec<deep_clean::ExtVolume> {
    deep_clean::list_external_volumes()
}

#[tauri::command(rename_all = "camelCase")]
async fn migrate_to_external(src: String, ext_dir: String) -> Result<String, String> {
    deep_clean::migrate_to_external(&src, &ext_dir).await
}

#[tauri::command]
async fn migrate_from_external(src: String) -> Result<String, String> {
    deep_clean::migrate_from_external(&src).await
}

// === 开发项目备份 ===
#[tauri::command]
async fn scan_dev_projects() -> Vec<dev_projects::DevProject> {
    dev_projects::scan_dev_projects().await
}

#[tauri::command(rename_all = "camelCase")]
async fn clean_project_artifacts(proj_path: String) -> Result<String, String> {
    dev_projects::clean_project_artifacts(&proj_path).await
}

#[tauri::command(rename_all = "camelCase")]
async fn push_project_to_github(proj_path: String, visibility: String) -> Result<String, String> {
    dev_projects::push_to_github(&proj_path, &visibility).await
}

#[tauri::command(rename_all = "camelCase")]
async fn archive_project(proj_path: String, ext_dir: String, delete_local: bool) -> Result<String, String> {
    dev_projects::archive_project(&proj_path, &ext_dir, delete_local).await
}

// === 敏感信息扫描 ===
#[tauri::command(rename_all = "camelCase")]
async fn scan_project_sensitivity(proj_path: String) -> security_scanner::SensitivityReport {
    dev_projects::scan_project_sensitivity(&proj_path).await
}

#[tauri::command]
async fn check_security_tools() -> serde_json::Value {
    security_scanner::check_tools_installed().await
}

// === 本地服务 ===
#[tauri::command]
async fn scan_local_services() -> Result<Vec<local_services::LocalService>, String> {
    local_services::scan_local_services().await
}

#[tauri::command]
async fn kill_local_service(pid: u32) -> Result<String, String> {
    local_services::kill_process(pid).await
}

// === 开机启动 ===
#[tauri::command]
async fn scan_startup_items() -> Vec<startup_manager::StartupItem> {
    startup_manager::scan_startup_items().await
}

#[tauri::command(rename_all = "camelCase")]
async fn enable_launch_agent(plist_path: String) -> Result<String, String> {
    startup_manager::enable_launch_agent(&plist_path).await
}

#[tauri::command(rename_all = "camelCase")]
async fn disable_launch_agent(plist_path: String) -> Result<String, String> {
    startup_manager::disable_launch_agent(&plist_path).await
}

#[tauri::command(rename_all = "camelCase")]
async fn trash_launch_agent(plist_path: String) -> Result<String, String> {
    startup_manager::trash_launch_agent(&plist_path).await
}

#[tauri::command]
async fn clean_backup_plists() -> Result<Vec<String>, String> {
    startup_manager::clean_backup_plists().await
}

// === 服务健康检查 ===
#[tauri::command]
async fn run_health_checks() -> Vec<health_check::HealthCheck> {
    health_check::run_health_checks().await
}

// === Docker ===
#[tauri::command]
async fn scan_docker() -> docker_manager::DockerSummary {
    docker_manager::scan_docker().await
}

#[tauri::command]
async fn docker_prune() -> Result<String, String> {
    docker_manager::docker_prune().await
}

#[tauri::command]
async fn docker_stop_container(id: String) -> Result<String, String> {
    docker_manager::stop_container(&id).await
}

#[tauri::command]
async fn docker_remove_container(id: String) -> Result<String, String> {
    docker_manager::remove_container(&id).await
}

#[tauri::command]
async fn docker_remove_image(id: String) -> Result<String, String> {
    docker_manager::remove_image(&id).await
}

// === MCP ===
#[tauri::command]
async fn scan_mcp_servers() -> Vec<mcp_manager::MCPServer> {
    mcp_manager::scan_mcp_servers().await
}

// === System Updates ===
#[tauri::command]
async fn check_system_updates() -> system_updates::UpdateSummary {
    system_updates::check_updates().await
}

#[tauri::command]
async fn run_brew_upgrade() -> Result<String, String> {
    system_updates::brew_upgrade().await
}

// === 空闲状态 / 后台扫描 ===
#[derive(serde::Serialize)]
struct IdleStatusDto {
    is_idle: bool,
    idle_seconds: u64,
    cpu_percent: f32,
    rogue_processes: Vec<String>,
    on_ac_power: bool,
    reason: String,
}

#[tauri::command]
async fn check_idle_status() -> IdleStatusDto {
    let s = idle_detector::check_idle().await;
    IdleStatusDto {
        is_idle: s.is_idle,
        idle_seconds: s.idle_seconds,
        cpu_percent: s.cpu_percent,
        rogue_processes: s.rogue_processes,
        on_ac_power: s.on_ac_power,
        reason: s.reason,
    }
}

#[tauri::command]
async fn get_scan_state() -> background_scanner::ScanState {
    background_scanner::load_state().await
}

// === 自启状态 ===
#[tauri::command]
fn get_autostart_enabled(app: tauri::AppHandle) -> bool {
    use tauri_plugin_autostart::ManagerExt;
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn show_main_window_cmd(app: tauri::AppHandle) {
    use tauri::Manager;
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
        let _ = window.unminimize();
    }
    if let Some(p) = app.get_webview_window("tray-popover") {
        let _ = p.hide();
    }
}

#[tauri::command]
fn set_autostart(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    use tauri_plugin_autostart::ManagerExt;
    let auto = app.autolaunch();
    if enabled {
        auto.enable().map_err(|e| e.to_string())
    } else {
        auto.disable().map_err(|e| e.to_string())
    }
}

// === 隐私审计 ===
#[tauri::command]
async fn audit_privacy() -> privacy_audit::PrivacyAudit {
    privacy_audit::audit_privacy().await
}

// === 代理检查 ===
#[tauri::command]
async fn inspect_proxy() -> proxy_inspector::ProxyInfo {
    proxy_inspector::inspect_proxy().await
}

// === SSH ===
#[tauri::command]
async fn scan_ssh() -> ssh_manager::SSHSummary {
    ssh_manager::scan_ssh().await
}

// === Bedrock 用量 ===
#[tauri::command]
async fn scan_bedrock_usage() -> bedrock_usage::BedrockUsage {
    bedrock_usage::scan_bedrock_usage().await
}

#[tauri::command]
async fn scan_bedrock_usage_force() -> bedrock_usage::BedrockUsage {
    bedrock_usage::scan_bedrock_usage_force().await
}

// === Cron 任务 ===
#[tauri::command]
async fn scan_cron_jobs() -> Vec<cron_manager::CronJob> {
    cron_manager::scan_cron_jobs().await
}

// === 开发缓存 ===
#[tauri::command]
async fn scan_dev_caches() -> Vec<dev_caches::DevCacheDir> {
    dev_caches::scan_dev_caches().await
}

#[tauri::command]
async fn trash_dev_cache(path: String) -> Result<String, String> {
    dev_caches::trash_cache_dir(&path).await
}

// === Git 仓库 ===
#[tauri::command]
async fn scan_git_repos() -> Vec<git_repos::GitRepo> {
    git_repos::scan_git_repos().await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            use tauri::Manager;
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
                let _ = window.unminimize();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![]),
        ))
        .setup(|app| {
            // 初始化 tray
            if let Err(e) = tray::setup_tray(app) {
                eprintln!("Failed to setup tray: {}", e);
            }
            tray::setup_popover_focus_listener(app.handle());
            // 默认启用开机自启（首次运行）
            #[cfg(desktop)]
            {
                use tauri_plugin_autostart::ManagerExt;
                let autostart = app.autolaunch();
                if let Ok(false) = autostart.is_enabled() {
                    let _ = autostart.enable();
                }
            }
            // 启动后台扫描循环
            background_scanner::spawn_scanner(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                // 拦截关闭：隐藏而非退出
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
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
            get_ai_advice_stream,
            clear_ai_cache,
            // 深度清理
            scan_deep_items,
            scan_deep_items_stream,
            migrate_to_external_stream,
            clean_deep_path,
            list_time_machine_snapshots,
            delete_all_time_machine_snapshots,
            // 外挂迁移
            list_external_volumes,
            migrate_to_external,
            migrate_from_external,
            // 开发项目
            scan_dev_projects,
            clean_project_artifacts,
            push_project_to_github,
            archive_project,
            // 敏感信息
            scan_project_sensitivity,
            check_security_tools,
            // 本地服务 / 开机启动 / 健康检查
            scan_local_services,
            kill_local_service,
            scan_startup_items,
            enable_launch_agent,
            disable_launch_agent,
            trash_launch_agent,
            clean_backup_plists,
            run_health_checks,
            // Docker / MCP / 系统更新
            scan_docker,
            docker_prune,
            docker_stop_container,
            docker_remove_container,
            docker_remove_image,
            scan_mcp_servers,
            check_system_updates,
            run_brew_upgrade,
            // 空闲 / 扫描状态 / 自启
            check_idle_status,
            get_scan_state,
            get_autostart_enabled,
            set_autostart,
            show_main_window_cmd,
            // 隐私 / 代理 / SSH / Bedrock / Cron
            audit_privacy,
            inspect_proxy,
            scan_ssh,
            scan_bedrock_usage,
            scan_bedrock_usage_force,
            scan_cron_jobs,
            scan_dev_caches,
            trash_dev_cache,
            scan_git_repos,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
