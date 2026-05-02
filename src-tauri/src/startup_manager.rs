// Startup Manager — 管理 ~/Library/LaunchAgents 和登录项
//
// 功能：
//   - 扫描所有 plist + 登录项
//   - 解析 ProgramArguments，识别失效路径、.bak 备份
//   - 启用/停用：launchctl bootstrap/bootout
//   - 删除：mv 到 ~/Documents/trashllm/launchagents-<ts>/（遵循删除保护）

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use tokio::process::Command;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct StartupItem {
    pub kind: String,          // "launch_agent" / "login_item"
    pub filename: String,       // plist 文件名 或 登录项显示名
    pub path: String,           // 完整路径
    pub label: String,          // Label key
    pub program: String,        // 第一个 ProgramArgument
    pub program_args: Vec<String>,
    pub run_at_load: bool,
    pub keep_alive: bool,
    pub running_pid: Option<u32>,
    pub issues: Vec<String>,    // "program_missing" / "is_backup" / "duplicate_label"
    pub system_level: bool,     // /Library/LaunchAgents
}

pub async fn scan_startup_items() -> Vec<StartupItem> {
    let mut items = Vec::new();
    let mut seen_labels: HashMap<String, u32> = HashMap::new();

    // 用户级
    if let Some(home) = dirs::home_dir() {
        let dir = home.join("Library/LaunchAgents");
        scan_plist_dir(&dir, false, &mut items).await;
    }
    // 系统级（只读）
    scan_plist_dir(&PathBuf::from("/Library/LaunchAgents"), true, &mut items).await;

    // launchctl list
    let pids = read_launchctl_pids().await;
    for item in items.iter_mut() {
        item.running_pid = pids.get(&item.label).copied();
        *seen_labels.entry(item.label.clone()).or_insert(0) += 1;
    }
    for item in items.iter_mut() {
        if seen_labels.get(&item.label).copied().unwrap_or(0) > 1 {
            item.issues.push("duplicate_label".into());
        }
    }

    // 登录项
    items.extend(scan_login_items().await);

    items
}

async fn scan_plist_dir(dir: &PathBuf, system_level: bool, out: &mut Vec<StartupItem>) {
    let entries = match std::fs::read_dir(dir) { Ok(e) => e, Err(_) => return };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = path.file_name().unwrap_or_default().to_string_lossy().to_string();
        // 支持 .plist 和 .plist.bak*
        let is_plist = name.ends_with(".plist");
        let is_backup = name.contains(".plist.bak") || name.contains(".plist.old");
        if !is_plist && !is_backup { continue; }

        let item = parse_plist(&path, system_level).await;
        out.push(item);
    }
}

async fn parse_plist(path: &PathBuf, system_level: bool) -> StartupItem {
    let filename = path.file_name().unwrap_or_default().to_string_lossy().to_string();
    let mut issues = Vec::new();
    let is_backup = filename.contains(".bak") || filename.contains(".old");
    if is_backup { issues.push("is_backup".into()); }

    // 用 plutil 转 JSON
    let output = Command::new("/usr/bin/plutil")
        .args(["-convert", "json", "-o", "-", path.to_str().unwrap_or("")])
        .output()
        .await;

    let mut label = filename.replace(".plist", "").replace(".bak", "").replace(".old", "");
    let mut program = String::new();
    let mut program_args: Vec<String> = Vec::new();
    let mut run_at_load = false;
    let mut keep_alive = false;

    if let Ok(o) = output {
        if o.status.success() {
            if let Ok(json) = serde_json::from_slice::<serde_json::Value>(&o.stdout) {
                if let Some(l) = json.get("Label").and_then(|v| v.as_str()) {
                    label = l.to_string();
                }
                if let Some(p) = json.get("Program").and_then(|v| v.as_str()) {
                    program = p.to_string();
                }
                if let Some(args) = json.get("ProgramArguments").and_then(|v| v.as_array()) {
                    program_args = args.iter()
                        .filter_map(|v| v.as_str().map(String::from))
                        .collect();
                    if program.is_empty() && !program_args.is_empty() {
                        program = program_args[0].clone();
                    }
                }
                run_at_load = json.get("RunAtLoad").and_then(|v| v.as_bool()).unwrap_or(false);
                keep_alive = match json.get("KeepAlive") {
                    Some(v) if v.is_object() => true,
                    Some(v) if v.is_boolean() => v.as_bool().unwrap_or(false),
                    _ => false,
                };
            }
        }
    }

    // 检查 program 是否存在
    if !program.is_empty() && !is_backup {
        let prog_path = std::path::Path::new(&program);
        if !prog_path.exists() {
            issues.push("program_missing".into());
        }
    }

    StartupItem {
        kind: "launch_agent".into(),
        filename,
        path: path.to_string_lossy().to_string(),
        label,
        program,
        program_args,
        run_at_load,
        keep_alive,
        running_pid: None,
        issues,
        system_level,
    }
}

async fn read_launchctl_pids() -> HashMap<String, u32> {
    let mut out = HashMap::new();
    let output = match Command::new("/bin/launchctl").arg("list").output().await {
        Ok(o) => o,
        Err(_) => return out,
    };
    let text = String::from_utf8_lossy(&output.stdout).to_string();
    for line in text.lines().skip(1) {
        let cols: Vec<&str> = line.split_whitespace().collect();
        if cols.len() >= 3 {
            if let Ok(pid) = cols[0].parse::<u32>() {
                out.insert(cols[2].to_string(), pid);
            }
        }
    }
    out
}

async fn scan_login_items() -> Vec<StartupItem> {
    let mut out = Vec::new();
    let script = r#"tell application "System Events" to get the name of every login item"#;
    let output = Command::new("/usr/bin/osascript").args(["-e", script]).output().await;
    if let Ok(o) = output {
        if o.status.success() {
            let names = String::from_utf8_lossy(&o.stdout).trim().to_string();
            for name in names.split(", ") {
                if name.is_empty() { continue; }
                out.push(StartupItem {
                    kind: "login_item".into(),
                    filename: name.to_string(),
                    path: String::new(),
                    label: name.to_string(),
                    program: String::new(),
                    program_args: vec![],
                    run_at_load: true,
                    keep_alive: false,
                    running_pid: None,
                    issues: vec![],
                    system_level: false,
                });
            }
        }
    }
    out
}

/// 停用 LaunchAgent（launchctl bootout）
pub async fn disable_launch_agent(plist_path: &str) -> Result<String, String> {
    let uid = unsafe { libc::getuid() };
    let domain = format!("gui/{}", uid);
    let output = Command::new("/bin/launchctl")
        .args(["bootout", &domain, plist_path])
        .output()
        .await
        .map_err(|e| e.to_string())?;
    if output.status.success() {
        Ok("已停用".into())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).to_string())
    }
}

/// 启用 LaunchAgent
pub async fn enable_launch_agent(plist_path: &str) -> Result<String, String> {
    let uid = unsafe { libc::getuid() };
    let domain = format!("gui/{}", uid);
    let output = Command::new("/bin/launchctl")
        .args(["bootstrap", &domain, plist_path])
        .output()
        .await
        .map_err(|e| e.to_string())?;
    if output.status.success() {
        Ok("已启用".into())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).to_string())
    }
}

/// 删除 LaunchAgent（mv 到 trashllm，遵循删除保护）
pub async fn trash_launch_agent(plist_path: &str) -> Result<String, String> {
    let home = dirs::home_dir().ok_or("找不到 home")?;
    let ts = chrono_now();
    let trash_dir = home.join(format!("Documents/trashllm/launchagents-{}", ts));
    std::fs::create_dir_all(&trash_dir).map_err(|e| e.to_string())?;

    let src = std::path::Path::new(plist_path);
    let filename = src.file_name().ok_or("无效路径")?;
    let dst = trash_dir.join(filename);

    // 先尝试停用（忽略错误，可能本来就没加载）
    let _ = disable_launch_agent(plist_path).await;

    std::fs::rename(src, &dst).map_err(|e| e.to_string())?;
    Ok(format!("已移至 {}", dst.display()))
}

fn chrono_now() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    format!("{}", secs)
}

/// 批量清理所有 .bak 备份
pub async fn clean_backup_plists() -> Result<Vec<String>, String> {
    let home = dirs::home_dir().ok_or("找不到 home")?;
    let dir = home.join("Library/LaunchAgents");
    let entries = std::fs::read_dir(&dir).map_err(|e| e.to_string())?;
    let mut cleaned = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let name = path.file_name().unwrap_or_default().to_string_lossy().to_string();
        if name.contains(".plist.bak") || name.contains(".plist.old") {
            if let Ok(msg) = trash_launch_agent(&path.to_string_lossy()).await {
                cleaned.push(format!("{}: {}", name, msg));
            }
        }
    }
    Ok(cleaned)
}
