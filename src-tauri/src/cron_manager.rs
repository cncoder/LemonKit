// Cron Manager — 列出 crontab + launchd 的定时任务

use serde::{Deserialize, Serialize};
use tokio::process::Command;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CronJob {
    pub source: String,        // "crontab" / "launchd"
    pub schedule: String,       // cron 表达式 或 描述
    pub command: String,
    pub label: Option<String>,  // launchd 专用
    pub plist_path: Option<String>,
    pub next_run: Option<String>,
}

pub async fn scan_cron_jobs() -> Vec<CronJob> {
    let mut jobs = Vec::new();

    // crontab -l
    let output = Command::new("/usr/bin/crontab").arg("-l").output().await;
    if let Ok(o) = output {
        if o.status.success() {
            let text = String::from_utf8_lossy(&o.stdout);
            for line in text.lines() {
                let t = line.trim();
                if t.is_empty() || t.starts_with('#') { continue; }
                // cron 表达式：5 字段 + 命令
                let parts: Vec<&str> = t.splitn(6, char::is_whitespace).collect();
                if parts.len() < 6 { continue; }
                let schedule = parts[..5].join(" ");
                let command = parts[5].to_string();
                jobs.push(CronJob {
                    source: "crontab".into(),
                    schedule, command,
                    label: None, plist_path: None, next_run: None,
                });
            }
        }
    }

    // launchd：扫 ~/Library/LaunchAgents 带 StartCalendarInterval 或 StartInterval
    if let Some(home) = dirs::home_dir() {
        let dir = home.join("Library/LaunchAgents");
        if let Ok(entries) = std::fs::read_dir(&dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                let name = path.file_name().unwrap_or_default().to_string_lossy().to_string();
                if !name.ends_with(".plist") { continue; }
                if name.contains(".bak") { continue; }

                let output = Command::new("/usr/bin/plutil")
                    .args(["-convert", "json", "-o", "-", path.to_str().unwrap_or("")])
                    .output().await;
                if let Ok(o) = output {
                    if let Ok(json) = serde_json::from_slice::<serde_json::Value>(&o.stdout) {
                        let has_calendar = json.get("StartCalendarInterval").is_some();
                        let interval = json.get("StartInterval").and_then(|v| v.as_u64());
                        if !has_calendar && interval.is_none() { continue; }

                        let label = json.get("Label").and_then(|v| v.as_str()).unwrap_or("").to_string();
                        let cmd_parts: Vec<String> = json.get("ProgramArguments")
                            .and_then(|v| v.as_array())
                            .map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect())
                            .unwrap_or_default();
                        let command = cmd_parts.join(" ");

                        let schedule = if has_calendar {
                            format_calendar_interval(json.get("StartCalendarInterval").unwrap())
                        } else {
                            format!("每 {} 秒", interval.unwrap_or(0))
                        };

                        jobs.push(CronJob {
                            source: "launchd".into(),
                            schedule, command,
                            label: Some(label),
                            plist_path: Some(path.to_string_lossy().to_string()),
                            next_run: None,
                        });
                    }
                }
            }
        }
    }

    jobs
}

fn format_calendar_interval(v: &serde_json::Value) -> String {
    // 可以是对象或数组
    let fmt_one = |obj: &serde_json::Value| -> String {
        let minute = obj.get("Minute").and_then(|v| v.as_i64()).map(|n| n.to_string()).unwrap_or_else(|| "*".into());
        let hour = obj.get("Hour").and_then(|v| v.as_i64()).map(|n| n.to_string()).unwrap_or_else(|| "*".into());
        let day = obj.get("Day").and_then(|v| v.as_i64()).map(|n| n.to_string()).unwrap_or_else(|| "*".into());
        let month = obj.get("Month").and_then(|v| v.as_i64()).map(|n| n.to_string()).unwrap_or_else(|| "*".into());
        let weekday = obj.get("Weekday").and_then(|v| v.as_i64()).map(|n| n.to_string()).unwrap_or_else(|| "*".into());
        format!("{} {} {} {} {}", minute, hour, day, month, weekday)
    };
    if v.is_array() {
        v.as_array().unwrap().iter().map(fmt_one).collect::<Vec<_>>().join(" | ")
    } else {
        fmt_one(v)
    }
}
