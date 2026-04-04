// 浏览器隐私清理 — 扫描 + 清理浏览器缓存/Cookie/历史
use serde::Serialize;
use std::fs;
use std::path::Path;

#[derive(Debug, Serialize, Clone)]
pub struct BrowserProfile {
    pub browser: String,
    pub icon: String,
    pub categories: Vec<BrowserCategory>,
    pub total_size: u64,
    pub total_size_display: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct BrowserCategory {
    pub category_type: String,
    pub label: String,
    pub size_bytes: u64,
    pub size_display: String,
    pub paths: Vec<String>,
    pub selected: bool,
}

fn format_size(bytes: u64) -> String {
    let units: &[(&str, u64)] = &[
        ("GB", 1_073_741_824), ("MB", 1_048_576), ("KB", 1_024),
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

fn dir_size(path: &Path) -> u64 {
    if !path.exists() { return 0; }
    if path.is_file() {
        return fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    }
    let output = std::process::Command::new("du")
        .args(["-sk", &path.to_string_lossy()])
        .output();
    match output {
        Ok(o) if o.status.success() => {
            String::from_utf8_lossy(&o.stdout)
                .split_whitespace().next()
                .and_then(|n| n.parse::<u64>().ok())
                .unwrap_or(0) * 1024
        }
        _ => 0,
    }
}

struct BrowserDef {
    name: &'static str,
    icon: &'static str,
    app_path: &'static str,
    cache_paths: Vec<String>,
    cookie_paths: Vec<String>,
    history_paths: Vec<String>,
    sw_paths: Vec<String>,
}

pub fn scan_browsers() -> Vec<BrowserProfile> {
    let home = dirs::home_dir().unwrap_or_default();
    let h = home.to_string_lossy().to_string();

    let browsers = vec![
        BrowserDef {
            name: "Safari", icon: "safari",
            app_path: "/Applications/Safari.app",
            cache_paths: vec![format!("{}/Library/Caches/com.apple.Safari", h)],
            cookie_paths: vec![format!("{}/Library/Cookies/Cookies.binarycookies", h)],
            history_paths: vec![format!("{}/Library/Safari/History.db", h)],
            sw_paths: vec![],
        },
        BrowserDef {
            name: "Chrome", icon: "chrome",
            app_path: "/Applications/Google Chrome.app",
            cache_paths: vec![
                format!("{}/Library/Caches/Google/Chrome", h),
            ],
            cookie_paths: vec![
                format!("{}/Library/Application Support/Google/Chrome/Default/Cookies", h),
            ],
            history_paths: vec![
                format!("{}/Library/Application Support/Google/Chrome/Default/History", h),
            ],
            sw_paths: vec![
                format!("{}/Library/Application Support/Google/Chrome/Default/Service Worker", h),
            ],
        },
        BrowserDef {
            name: "Firefox", icon: "firefox",
            app_path: "/Applications/Firefox.app",
            cache_paths: vec![format!("{}/Library/Caches/Firefox", h)],
            cookie_paths: vec![],
            history_paths: vec![],
            sw_paths: vec![],
        },
        BrowserDef {
            name: "Arc", icon: "arc",
            app_path: "/Applications/Arc.app",
            cache_paths: vec![
                format!("{}/Library/Caches/company.thebrowser.Browser", h),
            ],
            cookie_paths: vec![
                format!("{}/Library/Application Support/Arc/User Data/Default/Cookies", h),
            ],
            history_paths: vec![
                format!("{}/Library/Application Support/Arc/User Data/Default/History", h),
            ],
            sw_paths: vec![
                format!("{}/Library/Application Support/Arc/User Data/Default/Service Worker", h),
            ],
        },
        BrowserDef {
            name: "Brave", icon: "brave",
            app_path: "/Applications/Brave Browser.app",
            cache_paths: vec![
                format!("{}/Library/Caches/BraveSoftware/Brave-Browser", h),
            ],
            cookie_paths: vec![
                format!("{}/Library/Application Support/BraveSoftware/Brave-Browser/Default/Cookies", h),
            ],
            history_paths: vec![],
            sw_paths: vec![],
        },
        BrowserDef {
            name: "Edge", icon: "edge",
            app_path: "/Applications/Microsoft Edge.app",
            cache_paths: vec![
                format!("{}/Library/Caches/Microsoft Edge", h),
            ],
            cookie_paths: vec![
                format!("{}/Library/Application Support/Microsoft Edge/Default/Cookies", h),
            ],
            history_paths: vec![],
            sw_paths: vec![],
        },
    ];

    let mut profiles = Vec::new();

    for b in browsers {
        if !Path::new(b.app_path).exists() { continue; }

        let mut categories = Vec::new();

        // Cache
        let cache_size: u64 = b.cache_paths.iter().map(|p| dir_size(Path::new(p))).sum();
        if cache_size > 0 {
            categories.push(BrowserCategory {
                category_type: "cache".to_string(),
                label: "缓存".to_string(),
                size_bytes: cache_size,
                size_display: format_size(cache_size),
                paths: b.cache_paths.into_iter().filter(|p| Path::new(p).exists()).collect(),
                selected: true,
            });
        }

        // Cookies
        let cookie_size: u64 = b.cookie_paths.iter().map(|p| dir_size(Path::new(p))).sum();
        if cookie_size > 0 {
            categories.push(BrowserCategory {
                category_type: "cookies".to_string(),
                label: "Cookies".to_string(),
                size_bytes: cookie_size,
                size_display: format_size(cookie_size),
                paths: b.cookie_paths.into_iter().filter(|p| Path::new(p).exists()).collect(),
                selected: false, // 默认不选 cookies（可能导致退出登录）
            });
        }

        // History
        let history_size: u64 = b.history_paths.iter().map(|p| dir_size(Path::new(p))).sum();
        if history_size > 0 {
            categories.push(BrowserCategory {
                category_type: "history".to_string(),
                label: "历史记录".to_string(),
                size_bytes: history_size,
                size_display: format_size(history_size),
                paths: b.history_paths.into_iter().filter(|p| Path::new(p).exists()).collect(),
                selected: false,
            });
        }

        // Service Worker
        let sw_size: u64 = b.sw_paths.iter().map(|p| dir_size(Path::new(p))).sum();
        if sw_size > 0 {
            categories.push(BrowserCategory {
                category_type: "service_worker".to_string(),
                label: "Service Worker".to_string(),
                size_bytes: sw_size,
                size_display: format_size(sw_size),
                paths: b.sw_paths.into_iter().filter(|p| Path::new(p).exists()).collect(),
                selected: true,
            });
        }

        if categories.is_empty() { continue; }

        let total: u64 = categories.iter().map(|c| c.size_bytes).sum();

        profiles.push(BrowserProfile {
            browser: b.name.to_string(),
            icon: b.icon.to_string(),
            categories,
            total_size: total,
            total_size_display: format_size(total),
        });
    }

    profiles.sort_by(|a, b| b.total_size.cmp(&a.total_size));
    profiles
}

pub fn clean_browser(paths: Vec<String>) -> u64 {
    let mut freed: u64 = 0;
    let trash_dir = dirs::home_dir().unwrap_or_default().join("Documents/trashllm");
    let _ = fs::create_dir_all(&trash_dir);
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_secs();

    for path_str in paths {
        let path = Path::new(&path_str);
        if !path.exists() { continue; }
        let size = dir_size(path);
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        let dest = trash_dir.join(format!("{}__browser__{}", name, ts));
        if fs::rename(path, &dest).is_ok() {
            freed += size;
        }
    }
    freed
}
