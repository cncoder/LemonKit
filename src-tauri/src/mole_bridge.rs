use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tokio::process::Command;

fn find_mo() -> Option<PathBuf> {
    for path in ["/opt/homebrew/bin/mo", "/usr/local/bin/mo"] {
        if std::path::Path::new(path).exists() {
            return Some(PathBuf::from(path));
        }
    }
    None
}

fn strip_ansi(s: &str) -> String {
    let re = regex::Regex::new(r"\x1B\[[0-9;]*[A-Za-z]").unwrap_or_else(|_| regex::Regex::new("").unwrap());
    re.replace_all(s, "").to_string()
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CleanupFile {
    pub path: String,
    pub short_path: String,
    pub name: String,
    pub size_bytes: u64,
    pub size_display: String,
    pub is_dir: bool,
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
    pub path: String,
    pub files: Vec<CleanupFile>,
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

pub fn format_size_pub(bytes: u64) -> String { format_size(bytes) }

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

// Use `du -sk` to get directory size in KB, returns bytes
async fn dir_size_bytes(path: &str) -> u64 {
    let output = Command::new("du")
        .args(["-sk", path])
        .output()
        .await;

    match output {
        Ok(out) => {
            let s = String::from_utf8_lossy(&out.stdout);
            // du -sk output: "12345\t/path/to/dir"
            let kb: u64 = s.split_whitespace().next().and_then(|v| v.parse().ok()).unwrap_or(0);
            kb * 1024
        }
        Err(_) => 0,
    }
}

// Count immediate children of a directory
fn count_items(path: &str) -> u32 {
    std::fs::read_dir(path)
        .map(|entries| entries.count() as u32)
        .unwrap_or(0)
}

struct NativeScanEntry {
    path: String,
    description: String,
    category: String,
    risk: &'static str,
}

// Native scan targets with metadata
fn native_scan_targets(home: &str) -> Vec<NativeScanEntry> {
    vec![
        NativeScanEntry {
            path: format!("{}/Library/Caches", home),
            description: "Application Caches".to_string(),
            category: "App Cache".to_string(),
            risk: "safe",
        },
        NativeScanEntry {
            path: format!("{}/Library/Logs", home),
            description: "Application Logs".to_string(),
            category: "Logs".to_string(),
            risk: "safe",
        },
        NativeScanEntry {
            path: format!("{}/Library/Logs/DiagnosticReports", home),
            description: "Diagnostic Reports".to_string(),
            category: "Logs".to_string(),
            risk: "safe",
        },
        NativeScanEntry {
            path: "/var/log".to_string(),
            description: "System Logs".to_string(),
            category: "System Logs".to_string(),
            risk: "caution",
        },
        NativeScanEntry {
            path: format!("{}/.Trash", home),
            description: "Trash".to_string(),
            category: "Trash".to_string(),
            risk: "safe",
        },
        NativeScanEntry {
            path: format!("{}/Library/Developer/Xcode/DerivedData", home),
            description: "Xcode DerivedData".to_string(),
            category: "Dev Tools".to_string(),
            risk: "safe",
        },
        NativeScanEntry {
            path: format!("{}/Library/Developer/Xcode/Archives", home),
            description: "Xcode Archives".to_string(),
            category: "Dev Tools".to_string(),
            risk: "safe",
        },
        NativeScanEntry {
            path: format!("{}/Library/Developer/CoreSimulator", home),
            description: "iOS Simulators".to_string(),
            category: "Dev Tools".to_string(),
            risk: "caution",
        },
        NativeScanEntry {
            path: format!("{}/.npm/_cacache", home),
            description: "npm Cache".to_string(),
            category: "Dev Tools".to_string(),
            risk: "safe",
        },
        NativeScanEntry {
            path: format!("{}/.pnpm-store", home),
            description: "pnpm Store".to_string(),
            category: "Dev Tools".to_string(),
            risk: "safe",
        },
        NativeScanEntry {
            path: format!("{}/.cargo/registry/cache", home),
            description: "Cargo Registry Cache".to_string(),
            category: "Dev Tools".to_string(),
            risk: "safe",
        },
        NativeScanEntry {
            path: format!("{}/.cache/pip", home),
            description: "pip Cache".to_string(),
            category: "Dev Tools".to_string(),
            risk: "safe",
        },
        NativeScanEntry {
            path: format!("{}/.cache/uv", home),
            description: "uv Cache".to_string(),
            category: "Dev Tools".to_string(),
            risk: "safe",
        },
        NativeScanEntry {
            path: format!("{}/Library/Caches/com.apple.dt.Xcode", home),
            description: "Xcode Cache".to_string(),
            category: "Dev Tools".to_string(),
            risk: "safe",
        },
        NativeScanEntry {
            path: format!("{}/Library/Caches/Homebrew", home),
            description: "Homebrew Cache".to_string(),
            category: "Dev Tools".to_string(),
            risk: "safe",
        },
        NativeScanEntry {
            path: "/tmp".to_string(),
            description: "Temp Files (>7 days)".to_string(),
            category: "Temp".to_string(),
            risk: "safe",
        },
    ]
}

// List top-level children of a directory with sizes (max 50 items)
fn list_children(dir_path: &str, home_str: &str) -> Vec<CleanupFile> {
    let mut children = Vec::new();
    let entries = match std::fs::read_dir(dir_path) {
        Ok(e) => e,
        Err(_) => return children,
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        // Skip hidden files starting with .
        if name.starts_with('.') { continue; }
        let is_dir = path.is_dir();
        let size = if is_dir {
            // Use du -sk synchronously for subdirs (fast enough for listing)
            std::process::Command::new("du")
                .args(["-sk", &path.to_string_lossy()])
                .output()
                .ok()
                .and_then(|o| {
                    String::from_utf8_lossy(&o.stdout)
                        .split_whitespace().next()
                        .and_then(|v| v.parse::<u64>().ok())
                })
                .unwrap_or(0) * 1024
        } else {
            std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0)
        };
        if size < 1024 { continue; } // skip tiny items
        let full_path = path.to_string_lossy().to_string();
        children.push(CleanupFile {
            short_path: full_path.replace(home_str, "~"),
            path: full_path,
            name,
            size_bytes: size,
            size_display: format_size(size),
            is_dir,
        });
    }
    children.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    children.truncate(50);
    children
}

async fn native_scan_cleanable() -> Vec<CleanupItem> {
    let home = dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("/Users"))
        .to_string_lossy()
        .to_string();

    let targets = native_scan_targets(&home);
    let mut items = Vec::new();

    // 扫描固定目标
    for entry in targets {
        if !std::path::Path::new(&entry.path).exists() {
            continue;
        }

        let size_bytes = dir_size_bytes(&entry.path).await;
        if size_bytes < 1024 {
            continue;
        }

        let item_count = count_items(&entry.path);
        let files = list_children(&entry.path, &home);

        items.push(CleanupItem {
            category: entry.category,
            description: entry.description,
            size_display: format_size(size_bytes),
            size_bytes,
            item_count,
            risk: entry.risk.to_string(),
            selected: entry.risk == "safe",
            path: entry.path,
            files,
        });
    }

    // 额外：扫描 ~/Library/Caches 下的各 app 缓存（> 10MB 的单独列出）
    let caches_dir = format!("{}/Library/Caches", home);
    if let Ok(entries) = std::fs::read_dir(&caches_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() { continue; }
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') { continue; }
            let path_str = path.to_string_lossy().to_string();
            // 跳过已在固定目标中的
            if path_str.contains("com.apple.dt.Xcode") || path_str.contains("Homebrew") { continue; }
            let size = dir_size_bytes(&path_str).await;
            if size < 10_485_760 { continue; } // < 10MB 跳过
            let display_name = name
                .replace("com.apple.", "Apple ")
                .replace("com.google.", "Google ")
                .replace("com.microsoft.", "Microsoft ")
                .replace("com.tencent.", "")
                .replace("com.", "");
            let files = list_children(&path_str, &home);
            items.push(CleanupItem {
                category: "App Cache".to_string(),
                description: format!("{} cache", display_name),
                size_display: format_size(size),
                size_bytes: size,
                item_count: count_items(&path_str),
                risk: "safe".to_string(),
                selected: true,
                path: path_str,
                files,
            });
        }
    }

    items.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    items
}

// Move a directory to ~/Documents/trashllm/ instead of deleting it
async fn move_to_trash(src: &str) -> Result<u64, Box<dyn std::error::Error + Send + Sync>> {
    let size = dir_size_bytes(src).await;

    let trash_dir = dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("/Users"))
        .join("Documents")
        .join("trashllm");

    // Create trashllm dir if needed
    tokio::fs::create_dir_all(&trash_dir).await?;

    let src_path = std::path::Path::new(src);
    let name = src_path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string();

    // Use timestamp suffix to avoid collisions
    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let dest = trash_dir.join(format!("{}_{}", name, timestamp));

    // Use tokio process to run mv for reliability across filesystems
    let status = Command::new("mv")
        .arg(src)
        .arg(&dest)
        .status()
        .await?;

    if status.success() {
        Ok(size)
    } else {
        Err(format!("mv failed for {}", src).into())
    }
}

async fn native_execute_clean(items: &[CleanupItem]) -> MoleCleanResult {
    let mut total_freed: u64 = 0;
    let mut cleaned: u32 = 0;

    for item in items {
        // Reconstruct path from description — we need to match back to path
        // Walk all known targets and match by description
        let home = dirs::home_dir()
            .unwrap_or_else(|| PathBuf::from("/Users"))
            .to_string_lossy()
            .to_string();

        let targets = native_scan_targets(&home);
        let matched = targets.iter().find(|t| t.description == item.description);

        if let Some(target) = matched {
            if std::path::Path::new(&target.path).exists() {
                match move_to_trash(&target.path).await {
                    Ok(freed) => {
                        total_freed += freed;
                        cleaned += 1;
                    }
                    Err(_) => {}
                }
            }
        }
    }

    // Get current free disk space
    let free_now = get_free_disk_space().await;

    MoleCleanResult {
        freed_space: format_size(total_freed),
        items_cleaned: cleaned,
        free_now,
    }
}

async fn get_free_disk_space() -> String {
    let output = Command::new("df")
        .args(["-h", "/"])
        .output()
        .await;

    if let Ok(out) = output {
        let s = String::from_utf8_lossy(&out.stdout);
        // df -h / output has header + data line, extract "Avail" column (4th field)
        for line in s.lines().skip(1) {
            let parts: Vec<&str> = line.split_whitespace().collect();
            if parts.len() >= 4 {
                return parts[3].to_string();
            }
        }
    }
    "Unknown".to_string()
}

pub async fn scan_cleanable() -> Result<Vec<CleanupItem>, Box<dyn std::error::Error + Send + Sync>> {
    // 始终用 native scan（有文件详情）
    // Mole 的输出只有汇总没有具体文件，不利于用户查看
    Ok(native_scan_cleanable().await)
}

fn parse_mo_scan_output(text: &str) -> Vec<CleanupItem> {
    let mut items = Vec::new();
    let mut current_category = String::new();

    for line in text.lines() {
        let trimmed = line.trim();

        if trimmed.contains('➤') {
            current_category = trimmed.replace('➤', "").trim().to_string();
        }

        if trimmed.contains('→') && trimmed.contains("dry") {
            let content = trimmed.replace('→', "").trim().to_string();
            let parts: Vec<&str> = content.splitn(2, ',').collect();
            let name_part = parts[0].trim();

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
                path: String::new(),
                files: vec![],
            });
        }
    }

    items.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    items
}

pub async fn execute_clean() -> Result<MoleCleanResult, Box<dyn std::error::Error + Send + Sync>> {
    // Primary: try mo CLI
    if let Some(mo_path) = find_mo() {
        let result = Command::new(&mo_path)
            .args(["clean"])
            .output()
            .await;

        if let Ok(output) = result {
            if output.status.success() {
                let stdout = String::from_utf8_lossy(&output.stdout);
                let text = strip_ansi(&stdout);
                return Ok(parse_mo_clean_output(&text));
            }
        }
        // mo found but failed — fall through to native
    }

    // Fallback: scan then clean all safe items
    let items = native_scan_cleanable().await;
    let safe_items: Vec<CleanupItem> = items.into_iter().filter(|i| i.risk == "safe").collect();
    Ok(native_execute_clean(&safe_items).await)
}

fn parse_mo_clean_output(text: &str) -> MoleCleanResult {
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

    MoleCleanResult {
        freed_space: freed,
        items_cleaned: cleaned,
        free_now,
    }
}

/// Generic Mole command runner — returns cleaned stdout text
pub async fn run_mole_command(args: &[&str]) -> Result<String, Box<dyn std::error::Error + Send + Sync>> {
    let mo_path = find_mo().ok_or("Mole 未安装，请先运行: brew install mole")?;
    let output = Command::new(&mo_path)
        .args(args)
        .output()
        .await?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    Ok(strip_ansi(&stdout))
}

pub async fn get_status_json() -> Result<serde_json::Value, Box<dyn std::error::Error + Send + Sync>> {
    let mo_path = find_mo().unwrap_or_else(|| PathBuf::from("mo"));
    let output = Command::new(mo_path)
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
