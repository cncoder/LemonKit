// Bedrock Usage — AWS Cost Explorer 拉近 7 天 Bedrock 费用
// 本机调用日志（~/.lemonkit/bedrock_calls.log）统计

use serde::{Deserialize, Serialize};
use tokio::process::Command;
use std::sync::Mutex;
use std::time::{Duration, Instant};

// R415: 内存级 60s cache, 防止 Abel 连续点刷新跑 4 次 aws ce (实测 1 次 1.5s, 4 次 6s)
static CACHE: Mutex<Option<(Instant, BedrockUsage)>> = Mutex::new(None);
const CACHE_TTL: Duration = Duration::from_secs(60);

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ModelUsage {
    pub model_id: String,
    pub cost_usd: f64,
    /// R411: cost 按 USAGE_TYPE 子类拆分 (Lena 反对 "Other bucket 不透明")
    /// 例: { "input-tokens": 132.71, "output-tokens": 209.13, "cache-read-input-token-count": 385.25, ... }
    /// 让 Abel 看清 cache-read 占比 vs output-tokens 等
    pub cost_breakdown: Vec<CostBreakdown>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CostBreakdown {
    pub usage_kind: String,   // "input-tokens" / "output-tokens" / "cache-read" / "cache-write" / "cache-write-1h" / "other"
    pub cost_usd: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DailyCost {
    pub date: String,
    pub cost_usd: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BedrockUsage {
    pub available: bool,
    pub error: Option<String>,
    pub month_to_date_usd: f64,
    /// R414: 上一个完整自然月用量, 用于环比
    pub last_month_usd: f64,
    /// R414: 按本月至今 daily 平均推算到月底的预计花费
    pub projected_month_end_usd: f64,
    pub last_7_days: Vec<DailyCost>,
    pub by_model: Vec<ModelUsage>,
    pub recent_local_calls: Vec<LocalCall>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct LocalCall {
    pub timestamp: String,
    pub model_id: String,
    pub advice_type: String,
    pub duration_ms: u64,
}

fn find_aws() -> Option<String> {
    for p in ["/opt/homebrew/bin/aws", "/usr/local/bin/aws", "/usr/bin/aws"] {
        if std::path::Path::new(p).exists() { return Some(p.into()); }
    }
    None
}

pub async fn scan_bedrock_usage() -> BedrockUsage {
    scan_bedrock_usage_inner(false).await
}

/// R415: 强制刷新, 跳过 cache (前端"刷新"按钮可调)
pub async fn scan_bedrock_usage_force() -> BedrockUsage {
    scan_bedrock_usage_inner(true).await
}

async fn scan_bedrock_usage_inner(force: bool) -> BedrockUsage {
    // R415: cache 命中走 cache (60s TTL)
    if !force {
        if let Ok(g) = CACHE.lock() {
            if let Some((t, ref cached)) = *g {
                if t.elapsed() < CACHE_TTL {
                    return cached.clone();
                }
            }
        }
    }

    let aws = match find_aws() {
        Some(p) => p,
        None => return BedrockUsage {
            available: false, error: Some("未安装 aws cli".into()),
            month_to_date_usd: 0.0, last_month_usd: 0.0, projected_month_end_usd: 0.0,
            last_7_days: vec![], by_model: vec![],
            recent_local_calls: read_local_calls(),
        },
    };

    // 取近 7 天日期
    let today = chrono_today();
    let seven_ago = chrono_days_ago(7);
    let month_start = chrono_month_start();
    let (last_month_start, last_month_end) = chrono_last_month_range();

    // R415: 4 个 aws ce 调用并发 (1.5s × 4 串行 = 6s → 并发 ~1.5s)
    let (cost_last_7, cost_mtd, by_model_res, last_month_res) = tokio::join!(
        get_cost(&aws, &seven_ago, &today, "DAILY"),
        get_cost_total(&aws, &month_start, &today),
        get_cost_by_model(&aws, &month_start, &today),
        get_cost_total(&aws, &last_month_start, &last_month_end),
    );
    let by_model = by_model_res.unwrap_or_default();
    let last_month_usd = last_month_res.unwrap_or(0.0);

    let result = match (cost_last_7, cost_mtd) {
        (Ok(daily), Ok(total)) => BedrockUsage {
            available: true, error: None,
            month_to_date_usd: total,
            last_month_usd,
            projected_month_end_usd: project_month_end(total, &today, &month_start),
            last_7_days: daily,
            by_model,
            recent_local_calls: read_local_calls(),
        },
        (Err(e), _) | (_, Err(e)) => BedrockUsage {
            available: false, error: Some(e),
            month_to_date_usd: 0.0, last_month_usd: 0.0, projected_month_end_usd: 0.0,
            last_7_days: vec![], by_model: vec![],
            recent_local_calls: read_local_calls(),
        },
    };

    // R415: 缓存成功结果 (避免 Abel 连续刷新打 6 次 aws ce)
    if result.available {
        if let Ok(mut g) = CACHE.lock() {
            *g = Some((Instant::now(), result.clone()));
        }
    }
    result
}

/// R410: 按 USAGE_TYPE 拉 Bedrock 用量, 聚合到 model 名
/// AWS UsageType 形如:
///   USW2-anthropic.claude-opus-4-7-mantle-cache-read-tokens-standard
///   USW2-Claude4.6Opus-cache-read-input-token-count
///   EU-Claude4.6Sonnet-input-tokens
/// 提取 model 名 + 累加 cost
async fn get_cost_by_model(aws: &str, start: &str, end: &str) -> Result<Vec<ModelUsage>, String> {
    let output = Command::new(aws)
        .args([
            "ce", "get-cost-and-usage",
            "--time-period", &format!("Start={},End={}", start, end),
            "--granularity", "MONTHLY",
            "--metrics", "UnblendedCost",
            "--filter", r#"{"Dimensions":{"Key":"SERVICE","Values":["Amazon Bedrock","Amazon Bedrock Service"]}}"#,
            "--group-by", "Type=DIMENSION,Key=USAGE_TYPE",
            "--output", "json",
        ])
        .output().await
        .map_err(|e| format!("aws cli 失败: {}", e))?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).to_string());
    }
    let json: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|e| format!("解析失败: {}", e))?;

    use std::collections::HashMap;
    // R411: 按 (model, usage_kind) 二维聚合, 让 Abel 看清 cache-read vs output-tokens 占比
    let mut agg: HashMap<(String, String), f64> = HashMap::new();
    if let Some(results) = json.get("ResultsByTime").and_then(|v| v.as_array()) {
        for r in results {
            if let Some(groups) = r.get("Groups").and_then(|v| v.as_array()) {
                for g in groups {
                    let usage_type = g.get("Keys").and_then(|v| v.as_array())
                        .and_then(|a| a.first()).and_then(|v| v.as_str()).unwrap_or("");
                    let cost = g.get("Metrics").and_then(|v| v.get("UnblendedCost"))
                        .and_then(|v| v.get("Amount")).and_then(|v| v.as_str())
                        .and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0);
                    let model = parse_model_from_usage_type(usage_type);
                    let kind = parse_usage_kind(usage_type);
                    *agg.entry((model, kind)).or_insert(0.0) += cost;
                }
            }
        }
    }

    // 聚到 model 维度 + 保留 breakdown
    let mut by_model: HashMap<String, (f64, Vec<CostBreakdown>)> = HashMap::new();
    for ((model, kind), cost) in agg {
        let entry = by_model.entry(model).or_insert((0.0, Vec::new()));
        entry.0 += cost;
        entry.1.push(CostBreakdown { usage_kind: kind, cost_usd: cost });
    }

    let mut out: Vec<ModelUsage> = by_model.into_iter()
        .filter(|(_, (total, _))| *total > 0.005)
        .map(|(model_id, (cost_usd, mut breakdown))| {
            breakdown.sort_by(|a, b| b.cost_usd.partial_cmp(&a.cost_usd).unwrap_or(std::cmp::Ordering::Equal));
            ModelUsage { model_id, cost_usd, cost_breakdown: breakdown }
        }).collect();
    out.sort_by(|a, b| b.cost_usd.partial_cmp(&a.cost_usd).unwrap_or(std::cmp::Ordering::Equal));
    Ok(out)
}

/// R411 / R412: 把 AWS UsageType 后缀映射成 token 类型
/// R412 改进 (Lena 反对采纳):
///   1. cache-write-1h → cache-write-extended (别硬编码供应商定价 ttl 到 enum 名)
///   2. 解析失败时返回 "other:<原始 key 后缀>" 透传原始信息 (不再丢)
/// 例:
///   USW2-anthropic.claude-opus-4-7-mantle-cache-read-tokens-standard → "cache-read"
///   USW2-Claude4.6Opus-cache-write-input-token-count → "cache-write"
///   USW2-Claude4.6Opus-output-tokens → "output"
///   USW2-Claude4.6Opus-cache-write-1h-input-token-count → "cache-write-extended"
///   USW2-CrossRegionInferenceFee → "other:CrossRegionInferenceFee"
fn parse_usage_kind(usage_type: &str) -> String {
    let s = usage_type;
    if s.contains("cache-read") { return "cache-read".into(); }
    // R412: cache-write-1h 重命名 cache-write-extended (向前兼容: AWS 未来若推 24h cache 不必再加新 enum)
    if s.contains("cache-write-1h") || s.contains("cache-write-tokens-1h") { return "cache-write-extended".into(); }
    if s.contains("cache-write") { return "cache-write".into(); }
    if s.contains("output-tokens") || s.contains("output-token-count") { return "output".into(); }
    if s.contains("input-tokens") || s.contains("input-token-count") { return "input".into(); }
    // R412: 解析失败透传原始 key suffix (剥 region 前缀)
    let suffix = match s.find('-') {
        Some(i) if i + 1 < s.len() => &s[i + 1..],
        _ => s,
    };
    format!("other:{}", suffix)
}

/// 把 AWS UsageType 字符串映射成可读 model 名
/// 例:
///   USW2-anthropic.claude-opus-4-7-mantle-cache-read-tokens-standard → Opus 4.7
///   USW2-Claude4.6Opus-cache-read-input-token-count → Opus 4.6
///   EU-Claude4.6Sonnet-input-tokens → Sonnet 4.6 (EU)
fn parse_model_from_usage_type(usage_type: &str) -> String {
    let s = usage_type;
    // 规范化: anthropic.claude-X-Y-Z → ClaudeX.YZ
    let known = [
        ("opus-4-7", "Opus 4.7"),
        ("Claude4.7Opus", "Opus 4.7"),
        ("opus-4-6", "Opus 4.6"),
        ("Claude4.6Opus", "Opus 4.6"),
        ("opus-4-5", "Opus 4.5"),
        ("Claude4.5Opus", "Opus 4.5"),
        ("sonnet-4-6", "Sonnet 4.6"),
        ("Claude4.6Sonnet", "Sonnet 4.6"),
        ("sonnet-4-5", "Sonnet 4.5"),
        ("Claude4.5Sonnet", "Sonnet 4.5"),
        ("haiku-4-5", "Haiku 4.5"),
        ("Claude4.5Haiku", "Haiku 4.5"),
        ("haiku-3-5", "Haiku 3.5"),
        ("sonnet-3-5", "Sonnet 3.5"),
    ];
    let mut model = "Other".to_string();
    for (pat, name) in known.iter() {
        if s.contains(pat) { model = name.to_string(); break; }
    }
    // region 前缀 (USW2/EU/APAC) 不混入 model 名, 但跨区聚合到一起
    model
}

async fn get_cost(aws: &str, start: &str, end: &str, granularity: &str) -> Result<Vec<DailyCost>, String> {
    let output = Command::new(aws)
        .args([
            "ce", "get-cost-and-usage",
            "--time-period", &format!("Start={},End={}", start, end),
            "--granularity", granularity,
            "--metrics", "UnblendedCost",
            // R+ AWS 服务名实际是 "Amazon Bedrock Service" (含 Service 后缀),
            // 旧 filter 只匹配 "Amazon Bedrock" 漏掉 99.997% 真用量 ($9694 vs $0.27).
            // 同时保留旧名以防部分账号差异.
            "--filter", r#"{"Dimensions":{"Key":"SERVICE","Values":["Amazon Bedrock","Amazon Bedrock Service"]}}"#,
            "--output", "json",
        ])
        .output().await
        .map_err(|e| format!("aws cli 失败: {}", e))?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).to_string());
    }
    let json: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|e| format!("解析失败: {}", e))?;
    let mut out = Vec::new();
    if let Some(results) = json.get("ResultsByTime").and_then(|v| v.as_array()) {
        for r in results {
            let date = r.get("TimePeriod").and_then(|v| v.get("Start"))
                .and_then(|v| v.as_str()).unwrap_or("").to_string();
            let cost = r.get("Total").and_then(|v| v.get("UnblendedCost"))
                .and_then(|v| v.get("Amount")).and_then(|v| v.as_str())
                .and_then(|s| s.parse::<f64>().ok()).unwrap_or(0.0);
            out.push(DailyCost { date, cost_usd: cost });
        }
    }
    Ok(out)
}

async fn get_cost_total(aws: &str, start: &str, end: &str) -> Result<f64, String> {
    let items = get_cost(aws, start, end, "MONTHLY").await?;
    Ok(items.iter().map(|d| d.cost_usd).sum())
}

fn read_local_calls() -> Vec<LocalCall> {
    let home = match dirs::home_dir() { Some(h) => h, None => return vec![] };
    let log = home.join(".lemonkit/bedrock_calls.log");
    let content = match std::fs::read_to_string(&log) { Ok(s) => s, Err(_) => return vec![] };
    let mut out: Vec<LocalCall> = content.lines().rev().take(20).filter_map(|line| {
        serde_json::from_str::<LocalCall>(line).ok()
    }).collect();
    out.reverse();
    out
}

fn chrono_today() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs();
    let days = now / 86400;
    days_to_date(days)
}
fn chrono_days_ago(n: u64) -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs();
    let days = now / 86400 - n;
    days_to_date(days)
}
fn chrono_month_start() -> String {
    // 近似：当前月 1 号
    let today = chrono_today();
    format!("{}-01", &today[..7])
}

/// R414: 上一个完整自然月的起止 (例: today=2026-05-19 → ("2026-04-01", "2026-05-01"))
fn chrono_last_month_range() -> (String, String) {
    let today = chrono_today();
    let (year, month): (i32, u32) = match (
        today[..4].parse::<i32>(),
        today[5..7].parse::<u32>(),
    ) {
        (Ok(y), Ok(m)) => (y, m),
        _ => return (String::new(), String::new()),
    };
    let (last_y, last_m) = if month == 1 { (year - 1, 12) } else { (year, month - 1) };
    let start = format!("{:04}-{:02}-01", last_y, last_m);
    let end = format!("{:04}-{:02}-01", year, month);
    (start, end)
}

/// R414: 按本月已消费 + 已过天数推算月底总花费
fn project_month_end(month_to_date: f64, today: &str, month_start: &str) -> f64 {
    if month_to_date <= 0.0 || today.len() < 10 || month_start.len() < 10 { return 0.0; }
    let today_day = today[8..10].parse::<u32>().unwrap_or(1);
    if today_day == 0 { return 0.0; }
    // 当月总天数
    let year = today[..4].parse::<i32>().unwrap_or(2026);
    let month = today[5..7].parse::<u32>().unwrap_or(1);
    let days_in_month = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => if (year % 4 == 0 && year % 100 != 0) || year % 400 == 0 { 29 } else { 28 },
        _ => 30,
    };
    // 已过天数: today_day (含当天, 但当天数据通常 24h 延迟, 用 today_day-1 更稳)
    // 这里用 max(1, today_day-1) 防 1 号 0 除
    let elapsed = std::cmp::max(1, today_day - 1) as f64;
    month_to_date * (days_in_month as f64) / elapsed
}

fn days_to_date(days: u64) -> String {
    // epoch days -> YYYY-MM-DD（简易算法）
    // 更稳妥的方式是 shell 调 date
    let output = std::process::Command::new("/bin/date")
        .args(["-r", &(days * 86400).to_string(), "+%Y-%m-%d"])
        .output();
    if let Ok(o) = output {
        return String::from_utf8_lossy(&o.stdout).trim().to_string();
    }
    String::new()
}
