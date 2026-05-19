// Health Check — 本机关键服务的业务端点探测
//
// 不只看端口有没有在监听（那只是 TCP 层），而是发真实业务请求看返回是否正常。
// 例如 HA 返回 401/200 都算活着，返回 502/timeout 算挂了。

use serde::{Deserialize, Serialize};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct HealthCheck {
    pub name: String,           // "Home Assistant"
    pub endpoint: String,       // "http://127.0.0.1:8123/api/"
    pub category: String,       // "smart-home" / "llm" / "iot" / "infra"
    pub status: String,         // "healthy" / "degraded" / "down" / "unknown"
    pub message: String,        // 详情
    pub latency_ms: Option<u64>,
    pub http_status: Option<u16>,
}

#[derive(Debug, Clone)]
struct Probe {
    name: &'static str,
    category: &'static str,
    port: u16,
    path: &'static str,
    // 认为健康的响应签名：
    //   http_status_in:    任一状态码匹配即 healthy（如 401 对 HA 也算活）
    //   body_contains:     body 含此字符串即 healthy
    expected_status: &'static [u16],
    expected_body: Option<&'static str>,
    // R+ optional=true 时, 端口未监听 → 标 "未运行" 而不是红色 "down"
    // 用于本机可能没装的服务 (Ollama 等)
    optional: bool,
}

const PROBES: &[Probe] = &[
    // 智能家居
    Probe {
        name: "Home Assistant",
        category: "smart-home",
        port: 8123,
        path: "/",
        expected_status: &[200, 401, 301, 302],
        expected_body: None,
        optional: false,
    },
    // 小智机器人后端
    Probe {
        name: "小智 LiteLLM",
        category: "llm",
        port: 4000,
        path: "/health/readiness",
        expected_status: &[200],
        expected_body: None,
        optional: false,
    },
    Probe {
        name: "小智 Server",
        category: "iot",
        port: 8000,
        path: "/",
        expected_status: &[200, 404, 405],
        expected_body: None,
        optional: false,
    },
    // Ollama
    Probe {
        name: "Ollama",
        category: "llm",
        port: 11434,
        path: "/api/tags",
        expected_status: &[200],
        expected_body: Some("models"),
        optional: true,
    },
    // OpenClaw
    Probe {
        name: "OpenClaw Gateway",
        category: "infra",
        port: 18789,
        path: "/",
        expected_status: &[200, 404, 401],
        expected_body: None,
        optional: false,
    },
    Probe {
        name: "OpenClaw Voice",
        category: "infra",
        port: 8686,
        path: "/",
        expected_status: &[200, 404, 401, 405],
        expected_body: None,
        optional: false,
    },
    // 监控
    Probe {
        name: "World Monitor",
        category: "infra",
        port: 3589,
        path: "/",
        expected_status: &[200],
        expected_body: None,
        optional: false,
    },
    // RSSHub
    Probe {
        name: "RSSHub",
        category: "infra",
        port: 1200,
        path: "/",
        expected_status: &[200],
        expected_body: None,
        optional: false,
    },
    // 代理
    Probe {
        name: "Clash Dashboard",
        category: "infra",
        port: 9090,
        path: "/version",
        expected_status: &[200, 401],
        expected_body: None,
        optional: false,
    },
];

pub async fn run_health_checks() -> Vec<HealthCheck> {
    let port_probes = PROBES.iter().map(|p| run_probe(p));
    let mut results = futures::future::join_all(port_probes).await;
    results.extend(run_data_source_checks().await);
    results
}

/// 数据源文件检查（如天气预报 JSON 文件是否新鲜）
async fn run_data_source_checks() -> Vec<HealthCheck> {
    let mut out = Vec::new();
    let home = match dirs::home_dir() { Some(h) => h, None => return out };

    // 天气数据（~/Documents/pubdata/latest_weather.json）
    out.push(check_json_file(
        "天气预报数据",
        "weather",
        &home.join("Documents/pubdata/latest_weather.json"),
        3600, // 1 小时内算新鲜
    ));
    out.push(check_json_file(
        "天气历史归档",
        "weather",
        &home.join("Documents/pubdata/weather.json"),
        86400 * 2, // 2 天内算新鲜
    ));

    out
}

fn check_json_file(name: &str, category: &str, path: &std::path::Path, fresh_secs: u64) -> HealthCheck {
    let endpoint = path.display().to_string();
    let meta = match std::fs::metadata(path) {
        Ok(m) => m,
        Err(_) => {
            return HealthCheck {
                name: name.into(),
                endpoint,
                category: category.into(),
                status: "down".into(),
                message: "文件不存在".into(),
                latency_ms: None,
                http_status: None,
            };
        }
    };

    let modified = meta.modified().ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let age_secs = now.saturating_sub(modified);
    let size_kb = meta.len() / 1024;

    // 验证是合法 JSON
    let content_ok = std::fs::read_to_string(path).ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .is_some();

    let (status, message) = if !content_ok {
        ("degraded".into(), format!("文件损坏（非合法 JSON），{}KB", size_kb))
    } else if age_secs > fresh_secs {
        ("degraded".into(), format!("数据过期（{}），{}KB", format_duration(age_secs), size_kb))
    } else {
        ("healthy".into(), format!("{} 前更新，{}KB", format_duration(age_secs), size_kb))
    };

    HealthCheck {
        name: name.into(),
        endpoint,
        category: category.into(),
        status,
        message,
        latency_ms: None,
        http_status: None,
    }
}

fn format_duration(secs: u64) -> String {
    if secs < 60 { format!("{}s", secs) }
    else if secs < 3600 { format!("{}min", secs / 60) }
    else if secs < 86400 { format!("{}h", secs / 3600) }
    else { format!("{}d", secs / 86400) }
}

async fn run_probe(probe: &Probe) -> HealthCheck {
    let endpoint = format!("http://127.0.0.1:{}{}", probe.port, probe.path);
    let start = std::time::Instant::now();

    let result = tokio::time::timeout(Duration::from_secs(3), async {
        let mut stream = TcpStream::connect(("127.0.0.1", probe.port)).await?;
        let req = format!(
            "GET {} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nUser-Agent: LemonKit-HealthCheck/0.1\r\nConnection: close\r\nAccept: */*\r\n\r\n",
            probe.path, probe.port
        );
        stream.write_all(req.as_bytes()).await?;
        let mut buf = Vec::with_capacity(8192);
        let mut tmp = [0u8; 2048];
        loop {
            match stream.read(&mut tmp).await {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    buf.extend_from_slice(&tmp[..n]);
                    if buf.len() > 16384 { break; }
                }
            }
        }
        Ok::<Vec<u8>, std::io::Error>(buf)
    }).await;

    let latency_ms = start.elapsed().as_millis() as u64;

    let buf = match result {
        Ok(Ok(b)) if !b.is_empty() => b,
        Ok(Err(e)) => {
            // R+ optional 服务连不上 = 未安装/未运行, 不当 down 红色告警
            let (status, message) = if probe.optional {
                ("unknown".into(), format!("未运行（可选服务）: {}", e))
            } else {
                ("down".into(), format!("连接失败: {}", e))
            };
            return HealthCheck {
                name: probe.name.into(),
                endpoint,
                category: probe.category.into(),
                status,
                message,
                latency_ms: None,
                http_status: None,
            };
        }
        _ => {
            // R+ 同上 — optional 服务超时不算告警
            let (status, message) = if probe.optional {
                ("unknown".into(), "未运行（可选服务）".into())
            } else {
                ("down".into(), "超时或无响应（端口未监听）".into())
            };
            return HealthCheck {
                name: probe.name.into(),
                endpoint,
                category: probe.category.into(),
                status,
                message,
                latency_ms: None,
                http_status: None,
            };
        }
    };

    let text = String::from_utf8_lossy(&buf);
    let http_status = parse_status_code(&text);

    // 先检查 HTTP 状态码
    let status_ok = http_status.map(|c| probe.expected_status.contains(&c)).unwrap_or(false);
    // 再检查 body 关键字
    let body_ok = match probe.expected_body {
        None => true,
        Some(kw) => text.to_ascii_lowercase().contains(&kw.to_ascii_lowercase()),
    };

    let (status, message) = if status_ok && body_ok {
        ("healthy".to_string(), format!("HTTP {} · {}ms", http_status.unwrap_or(0), latency_ms))
    } else if http_status.is_some() {
        ("degraded".to_string(), format!("响应异常: HTTP {}", http_status.unwrap_or(0)))
    } else {
        ("degraded".to_string(), "响应非 HTTP 或格式异常".into())
    };

    HealthCheck {
        name: probe.name.into(),
        endpoint,
        category: probe.category.into(),
        status,
        message,
        latency_ms: Some(latency_ms),
        http_status,
    }
}

fn parse_status_code(response: &str) -> Option<u16> {
    let first_line = response.lines().next()?;
    let parts: Vec<&str> = first_line.split_whitespace().collect();
    if parts.len() < 2 { return None; }
    parts[1].parse().ok()
}
