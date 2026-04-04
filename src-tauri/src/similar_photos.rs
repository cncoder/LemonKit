// 相似图片检测 — aHash 感知哈希分组 + 截图按日期分组
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;

#[derive(Debug, Serialize, Clone)]
pub struct PhotoGroup {
    pub group_id: usize,
    pub group_type: String, // "screenshot" | "similar_image" | "similar_size"
    pub photos: Vec<PhotoItem>,
    pub total_size: u64,
    pub total_size_display: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct PhotoItem {
    pub path: String,
    pub name: String,
    pub short_path: String,
    pub size_bytes: u64,
    pub size_display: String,
    pub modified: u64, // unix timestamp
    pub is_keep: bool,
}

fn format_size(bytes: u64) -> String {
    let units: &[(&str, u64)] = &[
        ("TB", 1_099_511_627_776),
        ("GB", 1_073_741_824),
        ("MB", 1_048_576),
        ("KB", 1_024),
    ];
    for (unit, threshold) in units {
        if bytes >= *threshold {
            let val = bytes as f64 / *threshold as f64;
            return if val >= 10.0 {
                format!("{:.1} {}", val, unit)
            } else {
                format!("{:.2} {}", val, unit)
            };
        }
    }
    format!("{} B", bytes)
}

fn is_image_file(name: &str) -> bool {
    let lower = name.to_lowercase();
    matches!(
        lower.rsplit('.').next().unwrap_or(""),
        "jpg" | "jpeg" | "png" | "heic" | "gif" | "webp" | "tiff" | "tif"
    )
}

fn is_screenshot(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.contains("screenshot")
        || lower.contains("屏幕快照")
        || lower.contains("截屏")
        || lower.contains("cleanshot")
        || (lower.starts_with("截屏") && lower.len() > 4)
        || lower.starts_with("screenshot ")
}

/// 从文件名提取日期字符串用于分组（截图按天分组）
fn extract_date_key(name: &str) -> Option<String> {
    let re = regex::Regex::new(r"(\d{4}-\d{2}-\d{2})").ok()?;
    re.captures(name)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().to_string())
}

/// 计算图片的 aHash（Average Hash）— 64 位感知哈希
/// 对 HEIC/TIFF 使用 macOS sips 命令转 JPEG 再计算
fn compute_ahash(path: &str) -> Option<u64> {
    let lower = path.to_lowercase();
    let ext = lower.rsplit('.').next().unwrap_or("");

    // HEIC/TIFF: 用 sips 转成临时 JPEG
    if matches!(ext, "heic" | "tiff" | "tif") {
        return compute_ahash_via_sips(path);
    }

    let img = image::open(path).ok()?;
    Some(ahash_from_image(&img))
}

/// 用 macOS 原生 sips 把 HEIC/TIFF 转成临时 JPEG 再算 hash
fn compute_ahash_via_sips(path: &str) -> Option<u64> {
    let tmp_path = format!("/tmp/lemonkit_ahash_{}.jpg", std::process::id());
    let status = std::process::Command::new("sips")
        .args(["-s", "format", "jpeg", "-s", "formatOptions", "low",
               "--resampleWidth", "64", path, "--out", &tmp_path])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .ok()?;
    if !status.success() {
        return None;
    }
    let img = image::open(&tmp_path).ok();
    let _ = std::fs::remove_file(&tmp_path);
    img.map(|i| ahash_from_image(&i))
}

/// 从已加载的 image::DynamicImage 计算 aHash
fn ahash_from_image(img: &image::DynamicImage) -> u64 {
    let small = img
        .resize_exact(8, 8, image::imageops::FilterType::Lanczos3)
        .to_luma8();

    let pixels: Vec<u32> = small.pixels().map(|p| p.0[0] as u32).collect();
    let mean = pixels.iter().sum::<u32>() / pixels.len().max(1) as u32;

    pixels.iter().enumerate().fold(0u64, |acc, (i, &v)| {
        if v > mean { acc | (1u64 << i) } else { acc }
    })
}

/// 汉明距离 — 两个 hash 中不同 bit 的数量
fn hamming_distance(a: u64, b: u64) -> u32 {
    (a ^ b).count_ones()
}

/// 递归遍历目录（最多 3 层深度）
fn walk_dir(dir: &Path, depth: usize, files: &mut Vec<(String, u64, u64)>) {
    if depth > 3 {
        return;
    }
    let entries = match std::fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if let Some(fname) = path.file_name().and_then(|n| n.to_str()) {
            if fname.starts_with('.') || fname == "Library" || fname == "node_modules" {
                continue;
            }
        }
        if path.is_dir() {
            walk_dir(&path, depth + 1, files);
        } else if path.is_file() {
            let name = path.file_name().unwrap_or_default().to_string_lossy().to_string();
            if !is_image_file(&name) {
                continue;
            }
            if let Ok(meta) = path.metadata() {
                let size = meta.len();
                let modified = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_secs())
                    .unwrap_or(0);
                files.push((path.to_string_lossy().to_string(), size, modified));
            }
        }
    }
}

/// 将有 hash 的图片按 hamming distance <= 10 分组
/// 使用 union-find 思路：两两比较，相似的合并到同一组
fn group_by_hash(items: &[(String, u64, u64, u64)]) -> Vec<Vec<usize>> {
    let n = items.len();
    // parent[i] = 所属组 root
    let mut parent: Vec<usize> = (0..n).collect();

    fn find(parent: &mut Vec<usize>, i: usize) -> usize {
        if parent[i] != i {
            parent[i] = find(parent, parent[i]);
        }
        parent[i]
    }

    for i in 0..n {
        for j in (i + 1)..n {
            let hash_i = items[i].3;
            let hash_j = items[j].3;
            if hamming_distance(hash_i, hash_j) <= 10 {
                let ri = find(&mut parent, i);
                let rj = find(&mut parent, j);
                if ri != rj {
                    parent[rj] = ri;
                }
            }
        }
    }

    // 按 root 聚合成组
    let mut map: HashMap<usize, Vec<usize>> = HashMap::new();
    for i in 0..n {
        let root = find(&mut parent, i);
        map.entry(root).or_default().push(i);
    }

    map.into_values().filter(|g| g.len() >= 2).collect()
}

pub async fn scan_similar_photos() -> Vec<PhotoGroup> {
    let home = dirs::home_dir().unwrap_or_default();
    let home_str = home.to_string_lossy().to_string();

    let scan_dirs = [
        home.join("Desktop"),
        home.join("Downloads"),
        home.join("Pictures"),
    ];

    let mut all_files: Vec<(String, u64, u64)> = Vec::new();
    for dir in &scan_dirs {
        if dir.exists() {
            walk_dir(dir, 0, &mut all_files);
        }
    }

    let mut screenshots: Vec<(String, u64, u64)> = Vec::new();
    let mut regulars: Vec<(String, u64, u64)> = Vec::new();

    for item in all_files {
        let name = Path::new(&item.0)
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_string();
        if is_screenshot(&name) {
            screenshots.push(item);
        } else {
            regulars.push(item);
        }
    }

    let mut groups: Vec<PhotoGroup> = Vec::new();
    let mut group_id_counter: usize = 0;

    // --- 截图：按日期分组 ---
    let mut date_map: HashMap<String, Vec<(String, u64, u64)>> = HashMap::new();
    let mut no_date: Vec<(String, u64, u64)> = Vec::new();

    for item in screenshots {
        let name = Path::new(&item.0)
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_string();
        match extract_date_key(&name) {
            Some(date) => date_map.entry(date).or_default().push(item),
            None => no_date.push(item),
        }
    }

    if !no_date.is_empty() {
        date_map.entry("no_date".to_string()).or_default().extend(no_date);
    }

    for (_, mut items) in date_map {
        if items.len() < 2 {
            continue;
        }
        items.sort_by(|a, b| b.2.cmp(&a.2));
        let total_size: u64 = items.iter().map(|(_, s, _)| s).sum();
        let photos: Vec<PhotoItem> = items
            .iter()
            .enumerate()
            .map(|(i, (path, size, modified))| {
                let name = Path::new(path)
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_string();
                PhotoItem {
                    path: path.clone(),
                    name,
                    short_path: path.replace(&home_str, "~"),
                    size_bytes: *size,
                    size_display: format_size(*size),
                    modified: *modified,
                    is_keep: i == 0,
                }
            })
            .collect();

        groups.push(PhotoGroup {
            group_id: group_id_counter,
            group_type: "screenshot".to_string(),
            photos,
            total_size,
            total_size_display: format_size(total_size),
        });
        group_id_counter += 1;
    }

    // --- 普通图片：先尝试 aHash 感知哈希分组 ---
    // items_with_hash: (path, size, modified, hash)
    // items_no_hash: HEIC 或加载失败的文件，fallback 到文件大小分组
    let mut items_with_hash: Vec<(String, u64, u64, u64)> = Vec::new();
    let mut items_no_hash: Vec<(String, u64, u64)> = Vec::new();

    for (path, size, modified) in regulars {
        match compute_ahash(&path) {
            Some(hash) => items_with_hash.push((path, size, modified, hash)),
            None => items_no_hash.push((path, size, modified)),
        }
    }

    // aHash 分组
    if !items_with_hash.is_empty() {
        let hash_groups = group_by_hash(&items_with_hash);

        for indices in hash_groups {
            let mut members: Vec<(String, u64, u64)> = indices
                .iter()
                .map(|&i| {
                    let (ref p, s, m, _) = items_with_hash[i];
                    (p.clone(), s, m)
                })
                .collect();
            members.sort_by(|a, b| b.2.cmp(&a.2));
            let total_size: u64 = members.iter().map(|(_, s, _)| s).sum();
            let photos: Vec<PhotoItem> = members
                .iter()
                .enumerate()
                .map(|(i, (path, size, modified))| {
                    let name = Path::new(path)
                        .file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .to_string();
                    PhotoItem {
                        path: path.clone(),
                        name,
                        short_path: path.replace(&home_str, "~"),
                        size_bytes: *size,
                        size_display: format_size(*size),
                        modified: *modified,
                        is_keep: i == 0,
                    }
                })
                .collect();

            groups.push(PhotoGroup {
                group_id: group_id_counter,
                group_type: "similar_image".to_string(),
                photos,
                total_size,
                total_size_display: format_size(total_size),
            });
            group_id_counter += 1;
        }
    }

    // Fallback：HEIC 等无法哈希的文件 → 文件大小 5% 容差分组
    if !items_no_hash.is_empty() {
        items_no_hash.sort_by_key(|(_, size, _)| *size);

        let mut size_groups: Vec<Vec<(String, u64, u64)>> = Vec::new();
        let mut current_group: Vec<(String, u64, u64)> = Vec::new();

        for item in items_no_hash {
            if current_group.is_empty() {
                current_group.push(item);
            } else {
                let base_size = current_group[0].1;
                let diff = if item.1 > base_size {
                    item.1 - base_size
                } else {
                    base_size - item.1
                };
                let within_tolerance =
                    base_size > 0 && (diff as f64 / base_size as f64) <= 0.05;
                if within_tolerance {
                    current_group.push(item);
                } else {
                    if current_group.len() >= 2 {
                        size_groups.push(current_group.clone());
                    }
                    current_group = vec![item];
                }
            }
        }
        if current_group.len() >= 2 {
            size_groups.push(current_group);
        }

        for mut items in size_groups {
            items.sort_by(|a, b| b.2.cmp(&a.2));
            let total_size: u64 = items.iter().map(|(_, s, _)| s).sum();
            let photos: Vec<PhotoItem> = items
                .iter()
                .enumerate()
                .map(|(i, (path, size, modified))| {
                    let name = Path::new(path)
                        .file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .to_string();
                    PhotoItem {
                        path: path.clone(),
                        name,
                        short_path: path.replace(&home_str, "~"),
                        size_bytes: *size,
                        size_display: format_size(*size),
                        modified: *modified,
                        is_keep: i == 0,
                    }
                })
                .collect();

            groups.push(PhotoGroup {
                group_id: group_id_counter,
                group_type: "similar_size".to_string(),
                photos,
                total_size,
                total_size_display: format_size(total_size),
            });
            group_id_counter += 1;
        }
    }

    // 按总大小降序排列，最值得清理的在前面
    groups.sort_by(|a, b| b.total_size.cmp(&a.total_size));

    groups
}
