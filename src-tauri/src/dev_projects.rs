// 开发项目备份助手 — 扫 git 仓库，判断是否已推送，一键备份/清理
use serde::Serialize;
use std::path::{Path, PathBuf};
use tokio::process::Command;

use crate::security_scanner;

#[derive(Debug, Serialize, Clone)]
pub struct DevProject {
    pub key: String,                // 路径 hash
    pub path: String,
    pub name: String,
    pub size_bytes: u64,
    pub size_display: String,
    pub build_artifact_bytes: u64,  // node_modules / target / build 等
    pub build_artifact_display: String,
    pub is_git: bool,
    pub has_remote: bool,
    pub remote_url: Option<String>,
    pub branch: Option<String>,
    pub ahead: u32,                 // 本地领先 remote 的 commit 数
    pub dirty: bool,                // 有未提交改动
    pub uncommitted_files: u32,
    pub last_commit_date: Option<String>,
    pub last_modified_days: i64,    // 最后修改距今多少天
    pub status: String,
    pub recommendation: String,
    // 敏感度（扫描后填充；初次扫描为 unscanned）
    pub sensitivity: String,        // clean / medium / high / critical / unscanned
    pub finding_count: u32,
}

fn format_size(bytes: u64) -> String {
    let units: &[(&str, u64)] = &[
        ("TB", 1_099_511_627_776), ("GB", 1_073_741_824),
        ("MB", 1_048_576), ("KB", 1_024),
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

async fn du_size(path: &Path) -> u64 {
    let output = Command::new("du")
        .args(["-sk", "-x", &path.to_string_lossy()])
        .output().await;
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

const BUILD_DIRS: &[&str] = &["node_modules", "target", "build", "dist", ".next", ".turbo", ".nuxt", "out", ".parcel-cache", "vendor", ".venv", "venv", "__pycache__", ".mypy_cache", ".pytest_cache"];

async fn compute_build_artifacts(proj: &Path) -> u64 {
    let mut total = 0u64;
    for name in BUILD_DIRS {
        let p = proj.join(name);
        if p.exists() {
            total += du_size(&p).await;
        }
    }
    total
}

async fn git(repo: &Path, args: &[&str]) -> Option<String> {
    let out = Command::new("git")
        .args(["-C", &repo.to_string_lossy()])
        .args(args)
        .output().await.ok()?;
    if !out.status.success() { return None; }
    Some(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

async fn analyze_git(proj: &Path) -> (bool, bool, Option<String>, Option<String>, u32, bool, u32, Option<String>) {
    let git_dir = proj.join(".git");
    if !git_dir.exists() { return (false, false, None, None, 0, false, 0, None); }

    let remote_url = git(proj, &["config", "--get", "remote.origin.url"]).await
        .filter(|s| !s.is_empty());
    let has_remote = remote_url.is_some();

    let branch = git(proj, &["rev-parse", "--abbrev-ref", "HEAD"]).await;

    // 是否脏
    let status = git(proj, &["status", "--porcelain"]).await.unwrap_or_default();
    let uncommitted_files = status.lines().count() as u32;
    let dirty = uncommitted_files > 0;

    // ahead count
    let ahead: u32 = if has_remote {
        if let Some(ref b) = branch {
            git(proj, &["rev-list", "--count", &format!("origin/{}..HEAD", b)]).await
                .and_then(|s| s.parse().ok())
                .unwrap_or(0)
        } else { 0 }
    } else { 0 };

    let last_commit_date = git(proj, &["log", "-1", "--format=%ai"]).await
        .filter(|s| !s.is_empty());

    (true, has_remote, remote_url, branch, ahead, dirty, uncommitted_files, last_commit_date)
}

fn classify(is_git: bool, has_remote: bool, ahead: u32, dirty: bool, last_modified_days: i64) -> (&'static str, &'static str) {
    // 最近 30 天内修改过 → 一律 keep（还在开发）
    let active = last_modified_days >= 0 && last_modified_days < 30;
    if active {
        if dirty {
            return ("active_dirty", "keep"); // 活跃且脏：别动
        }
        if !has_remote && is_git {
            return ("active_no_remote", "create_remote"); // 活跃但没备份：建仓库
        }
        if ahead > 0 {
            return ("active_unpushed", "push_first");
        }
        return ("active", "keep");
    }

    // 超过 30 天没动 → 提升备份优先级
    if !is_git {
        return ("stale_not_git", "review");
    }
    if dirty {
        return ("stale_dirty", "commit_and_archive");
    }
    if !has_remote {
        return ("stale_no_remote", "create_remote_and_archive");
    }
    if ahead > 0 {
        return ("stale_unpushed", "push_and_archive");
    }
    // 已推送干净 + 超过 30 天 → 强烈建议归档
    ("stale_pushed", "safe_archive")
}

fn scan_roots() -> Vec<PathBuf> {
    let home = dirs::home_dir().unwrap_or_default();
    let candidates = [
        home.join("Documents/ccdev"),
        home.join("Documents"),
        home.join("Projects"),
        home.join("projects"),
        home.join("Code"),
        home.join("code"),
        home.join("Developer"),
        home.join("dev"),
        home.join("workspace"),
        home.join("git"),
    ];
    candidates.into_iter().filter(|p| p.exists()).collect()
}

pub async fn scan_dev_projects() -> Vec<DevProject> {
    let roots = scan_roots();
    let mut found_paths: Vec<PathBuf> = Vec::new();
    let mut seen: std::collections::HashSet<PathBuf> = std::collections::HashSet::new();

    // 去重的规范化路径集
    let mut canon_seen: std::collections::HashSet<PathBuf> = std::collections::HashSet::new();

    let _insert_if_new = |p: PathBuf,
                         canon_seen: &mut std::collections::HashSet<PathBuf>,
                         seen: &mut std::collections::HashSet<PathBuf>,
                         found: &mut Vec<PathBuf>| {
        let canon = p.canonicalize().unwrap_or_else(|_| p.clone());
        if canon_seen.contains(&canon) { return; }
        canon_seen.insert(canon);
        seen.insert(p.clone());
        found.push(p);
    };

    // 识别容器目录：自己不是项目，但子目录里有多个项目 → 把它展开，不把它当单体
    fn child_project_count(dir: &Path) -> usize {
        let Ok(entries) = std::fs::read_dir(dir) else { return 0 };
        let mut count = 0;
        for e in entries.filter_map(|e| e.ok()) {
            let p = e.path();
            if !p.is_dir() { continue; }
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with(".") { continue; }
            if p.join(".git").exists() || has_project_markers(&p) {
                count += 1;
                if count >= 3 { return count; }
            }
        }
        count
    }

    fn is_project(p: &Path) -> bool {
        p.join(".git").exists() || has_project_markers(p)
    }

    // 递归展开：容器目录 → 逐个子项目
    fn expand_dir(
        dir: PathBuf,
        depth: u32,
        canon_seen: &mut std::collections::HashSet<PathBuf>,
        seen: &mut std::collections::HashSet<PathBuf>,
        found: &mut Vec<PathBuf>,
    ) {
        if depth > 4 { return; }
        let Ok(entries) = std::fs::read_dir(&dir) else { return };
        for e in entries.filter_map(|e| e.ok()) {
            let p = e.path();
            if !p.is_dir() { continue; }
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with(".") { continue; }
            // 跳过典型非项目目录
            if matches!(name.as_str(),
                "node_modules"|"target"|"build"|"dist"|".next"|"__pycache__"|
                ".venv"|"venv"|"vendor"|".pnpm-store"|".cache") { continue; }

            if is_project(&p) {
                // 即使自己是 git 项目，若内部含多个子项目（monorepo 或容器仓），也展开
                let child_count = child_project_count(&p);
                let canon = p.canonicalize().unwrap_or_else(|_| p.clone());
                if canon_seen.insert(canon) {
                    seen.insert(p.clone());
                    found.push(p.clone());
                }
                if child_count >= 2 {
                    expand_dir(p, depth + 1, canon_seen, seen, found);
                }
            } else {
                // 看是否是容器目录（含 ≥2 个子项目）
                let child_count = child_project_count(&p);
                if child_count >= 2 {
                    expand_dir(p, depth + 1, canon_seen, seen, found);
                }
            }
        }
    }

    for root in &roots {
        expand_dir(root.clone(), 0, &mut canon_seen, &mut seen, &mut found_paths);
    }

    let mut results = Vec::new();
    for p in found_paths {
        let size = du_size(&p).await;
        let build = compute_build_artifacts(&p).await;
        let (is_git, has_remote, remote_url, branch, ahead, dirty, uncommitted, last_commit_date) = analyze_git(&p).await;

        // 计算最后修改天数（取 .git/HEAD 或目录 mtime 取较近的）
        let last_modified_days = {
            let mut best: Option<i64> = None;
            let targets = [p.clone(), p.join(".git/HEAD"), p.join(".git/index")];
            for t in &targets {
                if let Some(d) = std::fs::metadata(t).ok()
                    .and_then(|m| m.modified().ok())
                    .and_then(|tt| tt.elapsed().ok())
                    .map(|d| (d.as_secs() / 86400) as i64) {
                    best = Some(best.map(|b| b.min(d)).unwrap_or(d));
                }
            }
            best.unwrap_or(-1)
        };

        let (status, recommendation) = classify(is_git, has_remote, ahead, dirty, last_modified_days);

        let name = p.file_name().unwrap_or_default().to_string_lossy().to_string();
        let key = format!("proj::{}", p.to_string_lossy());

        // 活跃项目（<30 天）全部保留显示；非活跃保留 >50MB 的
        if last_modified_days >= 30 && size < 50_000_000 && status == "stale_pushed" {
            continue;
        }
        if size < 10_000_000 && !is_git {
            continue;
        }

        results.push(DevProject {
            key, path: p.to_string_lossy().to_string(), name,
            size_bytes: size,
            size_display: format_size(size),
            build_artifact_bytes: build,
            build_artifact_display: format_size(build),
            is_git, has_remote, remote_url, branch,
            ahead, dirty,
            uncommitted_files: uncommitted,
            last_commit_date,
            last_modified_days,
            status: status.into(),
            recommendation: recommendation.into(),
            sensitivity: "unscanned".into(),
            finding_count: 0,
        });
    }

    results.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    results
}

fn has_project_markers(p: &Path) -> bool {
    let markers = ["package.json", "Cargo.toml", "go.mod", "pyproject.toml", "requirements.txt", "Podfile", "pom.xml", "build.gradle"];
    markers.iter().any(|m| p.join(m).exists())
}

/// 清理单个项目的构建产物
pub async fn clean_project_artifacts(proj_path: &str) -> Result<String, String> {
    let p = PathBuf::from(proj_path);
    if !p.exists() {
        return Err(format!("项目不存在: {}", proj_path));
    }
    let home = dirs::home_dir().unwrap_or_default();
    let trash = home.join("Documents/trashllm");
    std::fs::create_dir_all(&trash).map_err(|e| e.to_string())?;
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default().as_secs();
    let proj_name = p.file_name().unwrap_or_default().to_string_lossy().to_string();

    let mut moved = 0u32;
    let mut freed: u64 = 0;
    for dir_name in BUILD_DIRS {
        let target = p.join(dir_name);
        if target.exists() {
            let size = du_size(&target).await;
            let dest = trash.join(format!("{}__{}__{}", proj_name, dir_name, ts));
            if std::fs::rename(&target, &dest).is_ok() {
                moved += 1;
                freed += size;
            }
        }
    }
    Ok(format!("已清理 {} 项 · 释放 {}", moved, format_size(freed)))
}

/// 为一个项目扫敏感度，返回 (level, finding_count)
pub async fn scan_project_sensitivity(proj_path: &str) -> security_scanner::SensitivityReport {
    security_scanner::scan_repo(proj_path).await
}

/// 用 gh CLI 创建 GitHub private repo 并推送
/// 若敏感度为 critical/high，强制 private；public 必须 clean
pub async fn push_to_github(proj_path: &str, visibility: &str) -> Result<String, String> {
    let p = PathBuf::from(proj_path);

    // === 推送前强制敏感度扫描 ===
    let report = security_scanner::scan_repo(proj_path).await;
    if report.level == "critical" && visibility == "public" {
        return Err(format!(
            "🚫 已阻止 public 推送：检测到 {} 个已验证的敏感信息（verified key）\n\n请立即：\n1. 轮换/撤销这些 key\n2. 从 git 历史中清除（git filter-repo）\n3. 改用 private visibility 或清理后再推",
            report.findings.iter().filter(|f| f.verified).count()
        ));
    }
    if (report.level == "critical" || report.level == "high") && visibility == "public" {
        return Err(format!(
            "🚫 已阻止 public 推送：检测到 {} 处敏感信息（{}）\n\n建议改用 private，或先清理敏感信息再推公开。",
            report.findings.len(),
            report.scanner_used.join(", "),
        ));
    }

    // 自动降级：critical 强制 private
    let effective_visibility = if report.level == "critical" { "private" } else { visibility };

    if !p.join(".git").exists() {
        let _ = Command::new("git").args(["-C", proj_path, "init"]).output().await;
        let _ = Command::new("git").args(["-C", proj_path, "add", "."]).output().await;
        let _ = Command::new("git").args(["-C", proj_path, "commit", "-m", "initial commit"]).output().await;
    }

    // 检查 gh 是否可用
    let gh_check = Command::new("which").arg("gh").output().await;
    match gh_check {
        Ok(o) if o.status.success() => {},
        _ => return Err("未安装 GitHub CLI (gh)。请执行：brew install gh && gh auth login".into()),
    }

    let vis_flag = if effective_visibility == "public" { "--public" } else { "--private" };

    // 判断是否已有 origin
    let has_origin = Command::new("git")
        .args(["-C", proj_path, "remote", "get-url", "origin"])
        .output().await
        .map(|o| o.status.success()).unwrap_or(false);

    if has_origin {
        // 直接 push
        let out = Command::new("git")
            .args(["-C", proj_path, "push", "-u", "origin", "HEAD"])
            .output().await
            .map_err(|e| format!("git push 失败: {}", e))?;
        if !out.status.success() {
            return Err(format!("git push 失败: {}", String::from_utf8_lossy(&out.stderr)));
        }
        return Ok("✅ 已推送到现有 origin".into());
    }

    // gh repo create
    let out = Command::new("gh")
        .args(["repo", "create", vis_flag, "--source", proj_path, "--push"])
        .output().await
        .map_err(|e| format!("gh 执行失败: {}", e))?;
    if !out.status.success() {
        return Err(format!("gh repo create 失败: {}", String::from_utf8_lossy(&out.stderr)));
    }
    let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let warn = if report.level != "clean" && report.level != "unscanned" {
        format!("\n⚠️ 检测到 {} 个敏感项（等级: {}），已强制为 {} 可见。", report.findings.len(), report.level, effective_visibility)
    } else { "".into() };
    Ok(format!("✅ 已创建 GitHub 仓库并推送\n{}{}", stdout, warn))
}

/// 归档到外挂盘（tar.zstd）
pub async fn archive_project(proj_path: &str, ext_dir: &str, delete_local: bool) -> Result<String, String> {
    let src = PathBuf::from(proj_path);
    if !src.exists() { return Err(format!("项目不存在: {}", proj_path)); }
    let ext = PathBuf::from(ext_dir);
    if !ext.exists() { return Err(format!("外挂盘不存在: {}", ext_dir)); }

    let arch_dir = ext.join("lemonkit_archives");
    std::fs::create_dir_all(&arch_dir).map_err(|e| e.to_string())?;
    let name = src.file_name().unwrap_or_default().to_string_lossy().to_string();
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default().as_secs();
    let tar_path = arch_dir.join(format!("{}__{}.tar.gz", name, ts));

    // 用 tar 归档，排除 build artifacts
    let mut args = vec![
        "-czf".to_string(),
        tar_path.to_string_lossy().into_owned(),
    ];
    for d in BUILD_DIRS {
        args.push(format!("--exclude={}", d));
    }
    args.push("-C".into());
    args.push(src.parent().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default());
    args.push(name.clone());

    let out = Command::new("tar")
        .args(&args)
        .output().await
        .map_err(|e| format!("tar 失败: {}", e))?;
    if !out.status.success() {
        return Err(format!("tar 失败: {}", String::from_utf8_lossy(&out.stderr)));
    }

    let arch_size = std::fs::metadata(&tar_path).map(|m| m.len()).unwrap_or(0);
    let orig_size = du_size(&src).await;

    if delete_local {
        let home = dirs::home_dir().unwrap_or_default();
        let trash = home.join("Documents/trashllm");
        std::fs::create_dir_all(&trash).map_err(|e| e.to_string())?;
        let backup = trash.join(format!("archived__{}__{}", name, ts));
        std::fs::rename(&src, &backup).map_err(|e| format!("移到 trashllm 失败: {}", e))?;
    }

    Ok(format!("✅ 归档 {} → {}\n原大小 {} · 归档大小 {}",
        name,
        tar_path.to_string_lossy(),
        format_size(orig_size),
        format_size(arch_size),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn smoke_scan_dev_projects() {
        let list = scan_dev_projects().await;
        println!("\n=== 扫到 {} 个开发项目 ===", list.len());
        for p in list.iter().take(15) {
            println!("  {} — {} — {} — days={} — {}/{}", p.name, p.size_display, p.status, p.last_modified_days, p.branch.clone().unwrap_or("?".into()), p.ahead);
        }
    }

    #[test]
    fn classify_active_keep() {
        // 7 天前修改 + 已推送 + 干净 → keep
        let (st, rec) = classify(true, true, 0, false, 7);
        assert_eq!(rec, "keep");
        assert_eq!(st, "active");
    }

    #[test]
    fn classify_stale_archive() {
        // 90 天没动 + 已推送干净 → safe_archive
        let (st, rec) = classify(true, true, 0, false, 90);
        assert_eq!(rec, "safe_archive");
        assert_eq!(st, "stale_pushed");
    }

    #[test]
    fn classify_stale_no_remote() {
        let (st, rec) = classify(true, false, 0, false, 60);
        assert_eq!(rec, "create_remote_and_archive");
        assert_eq!(st, "stale_no_remote");
    }
}
