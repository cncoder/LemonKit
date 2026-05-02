// Git Repos — 扫描本机 git 仓库的同步/工作树状态

use serde::{Deserialize, Serialize};
use std::path::Path;
use tokio::process::Command;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct GitRepo {
    pub path: String,
    pub name: String,
    pub branch: String,
    pub remote: String,
    pub uncommitted: u32,     // 工作树未提交变更数
    pub untracked: u32,
    pub ahead: u32,           // 比远程多的 commit
    pub behind: u32,          // 少的
    pub last_commit_days: u64,
    pub warnings: Vec<String>,
}

pub async fn scan_git_repos() -> Vec<GitRepo> {
    let home = match dirs::home_dir() { Some(h) => h, None => return vec![] };
    let mut repos = Vec::new();

    for root_name in ["code", "Documents", "Projects"] {
        let root = home.join(root_name);
        if !root.exists() { continue; }
        find_repos(&root, &mut repos, 0).await;
        if repos.len() > 100 { break; }
    }

    repos.sort_by(|a, b| {
        let a_dirty = a.uncommitted + a.untracked;
        let b_dirty = b.uncommitted + b.untracked;
        b_dirty.cmp(&a_dirty)
            .then_with(|| b.ahead.cmp(&a.ahead))
    });
    repos
}

async fn find_repos(dir: &Path, out: &mut Vec<GitRepo>, depth: u32) {
    if depth > 4 { return; }
    if out.len() > 100 { return; }
    let entries = match std::fs::read_dir(dir) { Ok(e) => e, Err(_) => return };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() { continue; }
        let name = path.file_name().and_then(|s| s.to_str()).unwrap_or("");

        if path.join(".git").exists() {
            if let Some(repo) = inspect_repo(&path).await {
                out.push(repo);
            }
            continue; // 不往子目录钻
        }

        // 跳过 node_modules 等
        if matches!(name, "node_modules" | ".venv" | "venv" | "target" | "dist" | ".next" | "trashllm") {
            continue;
        }
        if name.starts_with('.') { continue; }

        Box::pin(find_repos(&path, out, depth + 1)).await;
    }
}

async fn git_cmd(path: &Path, args: &[&str]) -> String {
    let out = match Command::new("/usr/bin/git")
        .current_dir(path)
        .args(args)
        .output().await {
        Ok(o) => o,
        Err(_) => return String::new(),
    };
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

async fn inspect_repo(path: &Path) -> Option<GitRepo> {
    let branch = git_cmd(path, &["branch", "--show-current"]).await;
    let remote = git_cmd(path, &["remote", "get-url", "origin"]).await;

    // status --porcelain
    let status_out = Command::new("/usr/bin/git")
        .current_dir(path)
        .args(["status", "--porcelain"])
        .output().await.ok()?;
    let status_text = String::from_utf8_lossy(&status_out.stdout);
    let (mut uncommitted, mut untracked) = (0u32, 0u32);
    for line in status_text.lines() {
        if line.starts_with("??") { untracked += 1; }
        else if !line.is_empty() { uncommitted += 1; }
    }

    // ahead/behind
    let (mut ahead, mut behind) = (0u32, 0u32);
    if !branch.is_empty() {
        let counts = Command::new("/usr/bin/git")
            .current_dir(path)
            .args(["rev-list", "--left-right", "--count", &format!("origin/{branch}...HEAD")])
            .output().await.ok()?;
        let text = String::from_utf8_lossy(&counts.stdout).trim().to_string();
        let parts: Vec<&str> = text.split_whitespace().collect();
        if parts.len() == 2 {
            behind = parts[0].parse().unwrap_or(0);
            ahead = parts[1].parse().unwrap_or(0);
        }
    }

    // last commit time
    let last_ts_str = git_cmd(path, &["log", "-1", "--format=%ct"]).await;
    let last_ts: u64 = last_ts_str.parse().unwrap_or(0);
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let last_commit_days = if last_ts > 0 { (now - last_ts) / 86400 } else { 9999 };

    let mut warnings = Vec::new();
    if uncommitted > 20 { warnings.push(format!("{} 个未提交变更", uncommitted)); }
    if ahead > 5 { warnings.push(format!("领先远程 {} commit", ahead)); }
    if last_commit_days > 180 { warnings.push(format!("{} 天未更新", last_commit_days)); }

    let name = path.file_name().unwrap_or_default().to_string_lossy().to_string();
    Some(GitRepo {
        path: path.to_string_lossy().to_string(),
        name, branch, remote,
        uncommitted, untracked, ahead, behind,
        last_commit_days, warnings,
    })
}
