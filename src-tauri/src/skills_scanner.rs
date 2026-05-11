// Skills Scanner — 扫描 Claude Code / OpenClaw 的 skills 目录
// 读取每个 SKILL.md 的 frontmatter (name, description) 和文件元信息

use serde::Serialize;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Serialize, Clone)]
pub struct Skill {
    pub source: String,        // "claude-code" | "openclaw"
    pub name: String,
    pub description: String,
    pub path: String,          // SKILL.md 完整路径
    pub size_bytes: u64,
    pub last_modified: String, // ISO 8601 date string
}

pub fn scan() -> Vec<Skill> {
    let mut out = Vec::new();
    let home = match dirs::home_dir() {
        Some(h) => h,
        None => return out,
    };

    let sources: &[(&str, &str)] = &[
        ("claude-code", ".claude/skills"),
        ("openclaw", ".openclaw/workspace/skills"),
    ];

    for (source_id, rel_path) in sources {
        let skills_dir = home.join(rel_path);
        if !skills_dir.exists() {
            continue;
        }

        let entries = match std::fs::read_dir(&skills_dir) {
            Ok(e) => e,
            Err(_) => continue,
        };

        for entry in entries.flatten() {
            let skill_dir = entry.path();
            if !skill_dir.is_dir() {
                continue;
            }

            let skill_md = skill_dir.join("SKILL.md");
            if !skill_md.exists() {
                continue;
            }

            let content = match std::fs::read_to_string(&skill_md) {
                Ok(c) => c,
                Err(_) => continue,
            };

            let meta = std::fs::metadata(&skill_md);
            let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
            let last_modified = meta
                .and_then(|m| m.modified())
                .map(|t| format_time(t))
                .unwrap_or_default();

            let (name, description) = parse_frontmatter(&content);

            // 若 frontmatter 里没有 name，用目录名代替
            let name = if name.is_empty() {
                skill_dir
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default()
            } else {
                name
            };

            out.push(Skill {
                source: source_id.to_string(),
                name,
                description,
                path: skill_md.to_string_lossy().into_owned(),
                size_bytes,
                last_modified,
            });
        }
    }

    // 按 source 再按 name 排序
    out.sort_by(|a, b| a.source.cmp(&b.source).then(a.name.cmp(&b.name)));
    out
}

/// Parse YAML frontmatter block `---\nkey: value\n---`
/// Returns (name, description); empty string if missing.
fn parse_frontmatter(content: &str) -> (String, String) {
    let trimmed = content.trim_start();
    if !trimmed.starts_with("---") {
        return (String::new(), String::new());
    }

    let rest = &trimmed[3..]; // skip first ---
    let end = match rest.find("---") {
        Some(i) => i,
        None => return (String::new(), String::new()),
    };

    let fm_block = &rest[..end];
    let mut name = String::new();
    let mut description = String::new();

    for line in fm_block.lines() {
        let line = line.trim();
        if let Some(val) = line.strip_prefix("name:") {
            name = val.trim().to_string();
        } else if let Some(val) = line.strip_prefix("description:") {
            description = val.trim().to_string();
        }
    }

    (name, description)
}

fn format_time(t: SystemTime) -> String {
    let secs = t
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();

    // Simple conversion to YYYY-MM-DD
    // Using a minimal implementation to avoid extra dependencies
    let days_since_epoch = secs / 86400;
    let seconds_in_day = secs % 86400;
    let hours = seconds_in_day / 3600;
    let minutes = (seconds_in_day % 3600) / 60;

    // Gregorian calendar calculation
    let (year, month, day) = days_to_ymd(days_since_epoch);

    format!("{:04}-{:02}-{:02} {:02}:{:02}", year, month, day, hours, minutes)
}

fn days_to_ymd(days: u64) -> (u64, u64, u64) {
    // Days since 1970-01-01
    let mut y = 1970u64;
    let mut d = days;

    loop {
        let leap = is_leap(y);
        let days_in_year = if leap { 366 } else { 365 };
        if d < days_in_year {
            break;
        }
        d -= days_in_year;
        y += 1;
    }

    let leap = is_leap(y);
    let month_days: [u64; 12] = [
        31, if leap { 29 } else { 28 },
        31, 30, 31, 30,
        31, 31, 30, 31, 30, 31,
    ];

    let mut m = 1u64;
    for &md in &month_days {
        if d < md {
            break;
        }
        d -= md;
        m += 1;
    }

    (y, m, d + 1)
}

fn is_leap(y: u64) -> bool {
    (y % 4 == 0 && y % 100 != 0) || y % 400 == 0
}
