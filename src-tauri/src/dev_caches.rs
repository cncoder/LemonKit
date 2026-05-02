// Dev Caches — 扫描开发缓存（node_modules / .venv / target / build / .next 等）
// 这些目录体积大，不用时可清理，用时可重建

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tokio::process::Command;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DevCacheDir {
    pub path: String,
    pub kind: String,         // node_modules / venv / target / build / next / dist
    pub size_bytes: u64,
    pub size_display: String,
    pub parent_project: String,
    pub last_modified_days: u64,
}

const SCAN_ROOTS: &[&str] = &["code", "Documents", "Projects"];
const TARGETS: &[(&str, &str)] = &[
    ("node_modules", "node_modules"),
    (".venv", "venv"),
    ("venv", "venv"),
    ("target", "rust-target"),
    ("__pycache__", "pycache"),
    (".next", "nextjs"),
    ("dist", "dist"),
    (".turbo", "turbo"),
    (".cache", "cache"),
];

pub async fn scan_dev_caches() -> Vec<DevCacheDir> {
    let home = match dirs::home_dir() { Some(h) => h, None => return vec![] };
    let mut results = Vec::new();

    for root_name in SCAN_ROOTS {
        let root = home.join(root_name);
        if !root.exists() { continue; }
        scan_dir(&root, &mut results, 0);
        if results.len() > 500 { break; } // 安全上限
    }

    // 按大小排序
    results.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    results.truncate(100); // 只显示 top 100
    results
}

fn scan_dir(dir: &Path, out: &mut Vec<DevCacheDir>, depth: u32) {
    if depth > 6 { return; } // 避免太深
    let entries = match std::fs::read_dir(dir) { Ok(e) => e, Err(_) => return };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() { continue; }

        let name = path.file_name().and_then(|s| s.to_str()).unwrap_or("");

        // 命中目标
        if let Some((_, kind)) = TARGETS.iter().find(|(n, _)| *n == name) {
            let size = dir_size(&path);
            if size > 10 * 1024 * 1024 { // 只记录 >10MB 的
                let parent = path.parent()
                    .and_then(|p| p.file_name())
                    .map(|s| s.to_string_lossy().to_string())
                    .unwrap_or_default();
                let last_days = last_modified_days(&path);
                out.push(DevCacheDir {
                    path: path.to_string_lossy().to_string(),
                    kind: kind.to_string(),
                    size_bytes: size,
                    size_display: format_size(size),
                    parent_project: parent,
                    last_modified_days: last_days,
                });
            }
            continue; // 不往下扫
        }

        // 跳过点开头的目录（.git 等）
        if name.starts_with('.') && !matches!(name, ".venv" | ".next" | ".turbo" | ".cache") {
            continue;
        }

        scan_dir(&path, out, depth + 1);
    }
}

fn dir_size(path: &Path) -> u64 {
    let output = std::process::Command::new("/usr/bin/du")
        .args(["-sk", path.to_str().unwrap_or("")])
        .output();
    if let Ok(o) = output {
        let text = String::from_utf8_lossy(&o.stdout);
        if let Some(kb_str) = text.split_whitespace().next() {
            if let Ok(kb) = kb_str.parse::<u64>() {
                return kb * 1024;
            }
        }
    }
    0
}

fn last_modified_days(path: &Path) -> u64 {
    let meta = match std::fs::metadata(path) { Ok(m) => m, Err(_) => return 9999 };
    let modified = meta.modified().ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs()).unwrap_or(0);
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    now.saturating_sub(modified) / 86400
}

fn format_size(b: u64) -> String {
    const GB: f64 = 1024.0 * 1024.0 * 1024.0;
    const MB: f64 = 1024.0 * 1024.0;
    let bf = b as f64;
    if bf >= GB { format!("{:.2} GB", bf / GB) }
    else { format!("{:.0} MB", bf / MB) }
}

pub async fn trash_cache_dir(path: &str) -> Result<String, String> {
    let home = dirs::home_dir().ok_or("找不到 home")?;
    let trash = home.join(format!("Documents/trashllm/devcache-{}", chrono_now_str()));
    std::fs::create_dir_all(&trash).map_err(|e| e.to_string())?;
    let src = PathBuf::from(path);
    let filename = src.file_name().ok_or("无效路径")?;
    let parent = src.parent().and_then(|p| p.file_name())
        .map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    let dst = trash.join(format!("{}-{}", parent, filename.to_string_lossy()));
    // mv
    let output = Command::new("/bin/mv").arg(&src).arg(&dst).output().await
        .map_err(|e| e.to_string())?;
    if output.status.success() {
        Ok(format!("已移至 {}", dst.display()))
    } else {
        Err(String::from_utf8_lossy(&output.stderr).to_string())
    }
}

fn chrono_now_str() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let s = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    s.to_string()
}
