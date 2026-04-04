// 应用卸载 — 桥接 mo uninstall + 原生扫描残留
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Serialize, Clone)]
pub struct InstalledApp {
    pub name: String,
    pub bundle_id: String,
    pub path: String,
    pub app_size: u64,
    pub app_size_display: String,
    pub remnants: Vec<AppRemnant>,
    pub remnant_size: u64,
    pub total_size: u64,
    pub total_size_display: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct AppRemnant {
    pub path: String,
    pub name: String,
    pub size_bytes: u64,
    pub size_display: String,
    pub remnant_type: String,
}

fn format_size(bytes: u64) -> String {
    let units: &[(&str, u64)] = &[
        ("GB", 1_073_741_824), ("MB", 1_048_576), ("KB", 1_024),
    ];
    for (unit, threshold) in units {
        if bytes >= *threshold {
            let val = bytes as f64 / *threshold as f64;
            return if val >= 10.0 { format!("{:.1} {}", val, unit) }
            else { format!("{:.2} {}", val, unit) };
        }
    }
    format!("{} B", bytes)
}

fn dir_size(path: &Path) -> u64 {
    // 用 du -sk 更快
    let output = std::process::Command::new("du")
        .args(["-sk", &path.to_string_lossy()])
        .output();
    match output {
        Ok(o) if o.status.success() => {
            let s = String::from_utf8_lossy(&o.stdout);
            s.split_whitespace().next()
                .and_then(|n| n.parse::<u64>().ok())
                .unwrap_or(0) * 1024
        }
        _ => 0,
    }
}

pub async fn scan_installed_apps() -> Vec<InstalledApp> {
    let home = dirs::home_dir().unwrap_or_default();
    let home_str = home.to_string_lossy().to_string();
    let app_dirs = vec![
        PathBuf::from("/Applications"),
        home.join("Applications"),
    ];

    let mut apps: Vec<InstalledApp> = Vec::new();

    for app_dir in app_dirs {
        let entries = match fs::read_dir(&app_dir) {
            Ok(e) => e,
            Err(_) => continue,
        };

        for entry in entries.filter_map(|e| e.ok()) {
            let path = entry.path();
            let name_str = entry.file_name().to_string_lossy().to_string();
            if !name_str.ends_with(".app") { continue; }

            let plist_path = path.join("Contents/Info.plist");
            let bundle_id = read_plist_key(&plist_path, "CFBundleIdentifier")
                .unwrap_or_default();

            if bundle_id.is_empty() { continue; }

            let display_name = read_plist_key(&plist_path, "CFBundleName")
                .or_else(|| read_plist_key(&plist_path, "CFBundleDisplayName"))
                .unwrap_or_else(|| name_str.replace(".app", ""));

            let app_size = dir_size(&path);
            let remnants = find_remnants(&bundle_id, &display_name, &home_str);
            let remnant_size: u64 = remnants.iter().map(|r| r.size_bytes).sum();
            let total = app_size + remnant_size;

            apps.push(InstalledApp {
                name: display_name,
                bundle_id,
                path: path.to_string_lossy().to_string(),
                app_size,
                app_size_display: format_size(app_size),
                remnants,
                remnant_size,
                total_size: total,
                total_size_display: format_size(total),
            });
        }
    }

    apps.sort_by(|a, b| b.total_size.cmp(&a.total_size));
    apps
}

pub async fn uninstall_app(app_path: &str, remnant_paths: Vec<String>) -> Result<String, Box<dyn std::error::Error + Send + Sync>> {
    let home = dirs::home_dir().unwrap_or_default();
    let trash_dir = home.join("Documents/trashllm");
    fs::create_dir_all(&trash_dir)?;

    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default().as_secs();

    let mut moved = 0;

    // 移动 .app 本体
    let app = Path::new(app_path);
    if app.exists() {
        let dest = trash_dir.join(format!("{}__{}",
            app.file_name().unwrap_or_default().to_string_lossy(), ts));
        fs::rename(app, &dest)?;
        moved += 1;
    }

    // 移动残留
    for rpath in remnant_paths {
        let p = Path::new(&rpath);
        if p.exists() {
            let name = p.file_name().unwrap_or_default().to_string_lossy();
            let dest = trash_dir.join(format!("{}__{}",  name, ts));
            let _ = fs::rename(p, &dest);
            moved += 1;
        }
    }

    Ok(format!("已移动 {} 项到 trashllm", moved))
}

fn find_remnants(bundle_id: &str, app_name: &str, home: &str) -> Vec<AppRemnant> {
    let mut remnants = Vec::new();

    let checks: Vec<(String, &str)> = vec![
        (format!("{}/Library/Preferences/{}.plist", home, bundle_id), "偏好设置"),
        (format!("{}/Library/Preferences/{}.savedState", home, bundle_id), "偏好设置"),
        (format!("{}/Library/Caches/{}", home, bundle_id), "缓存"),
        (format!("{}/Library/Application Support/{}", home, bundle_id), "应用数据"),
        (format!("{}/Library/Application Support/{}", home, app_name), "应用数据"),
        (format!("{}/Library/Containers/{}", home, bundle_id), "沙盒容器"),
        (format!("{}/Library/Group Containers/{}", home, bundle_id), "组容器"),
        (format!("{}/Library/LaunchAgents/{}.plist", home, bundle_id), "启动项"),
        (format!("{}/Library/Logs/{}", home, bundle_id), "日志"),
        (format!("{}/Library/Logs/{}", home, app_name), "日志"),
        (format!("{}/Library/Saved Application State/{}.savedState", home, bundle_id), "保存状态"),
        (format!("{}/Library/WebKit/{}", home, bundle_id), "WebKit 数据"),
        (format!("{}/Library/HTTPStorages/{}", home, bundle_id), "HTTP 存储"),
    ];

    for (path_str, type_name) in &checks {
        let path = Path::new(path_str.as_str());
        if path.exists() {
            let size = if path.is_dir() { dir_size(path) } else {
                fs::metadata(path).map(|m| m.len()).unwrap_or(0)
            };
            if size > 0 {
                remnants.push(AppRemnant {
                    name: path.file_name().unwrap_or_default().to_string_lossy().to_string(),
                    path: path_str.to_string(),
                    size_bytes: size,
                    size_display: format_size(size),
                    remnant_type: type_name.to_string(),
                });
            }
        }
    }

    remnants.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    remnants
}

fn read_plist_key(plist_path: &Path, key: &str) -> Option<String> {
    let output = std::process::Command::new("/usr/libexec/PlistBuddy")
        .args(["-c", &format!("Print :{}", key), &plist_path.to_string_lossy()])
        .output().ok()?;
    if output.status.success() {
        Some(String::from_utf8_lossy(&output.stdout).trim().to_string())
    } else {
        None
    }
}
