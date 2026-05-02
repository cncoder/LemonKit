// 重复文件检测 — 桥接 filemanager 的 dupes 命令
use serde::Serialize;
use tokio::process::Command;
use std::path::PathBuf;

#[derive(Debug, Serialize, Clone)]
pub struct DuplicateGroup {
    pub hash: String,
    pub file_size: u64,
    pub size_display: String,
    pub files: Vec<DuplicateFile>,
    pub wasted_bytes: u64,
    pub wasted_display: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct DuplicateFile {
    pub path: String,
    pub name: String,
    pub short_path: String,
    pub is_keep: bool,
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

fn smart_agent_path() -> PathBuf {
    let home = dirs::home_dir().unwrap_or_default();
    home.join("Documents/ccdev/smart-agent")
}

/// 调用 filemanager dupes 命令（JSON 输出）
pub async fn find_duplicates(root: &str, min_size_mb: f64) -> Result<Vec<DuplicateGroup>, Box<dyn std::error::Error + Send + Sync>> {
    let sa = smart_agent_path();
    let home = dirs::home_dir().unwrap_or_default().to_string_lossy().to_string();

    // 校验扫描根目录存在（支持 ~ 展开）
    let expanded_root = root.replace('~', &home);
    if !std::path::Path::new(&expanded_root).exists() {
        return Err(format!("扫描根目录不存在: {}", root).into());
    }

    // smart-agent 可选依赖：不存在直接走 native fallback
    if !sa.exists() {
        return find_duplicates_native(root, min_size_mb).await;
    }

    let output = match Command::new("python3")
        .args([
            "-m", "src.filemanager",
            "dupes", &expanded_root,
            "--min-size", &format!("{}mb", min_size_mb as u64),
            "--json",
        ])
        .current_dir(&sa)
        .output()
        .await
    {
        Ok(o) => o,
        Err(_) => return find_duplicates_native(root, min_size_mb).await,
    };

    let stdout = String::from_utf8_lossy(&output.stdout);

    // 解析 JSON 输出
    let json: serde_json::Value = serde_json::from_str(&stdout)
        .unwrap_or_else(|_| serde_json::json!([]));

    let mut groups: Vec<DuplicateGroup> = Vec::new();

    if let Some(arr) = json.as_array() {
        for item in arr {
            let hash = item["hash"].as_str().unwrap_or("").to_string();
            let file_size = item["size_bytes"].as_u64().unwrap_or(0);
            let paths: Vec<String> = item["paths"].as_array()
                .map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect())
                .unwrap_or_default();
            let wasted = item["wasted_bytes"].as_u64().unwrap_or(0);

            if paths.len() < 2 { continue; }

            let shortest_idx = paths.iter().enumerate()
                .min_by_key(|(_, p)| p.len())
                .map(|(i, _)| i).unwrap_or(0);

            let files: Vec<DuplicateFile> = paths.iter().enumerate().map(|(i, p)| {
                let name = std::path::Path::new(p).file_name()
                    .unwrap_or_default().to_string_lossy().to_string();
                DuplicateFile {
                    name,
                    short_path: p.replace(&home, "~"),
                    path: p.clone(),
                    is_keep: i == shortest_idx,
                }
            }).collect();

            groups.push(DuplicateGroup {
                hash, file_size,
                size_display: format_size(file_size),
                wasted_bytes: wasted,
                wasted_display: format_size(wasted),
                files,
            });
        }
    }

    // 如果 filemanager 不可用，fallback 到系统 md5 命令
    if groups.is_empty() && !output.status.success() {
        return find_duplicates_native(root, min_size_mb).await;
    }

    groups.sort_by(|a, b| b.wasted_bytes.cmp(&a.wasted_bytes));
    Ok(groups)
}

/// Fallback: 用系统 find + md5 命令
async fn find_duplicates_native(root: &str, min_size_mb: f64) -> Result<Vec<DuplicateGroup>, Box<dyn std::error::Error + Send + Sync>> {
    let home = dirs::home_dir().unwrap_or_default().to_string_lossy().to_string();
    let expanded = root.replace('~', &home);

    // 用 find 找到大文件，然后用 md5 计算哈希
    let find_output = Command::new("find")
        .args([
            &expanded, "-type", "f",
            "-size", &format!("+{}M", min_size_mb as u64),
            "-not", "-path", "*/.git/*",
            "-not", "-path", "*/node_modules/*",
            "-not", "-path", "*/.Trash/*",
            "-not", "-path", "*/Library/*",
        ])
        .output().await?;

    let paths: Vec<String> = String::from_utf8_lossy(&find_output.stdout)
        .lines().filter(|l| !l.is_empty()).map(String::from).collect();

    if paths.is_empty() { return Ok(vec![]); }

    // 按大小分组
    let mut size_map: std::collections::HashMap<u64, Vec<String>> = std::collections::HashMap::new();
    for path in &paths {
        if let Ok(meta) = tokio::fs::metadata(path).await {
            size_map.entry(meta.len()).or_default().push(path.clone());
        }
    }

    // 对同大小文件计算 MD5
    let mut hash_map: std::collections::HashMap<String, Vec<String>> = std::collections::HashMap::new();
    for (_, same_size_paths) in size_map.iter().filter(|(_, v)| v.len() >= 2) {
        for path in same_size_paths {
            let output = Command::new("md5").args(["-q", path]).output().await;
            if let Ok(o) = output {
                if o.status.success() {
                    let hash = String::from_utf8_lossy(&o.stdout).trim().to_string();
                    hash_map.entry(hash).or_default().push(path.clone());
                }
            }
        }
    }

    let mut groups: Vec<DuplicateGroup> = Vec::new();
    for (hash, dup_paths) in hash_map.into_iter().filter(|(_, v)| v.len() >= 2) {
        let file_size = tokio::fs::metadata(&dup_paths[0]).await.map(|m| m.len()).unwrap_or(0);
        let wasted = file_size * (dup_paths.len() as u64 - 1);
        let shortest_idx = dup_paths.iter().enumerate()
            .min_by_key(|(_, p)| p.len()).map(|(i, _)| i).unwrap_or(0);

        let files: Vec<DuplicateFile> = dup_paths.iter().enumerate().map(|(i, p)| {
            DuplicateFile {
                name: std::path::Path::new(p).file_name().unwrap_or_default().to_string_lossy().to_string(),
                short_path: p.replace(&home, "~"),
                path: p.clone(),
                is_keep: i == shortest_idx,
            }
        }).collect();

        groups.push(DuplicateGroup {
            hash, file_size,
            size_display: format_size(file_size),
            wasted_bytes: wasted, wasted_display: format_size(wasted),
            files,
        });
    }

    groups.sort_by(|a, b| b.wasted_bytes.cmp(&a.wasted_bytes));
    Ok(groups)
}
