// System Updates — 检查 macOS / Homebrew / Mac App Store / npm / pip 的可用更新

use serde::{Deserialize, Serialize};
use tokio::process::Command;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct UpdateItem {
    pub source: String,       // "macOS" / "Homebrew" / "MAS" / "pnpm global" / "pipx"
    pub name: String,
    pub current: String,
    pub available: String,
    pub description: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct UpdateSummary {
    pub items: Vec<UpdateItem>,
    pub checks: Vec<CheckStatus>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CheckStatus {
    pub source: String,
    pub ok: bool,
    pub message: String,
}

fn find_bin(names: &[&str]) -> Option<String> {
    for name in names {
        for dir in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"] {
            let p = format!("{}/{}", dir, name);
            if std::path::Path::new(&p).exists() {
                return Some(p);
            }
        }
    }
    None
}

pub async fn check_updates() -> UpdateSummary {
    let mut items = Vec::new();
    let mut checks = Vec::new();

    // macOS（不联网只看缓存）
    match check_macos_updates().await {
        Ok(v) => { items.extend(v); checks.push(CheckStatus { source: "macOS".into(), ok: true, message: "完成".into() }); }
        Err(e) => checks.push(CheckStatus { source: "macOS".into(), ok: false, message: e }),
    }

    // Homebrew
    match check_brew_updates().await {
        Ok(v) => { items.extend(v); checks.push(CheckStatus { source: "Homebrew".into(), ok: true, message: "完成".into() }); }
        Err(e) => checks.push(CheckStatus { source: "Homebrew".into(), ok: false, message: e }),
    }

    // MAS (Mac App Store)
    match check_mas_updates().await {
        Ok(v) => { items.extend(v); checks.push(CheckStatus { source: "MAS".into(), ok: true, message: "完成".into() }); }
        Err(e) => checks.push(CheckStatus { source: "MAS".into(), ok: false, message: e }),
    }

    // pnpm global（太慢，跳过外部网络；只看 outdated 缓存）
    match check_pnpm_global().await {
        Ok(v) => { items.extend(v); checks.push(CheckStatus { source: "pnpm global".into(), ok: true, message: "完成".into() }); }
        Err(e) => checks.push(CheckStatus { source: "pnpm global".into(), ok: false, message: e }),
    }

    UpdateSummary { items, checks }
}

async fn check_macos_updates() -> Result<Vec<UpdateItem>, String> {
    let output = Command::new("/usr/sbin/softwareupdate")
        .args(["-l", "--no-scan"])  // 不联网，只看缓存
        .output().await
        .map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&output.stdout).to_string()
        + &String::from_utf8_lossy(&output.stderr).to_string();

    let mut items = Vec::new();
    // softwareupdate 输出格式 "* Label: xxx"  "    Title: xxx, Version: xxx, Size: xxx"
    let mut pending_title: Option<String> = None;
    for line in text.lines() {
        let t = line.trim();
        if t.starts_with("* Label:") {
            pending_title = Some(t.trim_start_matches("* Label:").trim().to_string());
        } else if t.starts_with("Title:") {
            if let Some(label) = pending_title.take() {
                items.push(UpdateItem {
                    source: "macOS".into(),
                    name: label,
                    current: String::new(),
                    available: String::new(),
                    description: t.to_string(),
                });
            }
        }
    }
    Ok(items)
}

async fn check_brew_updates() -> Result<Vec<UpdateItem>, String> {
    let brew = find_bin(&["brew"]).ok_or("未找到 brew")?;
    // brew outdated --json=v2（不联网只用本地缓存）
    let output = Command::new(&brew)
        .args(["outdated", "--json=v2"])
        .output().await
        .map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&output.stdout);
    let json: serde_json::Value = serde_json::from_str(&text).unwrap_or(serde_json::json!({}));
    let mut items = Vec::new();
    for kind in ["formulae", "casks"] {
        if let Some(arr) = json.get(kind).and_then(|v| v.as_array()) {
            for it in arr {
                let name = it.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let installed = it.get("installed_versions").and_then(|v| v.as_array())
                    .and_then(|a| a.last()).and_then(|v| v.as_str()).unwrap_or("").to_string();
                let current = it.get("current_version").and_then(|v| v.as_str())
                    .unwrap_or_else(||
                        it.get("current_version").and_then(|v| v.as_str()).unwrap_or("")
                    ).to_string();
                items.push(UpdateItem {
                    source: format!("Homebrew {}", kind),
                    name,
                    current: installed,
                    available: current,
                    description: String::new(),
                });
            }
        }
    }
    Ok(items)
}

async fn check_mas_updates() -> Result<Vec<UpdateItem>, String> {
    let mas = find_bin(&["mas"]).ok_or("未安装 mas-cli")?;
    let output = Command::new(&mas).arg("outdated").output().await
        .map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&output.stdout);
    let mut items = Vec::new();
    for line in text.lines() {
        let cols: Vec<&str> = line.splitn(3, ' ').collect();
        if cols.len() < 3 { continue; }
        items.push(UpdateItem {
            source: "Mac App Store".into(),
            name: cols[1].to_string(),
            current: String::new(),
            available: cols[2].to_string(),
            description: String::new(),
        });
    }
    Ok(items)
}

async fn check_pnpm_global() -> Result<Vec<UpdateItem>, String> {
    let pnpm = find_bin(&["pnpm"]).ok_or("未安装 pnpm")?;
    let output = tokio::time::timeout(
        std::time::Duration::from_secs(15),
        Command::new(&pnpm).args(["-g", "outdated", "--format", "json"]).output()
    ).await.map_err(|_| "pnpm outdated 超时".to_string())?
       .map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&output.stdout);
    let json: serde_json::Value = serde_json::from_str(&text).unwrap_or(serde_json::json!({}));
    let mut items = Vec::new();
    if let Some(obj) = json.as_object() {
        for (name, cfg) in obj {
            items.push(UpdateItem {
                source: "pnpm global".into(),
                name: name.clone(),
                current: cfg.get("current").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                available: cfg.get("latest").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                description: String::new(),
            });
        }
    }
    Ok(items)
}

pub async fn brew_upgrade() -> Result<String, String> {
    let brew = find_bin(&["brew"]).ok_or("未找到 brew")?;
    let output = Command::new(&brew).arg("upgrade").output().await
        .map_err(|e| e.to_string())?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).to_string())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).to_string())
    }
}
