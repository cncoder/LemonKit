// 深度清理 — 挖掘 macOS 上容易被忽略的大户目录
// 用 du -sk 取快速估计，并标注已经 symlink 的条目

use serde::Serialize;
use std::path::{Path, PathBuf};
use tokio::process::Command;

#[derive(Debug, Serialize, Clone)]
pub struct DeepItem {
    pub key: String,
    pub category: String,         // dev / cache / vm / media / system / message
    pub label: String,            // 中文显示名
    pub path: String,
    pub exists: bool,
    pub is_symlink: bool,         // 已经外挂了？
    pub size_bytes: u64,
    pub size_display: String,
    pub description: String,      // 清理说明
    pub deletable: bool,          // 是否可直接清理（只清目录内容，目录本身留）
    pub movable: bool,            // 是否可外挂（symlink 迁移）
    pub risk: String,             // low / medium / high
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
    if !path.exists() { return 0; }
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

#[derive(Copy, Clone)]
struct Spec {
    key: &'static str,
    category: &'static str,
    label: &'static str,
    path: &'static str,
    description: &'static str,
    deletable: bool,
    movable: bool,
    risk: &'static str,
}

const SPECS: &[Spec] = &[
    // Xcode / iOS 开发
    Spec { key: "xcode_deriveddata", category: "dev", label: "Xcode 编译缓存 (DerivedData)", path: "~/Library/Developer/Xcode/DerivedData",
        description: "Xcode 编译产物，删后 Xcode 会重新生成。可外挂。", deletable: true, movable: true, risk: "low" },
    Spec { key: "xcode_archives", category: "dev", label: "Xcode 历史 Archive", path: "~/Library/Developer/Xcode/Archives",
        description: "App Store 上传过的 Archive。已发布版本建议保留。", deletable: false, movable: true, risk: "medium" },
    Spec { key: "ios_devicesupport", category: "dev", label: "iOS 真机调试符号", path: "~/Library/Developer/Xcode/iOS DeviceSupport",
        description: "Xcode 连接过的 iOS 版本符号表，删后下次连接会重建。", deletable: true, movable: true, risk: "low" },
    Spec { key: "ios_simulator", category: "dev", label: "iOS 模拟器", path: "~/Library/Developer/CoreSimulator/Devices",
        description: "每个模拟器几 GB，不用的建议在 Xcode 里删除。整体可外挂。", deletable: false, movable: true, risk: "medium" },
    Spec { key: "xcode_userdata", category: "dev", label: "Xcode 索引缓存", path: "~/Library/Developer/Xcode/UserData/IB Support",
        description: "Interface Builder 辅助缓存，可删。", deletable: true, movable: false, risk: "low" },

    // 包管理器缓存
    Spec { key: "pnpm_store", category: "dev", label: "pnpm 全局包仓库", path: "~/Library/pnpm/store",
        description: "所有 pnpm 项目共享的包。可外挂，断开时新项目无法安装。", deletable: false, movable: true, risk: "low" },
    Spec { key: "npm_cache", category: "dev", label: "npm 下载缓存", path: "~/.npm",
        description: "npm 下载的包缓存，可全清。", deletable: true, movable: true, risk: "low" },
    Spec { key: "yarn_cache", category: "dev", label: "Yarn 缓存", path: "~/Library/Caches/Yarn",
        description: "Yarn 下载缓存。", deletable: true, movable: true, risk: "low" },
    Spec { key: "cargo_registry", category: "dev", label: "Cargo Registry 缓存", path: "~/.cargo/registry",
        description: "Rust 依赖源，删后会重下。", deletable: true, movable: true, risk: "low" },
    Spec { key: "cargo_git", category: "dev", label: "Cargo Git 缓存", path: "~/.cargo/git",
        description: "Cargo git 依赖克隆。", deletable: true, movable: true, risk: "low" },
    Spec { key: "go_modcache", category: "dev", label: "Go 模块缓存", path: "~/go/pkg/mod",
        description: "Go mod download 缓存。可外挂。", deletable: true, movable: true, risk: "low" },
    Spec { key: "go_buildcache", category: "dev", label: "Go 编译缓存", path: "~/Library/Caches/go-build",
        description: "go build 缓存，删后首次编译慢一点。", deletable: true, movable: true, risk: "low" },
    Spec { key: "pip_cache", category: "dev", label: "pip 下载缓存", path: "~/Library/Caches/pip",
        description: "pip 下载缓存。", deletable: true, movable: true, risk: "low" },
    Spec { key: "huggingface", category: "dev", label: "HuggingFace 模型缓存", path: "~/.cache/huggingface",
        description: "AI 模型缓存，可以非常大（几 GB-几百 GB）。强烈建议外挂。", deletable: false, movable: true, risk: "low" },
    Spec { key: "torch_hub", category: "dev", label: "PyTorch Hub 缓存", path: "~/.cache/torch",
        description: "PyTorch 下载的模型。", deletable: true, movable: true, risk: "low" },
    Spec { key: "homebrew_cache", category: "dev", label: "Homebrew 下载缓存", path: "~/Library/Caches/Homebrew",
        description: "brew install 下载包。可全清。", deletable: true, movable: false, risk: "low" },
    Spec { key: "cocoapods", category: "dev", label: "CocoaPods 仓库", path: "~/.cocoapods/repos",
        description: "iOS 依赖仓库。", deletable: true, movable: true, risk: "low" },
    Spec { key: "gradle_caches", category: "dev", label: "Gradle 缓存", path: "~/.gradle/caches",
        description: "Android/Java 构建缓存。", deletable: true, movable: true, risk: "low" },
    Spec { key: "android_sdk", category: "dev", label: "Android SDK", path: "~/Library/Android/sdk",
        description: "Android 开发工具。若不开发 Android 可删。", deletable: false, movable: true, risk: "medium" },

    // 容器 / VM
    Spec { key: "docker_data", category: "vm", label: "Docker Desktop 数据", path: "~/Library/Containers/com.docker.docker/Data",
        description: "Docker 虚拟机磁盘。挪前请停止所有容器。", deletable: false, movable: true, risk: "medium" },
    Spec { key: "orbstack", category: "vm", label: "OrbStack 数据", path: "~/.orbstack",
        description: "OrbStack 数据。", deletable: false, movable: true, risk: "medium" },
    Spec { key: "colima", category: "vm", label: "Colima 数据", path: "~/.colima",
        description: "Colima VM 磁盘。", deletable: false, movable: true, risk: "medium" },
    Spec { key: "lima", category: "vm", label: "Lima 虚拟机", path: "~/.lima",
        description: "Lima VM。", deletable: false, movable: true, risk: "medium" },
    Spec { key: "parallels", category: "vm", label: "Parallels 虚拟机", path: "~/Parallels",
        description: "Parallels VM 磁盘。", deletable: false, movable: true, risk: "high" },
    Spec { key: "vmware", category: "vm", label: "VMware 虚拟机", path: "~/Virtual Machines.localized",
        description: "VMware VM。", deletable: false, movable: true, risk: "high" },

    // 系统/应用缓存
    Spec { key: "system_caches", category: "cache", label: "用户缓存总目录", path: "~/Library/Caches",
        description: "所有应用缓存，可安全删（应用会重建）。", deletable: true, movable: false, risk: "low" },
    Spec { key: "crash_reports", category: "system", label: "崩溃报告", path: "~/Library/Logs/DiagnosticReports",
        description: "崩溃日志，建议清理。", deletable: true, movable: false, risk: "low" },
    Spec { key: "trash", category: "system", label: "废纸篓", path: "~/.Trash",
        description: "废纸篓，清空即删除。", deletable: true, movable: false, risk: "low" },
    Spec { key: "downloads", category: "media", label: "下载目录", path: "~/Downloads",
        description: "下载的文件，建议清理长期不用的。", deletable: false, movable: false, risk: "medium" },
    Spec { key: "desktop", category: "media", label: "桌面", path: "~/Desktop",
        description: "桌面文件。", deletable: false, movable: false, risk: "medium" },
    Spec { key: "movies", category: "media", label: "影片目录", path: "~/Movies",
        description: "视频文件，占用大可外挂。", deletable: false, movable: true, risk: "low" },

    // 通讯软件缓存
    Spec { key: "mail_attachments", category: "message", label: "Mail 附件", path: "~/Library/Mail",
        description: "Mail.app 数据含附件。Mail 本身不认 symlink，不能外挂。", deletable: false, movable: false, risk: "high" },
    Spec { key: "messages", category: "message", label: "iMessage 附件", path: "~/Library/Messages/Attachments",
        description: "iMessage 附件。", deletable: true, movable: false, risk: "medium" },
    Spec { key: "slack_cache", category: "message", label: "Slack 缓存", path: "~/Library/Application Support/Slack/Cache",
        description: "Slack 缓存，可清。", deletable: true, movable: false, risk: "low" },
    Spec { key: "discord_cache", category: "message", label: "Discord 缓存", path: "~/Library/Application Support/discord/Cache",
        description: "Discord 缓存，可清。", deletable: true, movable: false, risk: "low" },
    Spec { key: "teams_cache", category: "message", label: "Teams 缓存", path: "~/Library/Application Support/Microsoft/Teams/Cache",
        description: "Microsoft Teams 缓存。", deletable: true, movable: false, risk: "low" },
    Spec { key: "wechat", category: "message", label: "WeChat 数据", path: "~/Library/Containers/com.tencent.xinWeChat",
        description: "微信全部数据，含聊天记录和附件。", deletable: false, movable: false, risk: "high" },
    Spec { key: "qq", category: "message", label: "QQ 数据", path: "~/Library/Containers/com.tencent.qq",
        description: "QQ 数据。", deletable: false, movable: false, risk: "high" },

    // iCloud
    Spec { key: "icloud_docs", category: "system", label: "iCloud Drive 本地副本", path: "~/Library/Mobile Documents",
        description: "iCloud 下载的本地副本。可在 Finder 里右键卸载本地副本释放。", deletable: false, movable: false, risk: "high" },
];

fn expand(path: &str) -> PathBuf {
    let home = dirs::home_dir().unwrap_or_default();
    if let Some(rest) = path.strip_prefix("~/") {
        home.join(rest)
    } else if path == "~" {
        home
    } else {
        PathBuf::from(path)
    }
}

pub async fn scan_deep() -> Vec<DeepItem> {
    let mut items: Vec<DeepItem> = Vec::new();
    let mut handles = Vec::new();
    for spec in SPECS {
        let path = expand(spec.path);
        let s = *spec;
        handles.push(tokio::spawn(async move {
            let exists = path.exists();
            let is_symlink = path.symlink_metadata().map(|m| m.file_type().is_symlink()).unwrap_or(false);
            let size = if exists { du_size(&path).await } else { 0 };
            (s, path, exists, is_symlink, size)
        }));
    }

    for h in handles {
        if let Ok((spec, path, exists, is_symlink, size)) = h.await {
            items.push(DeepItem {
                key: spec.key.into(),
                category: spec.category.into(),
                label: spec.label.into(),
                path: path.to_string_lossy().into(),
                exists,
                is_symlink,
                size_bytes: size,
                size_display: format_size(size),
                description: spec.description.into(),
                deletable: spec.deletable,
                movable: spec.movable,
                risk: spec.risk.into(),
            });
        }
    }

    items.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    items
}

/// 流式扫描：每扫完一个目录就 emit 一条事件 `deep_clean:item`，扫完发 `deep_clean:done`
pub async fn scan_deep_stream<R: tauri::Runtime>(app: tauri::AppHandle<R>) {
    use tauri::Emitter;
    let total = SPECS.len();
    let _ = app.emit("deep_clean:start", serde_json::json!({ "total": total }));

    let mut handles = Vec::new();
    for (idx, spec) in SPECS.iter().enumerate() {
        let path = expand(spec.path);
        let s = *spec;
        let app = app.clone();
        handles.push(tokio::spawn(async move {
            let exists = path.exists();
            let is_symlink = path.symlink_metadata().map(|m| m.file_type().is_symlink()).unwrap_or(false);
            let size = if exists { du_size(&path).await } else { 0 };
            let item = DeepItem {
                key: s.key.into(),
                category: s.category.into(),
                label: s.label.into(),
                path: path.to_string_lossy().into(),
                exists,
                is_symlink,
                size_bytes: size,
                size_display: format_size(size),
                description: s.description.into(),
                deletable: s.deletable,
                movable: s.movable,
                risk: s.risk.into(),
            };
            let _ = app.emit("deep_clean:item", serde_json::json!({
                "index": idx, "total": total, "item": item,
            }));
        }));
    }
    for h in handles { let _ = h.await; }
    let _ = app.emit("deep_clean:done", serde_json::json!({ "total": total }));
}

/// 清理目录内容（保留目录本身），用 mv 到 trashllm
pub async fn clean_directory_contents(path: &str) -> Result<String, String> {
    let p = expand(path);
    if !p.exists() {
        return Err(format!("路径不存在: {}", path));
    }
    if !p.is_dir() {
        return Err(format!("不是目录: {}", path));
    }
    // 不允许 symlink（防止误删外挂盘）
    if p.symlink_metadata().map(|m| m.file_type().is_symlink()).unwrap_or(false) {
        return Err("该目录已是 symlink（外挂）。请先取消外挂。".into());
    }

    let home = dirs::home_dir().unwrap_or_default();
    let trash = home.join("Documents/trashllm");
    std::fs::create_dir_all(&trash).map_err(|e| e.to_string())?;
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default().as_secs();
    let basename = p.file_name().unwrap_or_default().to_string_lossy().to_string();

    let mut moved = 0u32;
    let mut freed: u64 = 0;
    for entry in std::fs::read_dir(&p).map_err(|e| e.to_string())? {
        let Ok(entry) = entry else { continue };
        let src = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let size = du_size(&src).await;
        let dest = trash.join(format!("{}__{}__{}", basename, name, ts));
        if std::fs::rename(&src, &dest).is_ok() {
            moved += 1;
            freed += size;
        }
    }
    Ok(format!("已清理 {} · 移动 {} 项 · 释放 {}", basename, moved, format_size(freed)))
}

// ==== Time Machine 本地快照 ====
#[derive(Debug, Serialize)]
pub struct LocalSnapshot {
    pub name: String,
    pub date: String,
}

pub async fn list_local_snapshots() -> Vec<LocalSnapshot> {
    let output = Command::new("tmutil")
        .args(["listlocalsnapshots", "/"])
        .output().await;
    let mut result = Vec::new();
    if let Ok(o) = output {
        if o.status.success() {
            let text = String::from_utf8_lossy(&o.stdout);
            for line in text.lines() {
                let line = line.trim();
                if line.starts_with("com.apple.TimeMachine.") {
                    // format: com.apple.TimeMachine.2026-05-01-123456.local
                    let parts: Vec<&str> = line.split('.').collect();
                    let date = parts.get(parts.len().saturating_sub(2))
                        .map(|s| s.to_string()).unwrap_or_default();
                    result.push(LocalSnapshot {
                        name: line.to_string(),
                        date,
                    });
                }
            }
        }
    }
    result
}

pub async fn delete_all_local_snapshots() -> Result<String, String> {
    let snapshots = list_local_snapshots().await;
    if snapshots.is_empty() {
        return Ok("没有本地快照需要删除".into());
    }
    let mut deleted = 0;
    for s in &snapshots {
        // 从 com.apple.TimeMachine.2026-05-01-123456.local 提取 date
        let date = s.name
            .strip_prefix("com.apple.TimeMachine.")
            .and_then(|s| s.strip_suffix(".local"))
            .unwrap_or(&s.date);
        let out = Command::new("tmutil")
            .args(["deletelocalsnapshots", date])
            .output().await;
        if let Ok(o) = out {
            if o.status.success() { deleted += 1; }
        }
    }
    Ok(format!("已删除 {}/{} 个本地快照", deleted, snapshots.len()))
}

// ==== 外挂迁移 ====
#[derive(Debug, Serialize)]
pub struct ExtVolume {
    pub path: String,
    pub name: String,
    pub total_bytes: u64,
    pub free_bytes: u64,
    pub total_display: String,
    pub free_display: String,
}

pub fn list_external_volumes() -> Vec<ExtVolume> {
    let mut vols = Vec::new();
    // macOS 外置盘挂载在 /Volumes，排除系统盘 "Macintosh HD"
    let Ok(entries) = std::fs::read_dir("/Volumes") else { return vols };

    // R+ 拿一份 mount 输出, 用来过滤 read-only DMG (Claude installer 等)
    let mount_text = std::process::Command::new("mount")
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();
    let is_readonly = |mount_point: &str| -> bool {
        mount_text.lines().any(|line| {
            line.contains(&format!(" on {} (", mount_point)) && line.contains("read-only")
        })
    };

    for entry in entries.filter_map(|e| e.ok()) {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        // 跳过根盘同名挂载和不可读
        if name.starts_with(".") { continue; }
        // 系统盘通常是 Macintosh HD；也跳过 recovery, TimeMachine 快照
        let lower = name.to_lowercase();
        if lower.contains("recovery")
            || lower == "macintosh hd"
            || lower.contains("timemachine")
            || lower.starts_with("com.apple.")
        { continue; }

        // R+ 跳过 read-only DMG (例: Claude installer, App.dmg)
        if is_readonly(&path.to_string_lossy()) { continue; }

        // R+ 跳过 ACL 拒写的卷 (例: Time Machine 备份盘根目录禁 add_file)
        // 实测写入: 创建一个 tmp 文件再删. 不能用 std::fs::File::create 直接试 root,
        // 因为某些盘允许在子目录写不允许在根目录写 — 我们就是要根目录, 因为
        // migrate_to_external_stream 在根创建 lemonkit_migrations 子目录.
        let probe = path.join(".lemonkit-write-probe");
        match std::fs::File::create(&probe) {
            Ok(_) => { let _ = std::fs::remove_file(&probe); }
            Err(_) => continue, // 写不进去 → 不能当外挂盘
        }

        // 用 df 查容量
        let Ok(out) = std::process::Command::new("df")
            .args(["-k", &path.to_string_lossy()])
            .output() else { continue };
        let text = String::from_utf8_lossy(&out.stdout);
        let Some(line) = text.lines().nth(1) else { continue };
        let fields: Vec<&str> = line.split_whitespace().collect();
        if fields.len() < 4 { continue; }
        let total_kb: u64 = fields[1].parse().unwrap_or(0);
        let free_kb: u64 = fields[3].parse().unwrap_or(0);
        let total_bytes = total_kb * 1024;
        let free_bytes = free_kb * 1024;

        // 检查是不是根盘（通过比较挂载点）
        if fields.last().map(|s| *s == "/").unwrap_or(false) { continue; }

        // R+ 跳过容量 < 5GB 的盘 — 不够装大目录, 误选只会让用户撞墙 (例: Claude DMG 930MB)
        if total_bytes < 5 * 1024 * 1024 * 1024 { continue; }

        vols.push(ExtVolume {
            path: path.to_string_lossy().to_string(),
            name,
            total_bytes,
            free_bytes,
            total_display: format_size(total_bytes),
            free_display: format_size(free_bytes),
        });
    }
    // R+ 按可用空间降序, 让真能装大目录的排前面
    vols.sort_by(|a, b| b.free_bytes.cmp(&a.free_bytes));
    vols
}

/// 流式迁移：rsync 进度实时 emit 到前端 `migrate:progress`
pub async fn migrate_to_external_stream<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    src: &str,
    ext_dir: &str,
) -> Result<String, String> {
    use tauri::Emitter;
    use tokio::io::{AsyncBufReadExt, BufReader};
    use tokio::process::Command;

    let src_path = expand(src);
    if !src_path.exists() { return Err(format!("源路径不存在: {}", src)); }
    if src_path.symlink_metadata().map(|m| m.file_type().is_symlink()).unwrap_or(false) {
        return Err("源路径已经是 symlink，无需再次迁移".into());
    }
    let ext = PathBuf::from(ext_dir);
    if !ext.exists() { return Err(format!("外挂盘不存在: {}", ext_dir)); }

    let mig_root = ext.join("lemonkit_migrations");
    std::fs::create_dir_all(&mig_root).map_err(|e| {
        // R+ 友好中文 + 排查指南
        let raw = e.to_string();
        if raw.contains("Permission denied") || raw.contains("Operation not permitted") {
            format!(
                "外挂盘 {} 拒绝写入。常见原因：\n\
                 1. Time Machine 备份盘 (根目录有 ACL 禁 add_file)\n\
                 2. 系统未授权 LemonKit 访问可移动卷 → 系统设置 → 隐私与安全 → 文件与文件夹 → 给 LemonKit 勾选 \"可移动卷\"\n\
                 3. 盘是 read-only 挂载\n\
                 原始错误: {}",
                ext_dir, raw
            )
        } else {
            format!("外挂盘建目录失败: {}", raw)
        }
    })?;
    let basename = src_path.file_name().unwrap_or_default().to_string_lossy().to_string();
    let dest = mig_root.join(&basename);
    if dest.exists() { return Err(format!("目标已存在: {}", dest.to_string_lossy())); }

    let key = src.to_string();
    let _ = app.emit("migrate:start", serde_json::json!({
        "key": &key, "src": src, "dest": dest.to_string_lossy().to_string(),
    }));

    let mut child = Command::new("rsync")
        .args(["-aH", "--info=progress2",
            &format!("{}/", src_path.to_string_lossy()),
            &format!("{}/", dest.to_string_lossy())])
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .map_err(|e| format!("rsync 启动失败: {}", e))?;

    if let Some(stdout) = child.stdout.take() {
        let mut reader = BufReader::new(stdout);
        let mut buf = Vec::new();
        // rsync progress2 用 \r 更新，所以按字节分段读
        loop {
            buf.clear();
            let n = reader.read_until(b'\r', &mut buf).await.unwrap_or(0);
            if n == 0 { break; }
            let line = String::from_utf8_lossy(&buf).trim().to_string();
            // 行样式："  1.23G  45%   12.3MB/s    0:01:23"
            if let Some(pct_idx) = line.find('%') {
                let left = &line[..pct_idx];
                let pct_num = left.split_whitespace().last().and_then(|s| s.parse::<u32>().ok()).unwrap_or(0);
                let _ = app.emit("migrate:progress", serde_json::json!({
                    "key": &key, "percent": pct_num, "line": line,
                }));
            }
        }
    }

    let status = child.wait().await.map_err(|e| format!("rsync 等待失败: {}", e))?;
    if !status.success() {
        let _ = app.emit("migrate:error", serde_json::json!({ "key": &key, "msg": "rsync 失败" }));
        return Err("rsync 失败".into());
    }

    // 备份原目录 + symlink
    let home = dirs::home_dir().unwrap_or_default();
    let trash = home.join("Documents/trashllm");
    std::fs::create_dir_all(&trash).map_err(|e| e.to_string())?;
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default().as_secs();
    let backup = trash.join(format!("migrated__{}__{}", basename, ts));
    std::fs::rename(&src_path, &backup)
        .map_err(|e| format!("备份原目录失败: {}", e))?;
    match std::os::unix::fs::symlink(&dest, &src_path) {
        Ok(_) => {
            let _ = app.emit("migrate:done", serde_json::json!({ "key": &key, "basename": &basename }));
            Ok(format!("✅ 已迁移 {} 到外挂盘", basename))
        }
        Err(e) => {
            let _ = std::fs::rename(&backup, &src_path);
            let _ = app.emit("migrate:error", serde_json::json!({ "key": &key, "msg": e.to_string() }));
            Err(format!("symlink 失败: {}", e))
        }
    }
}

/// 把 src 迁移到 ext_dir/<sub>，原目录 mv 到 trashllm，建 symlink
pub async fn migrate_to_external(src: &str, ext_dir: &str) -> Result<String, String> {
    let src_path = expand(src);
    if !src_path.exists() {
        return Err(format!("源路径不存在: {}", src));
    }
    // 拒绝已经是 symlink
    if src_path.symlink_metadata().map(|m| m.file_type().is_symlink()).unwrap_or(false) {
        return Err("源路径已经是 symlink，无需再次迁移".into());
    }
    let ext = PathBuf::from(ext_dir);
    if !ext.exists() {
        return Err(format!("外挂盘不存在: {}", ext_dir));
    }

    // 目标子目录：外置盘/lemonkit_migrations/<basename>
    let mig_root = ext.join("lemonkit_migrations");
    std::fs::create_dir_all(&mig_root).map_err(|e| format!("无法在外挂盘创建目录: {}", e))?;
    let basename = src_path.file_name().unwrap_or_default().to_string_lossy().to_string();
    let dest = mig_root.join(&basename);
    if dest.exists() {
        return Err(format!("目标已存在: {}", dest.to_string_lossy()));
    }

    // 1. rsync 复制（保留属性）
    let rsync_out = Command::new("rsync")
        .args(["-aH", "--info=progress2",
            &format!("{}/", src_path.to_string_lossy()),
            &format!("{}/", dest.to_string_lossy())])
        .output().await
        .map_err(|e| format!("rsync 失败: {}", e))?;
    if !rsync_out.status.success() {
        let stderr = String::from_utf8_lossy(&rsync_out.stderr);
        return Err(format!("rsync 错误: {}", stderr.lines().next().unwrap_or("")));
    }

    // 2. 原目录 mv 到 trashllm（保留 7 天安全期，用户可自行删除）
    let home = dirs::home_dir().unwrap_or_default();
    let trash = home.join("Documents/trashllm");
    std::fs::create_dir_all(&trash).map_err(|e| e.to_string())?;
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default().as_secs();
    let backup = trash.join(format!("migrated__{}__{}", basename, ts));
    std::fs::rename(&src_path, &backup)
        .map_err(|e| format!("无法备份原目录: {}", e))?;

    // 3. 建 symlink
    match std::os::unix::fs::symlink(&dest, &src_path) {
        Ok(_) => Ok(format!("✅ 已迁移 {} 到外挂盘 (原目录备份于 trashllm)", basename)),
        Err(e) => {
            // 回滚
            let _ = std::fs::rename(&backup, &src_path);
            Err(format!("symlink 失败: {}", e))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn smoke_scan_deep() {
        let items = scan_deep().await;
        assert!(!items.is_empty());
        println!("\n=== 扫到 {} 项 ===", items.len());
        for it in items.iter().take(10) {
            println!("  [{}] {} — {} — symlink={}", it.category, it.label, it.size_display, it.is_symlink);
        }
    }

    #[tokio::test]
    async fn smoke_list_external_volumes() {
        let vols = list_external_volumes();
        println!("\n=== 外挂盘 {} 个 ===", vols.len());
        for v in &vols {
            println!("  {} — {} / {}", v.name, v.free_display, v.total_display);
        }
    }

    #[tokio::test]
    async fn smoke_list_snapshots() {
        let snaps = list_local_snapshots().await;
        println!("\n=== Time Machine 本地快照 {} 个 ===", snaps.len());
        for s in snaps.iter().take(5) {
            println!("  {} ({})", s.name, s.date);
        }
    }
}

/// 回迁：把外挂数据挪回本地
pub async fn migrate_from_external(src: &str) -> Result<String, String> {
    let src_path = expand(src);
    let meta = src_path.symlink_metadata()
        .map_err(|e| format!("读取路径失败: {}", e))?;
    if !meta.file_type().is_symlink() {
        return Err("该路径不是 symlink，无需回迁".into());
    }
    let target = std::fs::read_link(&src_path)
        .map_err(|e| format!("读取 symlink 失败: {}", e))?;
    if !target.exists() {
        return Err(format!("symlink 目标不存在: {}（外挂盘可能未挂载）", target.to_string_lossy()));
    }

    // 先删 symlink
    std::fs::remove_file(&src_path).map_err(|e| format!("删除 symlink 失败: {}", e))?;

    // rsync 复制回来
    let rsync_out = Command::new("rsync")
        .args(["-aH",
            &format!("{}/", target.to_string_lossy()),
            &format!("{}/", src_path.to_string_lossy())])
        .output().await;
    match rsync_out {
        Ok(o) if o.status.success() => Ok(format!("✅ 已把 {} 回迁到本地", src_path.to_string_lossy())),
        Ok(o) => {
            // 恢复 symlink
            let _ = std::os::unix::fs::symlink(&target, &src_path);
            Err(format!("rsync 失败: {}", String::from_utf8_lossy(&o.stderr)))
        }
        Err(e) => {
            let _ = std::os::unix::fs::symlink(&target, &src_path);
            Err(format!("rsync 执行失败: {}", e))
        }
    }
}
