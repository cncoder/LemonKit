use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tokio::process::Command;

fn find_mo() -> PathBuf {
    for path in ["/opt/homebrew/bin/mo", "/usr/local/bin/mo"] {
        if std::path::Path::new(path).exists() {
            return PathBuf::from(path);
        }
    }
    PathBuf::from("mo")
}

fn strip_ansi(s: &str) -> String {
    let re = regex::Regex::new(r"\x1B\[[0-9;]*[A-Za-z]").unwrap_or_else(|_| regex::Regex::new("").unwrap());
    re.replace_all(s, "").to_string()
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CleanupItem {
    pub category: String,
    pub description: String,
    pub size_display: String,
    pub size_bytes: u64,
    pub item_count: u32,
    pub risk: String,
    pub selected: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct MoleCleanResult {
    pub freed_space: String,
    pub items_cleaned: u32,
    pub free_now: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct LargeFile {
    pub path: String,
    pub name: String,
    pub size_bytes: u64,
    pub size_display: String,
    pub parent: String,
    pub icon: String,
}

fn parse_size(s: &str) -> u64 {
    let s = s.trim().to_lowercase();
    let multipliers: &[(&str, f64)] = &[
        ("tb", 1_099_511_627_776.0),
        ("gb", 1_073_741_824.0),
        ("mb", 1_048_576.0),
        ("kb", 1_024.0),
    ];
    for (suffix, mult) in multipliers {
        if s.ends_with(suffix) {
            let num_str = s[..s.len() - suffix.len()].trim();
            if let Ok(val) = num_str.parse::<f64>() {
                return (val * mult) as u64;
            }
        }
    }
    s.parse::<u64>().unwrap_or(0)
}

fn format_size(bytes: u64) -> String {
    let units = [
        ("TB", 1_099_511_627_776_u64),
        ("GB", 1_073_741_824),
        ("MB", 1_048_576),
        ("KB", 1_024),
    ];
    for (unit, threshold) in units {
        if bytes >= threshold {
            let val = bytes as f64 / threshold as f64;
            return if val >= 100.0 {
                format!("{:.0} {}", val, unit)
            } else if val >= 10.0 {
                format!("{:.1} {}", val, unit)
            } else {
                format!("{:.2} {}", val, unit)
            };
        }
    }
    format!("{} B", bytes)
}

fn risk_for_category(cat: &str) -> &'static str {
    let lower = cat.to_lowercase();
    if lower.contains("system") { return "caution"; }
    if lower.contains("orphan") { return "warning"; }
    "safe"
}

fn icon_for_ext(ext: &str) -> &'static str {
    match ext {
        "mp4" | "mov" | "avi" | "mkv" => "film",
        "jpg" | "jpeg" | "png" | "heic" | "gif" | "webp" => "image",
        "mp3" | "wav" | "flac" | "m4a" => "music",
        "zip" | "tar" | "gz" | "dmg" | "pkg" => "archive",
        "app" => "app-window",
        "pdf" => "file-text",
        _ => "file",
    }
}

pub async fn scan_cleanable() -> Result<Vec<CleanupItem>, Box<dyn std::error::Error + Send + Sync>> {
    let output = Command::new(find_mo())
        .args(["clean", "--dry-run"])
        .output()
        .await?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let text = strip_ansi(&stdout);

    let mut items = Vec::new();
    let mut current_category = String::new();

    for line in text.lines() {
        let trimmed = line.trim();

        // 分类标题: "➤ User essentials"
        if trimmed.contains('➤') {
            current_category = trimmed.replace('➤', "").trim().to_string();
        }

        // 可清理项: "→ Chrome cache 3 items, 1.73GB dry"
        if trimmed.contains('→') && trimmed.contains("dry") {
            let content = trimmed.replace('→', "").trim().to_string();
            let parts: Vec<&str> = content.splitn(2, ',').collect();
            let name_part = parts[0].trim();

            // 提取项目数
            let mut item_count: u32 = 0;
            let re_items = regex::Regex::new(r"(\d+)\s+items?").ok();
            let name = if let Some(ref re) = re_items {
                if let Some(caps) = re.captures(name_part) {
                    item_count = caps[1].parse().unwrap_or(0);
                    name_part[..caps.get(0).unwrap().start()].trim().to_string()
                } else {
                    name_part.to_string()
                }
            } else {
                name_part.to_string()
            };

            // 提取大小
            let size_str = if parts.len() > 1 {
                parts[1].replace("dry", "").trim().to_string()
            } else {
                let re_size = regex::Regex::new(r"[\d.]+\s*[KMGT]?B").ok();
                re_size
                    .and_then(|re| re.find(name_part).map(|m| m.as_str().to_string()))
                    .unwrap_or_default()
            };

            let size_bytes = parse_size(&size_str);

            items.push(CleanupItem {
                category: current_category.clone(),
                description: name,
                size_display: size_str,
                size_bytes,
                item_count,
                risk: risk_for_category(&current_category).to_string(),
                selected: true,
            });
        }
    }

    items.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    Ok(items)
}

pub async fn execute_clean() -> Result<MoleCleanResult, Box<dyn std::error::Error + Send + Sync>> {
    let output = Command::new(find_mo())
        .args(["clean"])
        .output()
        .await?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let text = strip_ansi(&stdout);

    let mut freed = String::from("0");
    let mut cleaned: u32 = 0;
    let mut free_now = String::new();

    for line in text.lines() {
        if line.contains("Space freed:") {
            if let Some(pos) = line.find("Space freed:") {
                let after = &line[pos + 12..];
                freed = after.split('|').next().unwrap_or("0").trim().to_string();
            }
        }
        if line.contains("Items cleaned:") {
            if let Some(pos) = line.find("Items cleaned:") {
                let after = &line[pos + 14..];
                let num_str = after.split('|').next().unwrap_or("0").trim();
                cleaned = num_str.parse().unwrap_or(0);
            }
        }
        if line.contains("Free space now:") {
            if let Some(pos) = line.find("Free space now:") {
                free_now = line[pos + 15..].trim().to_string();
            }
        }
    }

    Ok(MoleCleanResult {
        freed_space: freed,
        items_cleaned: cleaned,
        free_now,
    })
}

pub async fn get_status_json() -> Result<serde_json::Value, Box<dyn std::error::Error + Send + Sync>> {
    let output = Command::new(find_mo())
        .args(["status", "--json"])
        .output()
        .await?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let json: serde_json::Value = serde_json::from_str(&stdout)?;
    Ok(json)
}

pub async fn scan_large_files(min_size_mb: u64) -> Result<Vec<LargeFile>, Box<dyn std::error::Error + Send + Sync>> {
    let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/Users"));
    let home_str = home.to_string_lossy().to_string();

    let output = Command::new("find")
        .args([
            &home_str,
            "-maxdepth", "6",
            "-size", &format!("+{}M", min_size_mb),
            "-type", "f",
            "-not", "-path", "*/Library/*",
            "-not", "-path", "*/.git/*",
            "-not", "-path", "*/node_modules/*",
            "-not", "-path", "*/.Trash/*",
        ])
        .output()
        .await?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut files = Vec::new();

    for line in stdout.lines() {
        let path = line.trim();
        if path.is_empty() { continue; }

        let metadata = match tokio::fs::metadata(path).await {
            Ok(m) => m,
            Err(_) => continue,
        };

        let size = metadata.len();
        if size < min_size_mb * 1_048_576 { continue; }

        let path_obj = std::path::Path::new(path);
        let name = path_obj.file_name().unwrap_or_default().to_string_lossy().to_string();
        let parent = path_obj.parent().unwrap_or(path_obj).to_string_lossy().to_string();
        let ext = path_obj.extension().unwrap_or_default().to_string_lossy().to_lowercase();

        files.push(LargeFile {
            path: path.to_string(),
            name,
            size_bytes: size,
            size_display: format_size(size),
            parent,
            icon: icon_for_ext(&ext).to_string(),
        });
    }

    files.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    files.truncate(100);
    Ok(files)
}
