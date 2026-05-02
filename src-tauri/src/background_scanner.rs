// Background Scanner — 1800s 周期空闲检查 + 扫描 + 通知节流

use crate::idle_detector;
use crate::health_check;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;
use tokio::sync::Mutex;

const SCAN_INTERVAL_SECS: u64 = 1800;    // 30 min
const DEEP_SCAN_COOLDOWN_SECS: u64 = 6 * 3600; // 6h
const NOTIFY_COOLDOWN_SECS: u64 = 24 * 3600;   // 每日最多 1 条

const CLEANABLE_NOTIFY_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const DISK_NOTIFY_PERCENT: f32 = 10.0;

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct ScanState {
    pub last_light_scan_at: u64,
    pub last_deep_scan_at: u64,
    pub last_notification_at: u64,
    pub last_idle_check_at: u64,
    pub last_idle_status: String,
    pub consecutive_idle_count: u32,
    pub cleanable_bytes: u64,
    pub disk_free_bytes: u64,
    pub disk_total_bytes: u64,
    pub unhealthy_services: Vec<String>,
}

fn state_path() -> PathBuf {
    let home = dirs::home_dir().unwrap_or_default();
    home.join("Library/Application Support/LemonKit/scan_state.json")
}

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub async fn load_state() -> ScanState {
    let path = state_path();
    match std::fs::read_to_string(&path) {
        Ok(s) => serde_json::from_str(&s).unwrap_or_default(),
        Err(_) => ScanState::default(),
    }
}

pub async fn save_state(state: &ScanState) {
    let path = state_path();
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(s) = serde_json::to_string_pretty(state) {
        let _ = std::fs::write(&path, s);
    }
}

/// 启动后台扫描循环
pub fn spawn_scanner(app: AppHandle) {
    let state = Arc::new(Mutex::new(ScanState::default()));
    let state_clone = state.clone();

    tauri::async_runtime::spawn(async move {
        // 启动时加载持久化状态
        let loaded = load_state().await;
        {
            let mut s = state_clone.lock().await;
            *s = loaded;
        }

        loop {
            tokio::time::sleep(Duration::from_secs(SCAN_INTERVAL_SECS)).await;

            let idle = idle_detector::check_idle().await;
            let mut s = state_clone.lock().await;
            s.last_idle_check_at = now_secs();
            s.last_idle_status = idle.reason.clone();

            if idle.is_idle {
                s.consecutive_idle_count += 1;
            } else {
                s.consecutive_idle_count = 0;
            }

            // 连续 2 次稳定空闲才算"稳定空闲"
            let stable_idle = s.consecutive_idle_count >= 2;
            drop(s);

            if !stable_idle { continue; }

            // 轻扫
            run_light_scan(&app, &state_clone).await;

            // 深扫冷却检查
            let deep_ready = {
                let s = state_clone.lock().await;
                now_secs().saturating_sub(s.last_deep_scan_at) >= DEEP_SCAN_COOLDOWN_SECS
            };
            if deep_ready {
                run_deep_scan(&app, &state_clone).await;
            }

            // 保存状态
            let s = state_clone.lock().await;
            save_state(&s).await;
        }
    });
}

async fn run_light_scan(app: &AppHandle, state: &Arc<Mutex<ScanState>>) {
    // 磁盘可用
    let (free, total) = get_disk_space().await;
    // 健康检查
    let checks = health_check::run_health_checks().await;
    let unhealthy: Vec<String> = checks.iter()
        .filter(|c| c.status == "down")
        .map(|c| c.name.clone())
        .collect();

    let mut s = state.lock().await;
    s.last_light_scan_at = now_secs();
    s.disk_free_bytes = free;
    s.disk_total_bytes = total;
    s.unhealthy_services = unhealthy.clone();
    drop(s);

    // 通知：磁盘紧张
    let disk_percent = if total > 0 { (free as f32 / total as f32) * 100.0 } else { 100.0 };
    if disk_percent < DISK_NOTIFY_PERCENT {
        try_notify(app, state,
            "LemonKit · 磁盘空间不足",
            &format!("剩余 {:.1}%（{}）", disk_percent, format_bytes(free))).await;
    } else if !unhealthy.is_empty() {
        try_notify(app, state,
            "LemonKit · 服务异常",
            &format!("下列服务无响应：{}", unhealthy.join(", "))).await;
    }
}

async fn run_deep_scan(app: &AppHandle, state: &Arc<Mutex<ScanState>>) {
    // 调用现有 mole_bridge 轻扫（deep scan 真跑起来可能很久，这里只是标记时间）
    let items = crate::mole_bridge::scan_cleanable().await.unwrap_or_default();
    let cleanable: u64 = items.iter().map(|i| i.size_bytes).sum();

    let mut s = state.lock().await;
    s.last_deep_scan_at = now_secs();
    s.cleanable_bytes = cleanable;
    drop(s);

    if cleanable > CLEANABLE_NOTIFY_BYTES {
        try_notify(app, state,
            "LemonKit · 可清理空间",
            &format!("发现 {} 可清理", format_bytes(cleanable))).await;
    }
}

async fn try_notify(app: &AppHandle, state: &Arc<Mutex<ScanState>>, title: &str, body: &str) {
    let mut s = state.lock().await;
    if now_secs().saturating_sub(s.last_notification_at) < NOTIFY_COOLDOWN_SECS {
        return;
    }
    s.last_notification_at = now_secs();
    drop(s);

    let _ = app.notification().builder()
        .title(title)
        .body(body)
        .show();
}

async fn get_disk_space() -> (u64, u64) {
    // df -k /
    let output = tokio::process::Command::new("/bin/df").args(["-k", "/"]).output().await;
    if let Ok(o) = output {
        let text = String::from_utf8_lossy(&o.stdout);
        if let Some(line) = text.lines().nth(1) {
            let cols: Vec<&str> = line.split_whitespace().collect();
            if cols.len() >= 4 {
                let total: u64 = cols[1].parse::<u64>().unwrap_or(0) * 1024;
                let free: u64 = cols[3].parse::<u64>().unwrap_or(0) * 1024;
                return (free, total);
            }
        }
    }
    (0, 0)
}

fn format_bytes(b: u64) -> String {
    const KB: u64 = 1024;
    const MB: u64 = KB * 1024;
    const GB: u64 = MB * 1024;
    if b >= GB { format!("{:.2} GB", b as f64 / GB as f64) }
    else if b >= MB { format!("{:.2} MB", b as f64 / MB as f64) }
    else if b >= KB { format!("{:.2} KB", b as f64 / KB as f64) }
    else { format!("{} B", b) }
}
