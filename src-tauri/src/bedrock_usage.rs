// Bedrock Usage — AWS Cost Explorer 拉近 7 天 Bedrock 费用
// 本机调用日志（~/.lemonkit/bedrock_calls.log）统计

use serde::{Deserialize, Serialize};
use tokio::process::Command;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ModelUsage {
    pub model_id: String,
    pub calls: u64,
    pub input_tokens: u64,
    pub output_tokens: u64,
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
    let aws = match find_aws() {
        Some(p) => p,
        None => return BedrockUsage {
            available: false, error: Some("未安装 aws cli".into()),
            month_to_date_usd: 0.0, last_7_days: vec![], by_model: vec![],
            recent_local_calls: read_local_calls(),
        },
    };

    // 取近 7 天日期
    let today = chrono_today();
    let seven_ago = chrono_days_ago(7);
    let month_start = chrono_month_start();

    // aws ce get-cost-and-usage
    let cost_last_7 = get_cost(&aws, &seven_ago, &today, "DAILY").await;
    let cost_mtd = get_cost_total(&aws, &month_start, &today).await;
    // R410: 拉本月按 USAGE_TYPE 分组, 聚合到 model 维度
    let by_model = get_cost_by_model(&aws, &month_start, &today).await.unwrap_or_default();

    match (cost_last_7, cost_mtd) {
        (Ok(daily), Ok(total)) => BedrockUsage {
            available: true, error: None,
            month_to_date_usd: total,
            last_7_days: daily,
            by_model,
            recent_local_calls: read_local_calls(),
        },
        (Err(e), _) | (_, Err(e)) => BedrockUsage {
            available: false, error: Some(e),
            month_to_date_usd: 0.0, last_7_days: vec![], by_model: vec![],
            recent_local_calls: read_local_calls(),
        },
    }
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
    let mut agg: HashMap<String, f64> = HashMap::new();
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
                    *agg.entry(model).or_insert(0.0) += cost;
                }
            }
        }
    }

    let mut out: Vec<ModelUsage> = agg.into_iter()
        .filter(|(_, v)| *v > 0.005)  // 过滤几乎 0 的
        .map(|(model_id, cost_usd)| ModelUsage {
            model_id, calls: 0, input_tokens: 0, output_tokens: 0, cost_usd,
        }).collect();
    out.sort_by(|a, b| b.cost_usd.partial_cmp(&a.cost_usd).unwrap_or(std::cmp::Ordering::Equal));
    Ok(out)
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
