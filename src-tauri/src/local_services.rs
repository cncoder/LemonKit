// Local Services — 扫描本机 LISTEN 端口、嗅探 Web UI、识别常见服务、关联 LaunchAgent
//
// 架构：
//   scan_listening_ports (lsof) → 按 PID 分组 → 并发探测 Web UI (HTTP GET /)
//   → 识别服务名（内置映射 + 用户标签） → 关联 LaunchAgent 配置
//   → 返回 LocalService[]

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::process::Command;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct LocalService {
    pub pid: u32,
    pub process_name: String,
    pub ports: Vec<PortInfo>,
    pub memory_mb: u64,
    pub cpu_percent: f32,
    pub service_name: String,     // "RSSHub" / "Ollama" / 无则为 process_name
    pub has_web_ui: bool,
    pub web_url: Option<String>,  // 第一个可访问的 HTTP 端口
    pub web_title: Option<String>, // HTML <title>
    pub launch_agent: Option<String>, // 关联的 plist 文件名
    pub suspicious: bool,         // 可疑（CPU=0 + 连接少）
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PortInfo {
    pub port: u16,
    pub protocol: String,       // tcp / tcp6
    pub bind: String,           // "127.0.0.1" / "*" / "::1"
    pub service_type: Option<String>, // "HTTP" / "JSON-API" / "WebSocket" / "Unknown"
}

/// 内置服务名映射
fn known_service_name(port: u16, process: &str) -> Option<&'static str> {
    match port {
        1200 => Some("RSSHub"),
        1420 => Some("Vite Dev Server"),
        3001 => Some("Docker App"),
        3589 => Some("World Monitor"),
        7890 => Some("Stash / Clash HTTP"),
        7891 => Some("Stash SOCKS"),
        7897 => Some("Clash HTTP"),
        8080 => Some("HTTP Alt"),
        8123 => Some("Home Assistant"),
        8686 => Some("OpenClaw Voice"),
        9090 => Some("Clash Dashboard"),
        9200 => Some("Elasticsearch"),
        9222 => Some("Chrome DevTools"),
        9464 => Some("Metrics Exporter"),
        11434 => Some("Ollama"),
        27017 => Some("MongoDB"),
        _ => match process {
            p if p.starts_with("com.docke") => Some("Docker Desktop"),
            "rapportd" => Some("AirDrop / Rapport"),
            _ => None,
        },
    }
}

/// 扫描所有 LISTEN 端口（主入口）
pub async fn scan_local_services() -> Result<Vec<LocalService>, String> {
    let raw = run_lsof().await?;
    let port_entries = parse_lsof(&raw);
    let mut by_pid: HashMap<u32, Vec<(PortInfo, String)>> = HashMap::new();

    for (pid, proc_name, port_info) in port_entries {
        by_pid.entry(pid).or_default().push((port_info, proc_name));
    }

    let launch_agents = scan_launch_agents().await;

    let mut services: Vec<LocalService> = Vec::new();
    for (pid, entries) in by_pid {
        let process_name = entries[0].1.clone();
        let ports: Vec<PortInfo> = entries.into_iter().map(|(p, _)| p).collect();

        // 取任一 HTTP/TCP 端口探测 Web UI（优先 127.0.0.1 / * 绑定，IPv4 优先）
        let probe_port = ports.iter()
            .find(|p| p.bind != "::1" && p.protocol == "tcp")
            .or_else(|| ports.first())
            .map(|p| p.port);

        let (has_web_ui, web_url, web_title, svc_type) = if let Some(port) = probe_port {
            probe_web(port).await
        } else {
            (false, None, None, None)
        };

        // 标服务类型到 port_info（用第一个探测结果覆盖所有端口类型留简单）
        let mut ports_typed = ports.clone();
        if let Some(t) = svc_type.clone() {
            if let Some(p) = ports_typed.iter_mut().find(|p| Some(p.port) == probe_port) {
                p.service_type = Some(t);
            }
        }

        // 识别服务名
        let service_name = ports.iter()
            .find_map(|p| known_service_name(p.port, &process_name))
            .map(|s| s.to_string())
            .or_else(|| web_title.clone())
            .unwrap_or_else(|| process_name.clone());

        // 关联 LaunchAgent
        let launch_agent = launch_agents.iter()
            .find(|la| la.pid == Some(pid) || la.label.contains(&process_name))
            .map(|la| la.filename.clone());

        // 可疑判定
        let (memory_mb, cpu_percent) = process_stats(pid).await;
        // R+ 排除 macOS 系统/常用开发服务 — 即便 CPU 低 + 无 Web UI 也属正常
        let process_lower = process_name.to_lowercase();
        let trusted = matches!(
            process_lower.as_str(),
            "rapportd"            // AirDrop / Handoff
            | "mdnsresponder"     // mDNS
            | "configd"           // 系统配置
            | "controlcenter"
            | "cfprefsd"
            | "trustd"
            | "syslogd"
            | "launchd"
            | "windowserver"
            | "loginwindow"
            | "nsurlsessiond"
            | "sharingd"
            | "remoted"
            | "adb"               // Android 调试桥, Abel 自装可信
            | "node"              // Node 开发常态可信
            | "python"
            | "python3"
            | "python3.1"         // 含 python3.10/3.11/3.12/3.13 等
            | "python3.10"
            | "python3.11"
            | "python3.12"
            | "python3.13"
            | "ruby"
            | "redis-server"
            | "postgres"
            | "mysqld"
            | "mongod"
            | "docker"
            | "com.docker.backend"
            | "ssh"
            | "sshd"
            | "ollama"
            | "ngrok"
            | "claude"            // Claude Code CLI
        ) || process_lower.starts_with("python3.")
            || process_lower.starts_with("ruby")
            || process_lower.contains("openclaw")
            || process_lower.contains("lark")
            || process_lower.contains("feishu");

        let suspicious = !trusted
            && cpu_percent < 0.5
            && !has_web_ui
            && memory_mb < 20;

        services.push(LocalService {
            pid,
            process_name,
            ports: ports_typed,
            memory_mb,
            cpu_percent,
            service_name,
            has_web_ui,
            web_url,
            web_title,
            launch_agent,
            suspicious,
        });
    }

    // 排序：有 Web UI 优先 > 已识别服务 > 内存大
    services.sort_by(|a, b| {
        b.has_web_ui.cmp(&a.has_web_ui)
            .then_with(|| b.memory_mb.cmp(&a.memory_mb))
    });

    Ok(services)
}

/// 跑 lsof 获取 LISTEN 端口
async fn run_lsof() -> Result<String, String> {
    // 使用绝对路径避免 PATH 问题
    let lsof = ["/usr/sbin/lsof", "/usr/bin/lsof"].iter()
        .find(|p| std::path::Path::new(p).exists())
        .map(|s| s.to_string())
        .unwrap_or_else(|| "lsof".to_string());

    let output = Command::new(&lsof)
        .args(["-iTCP", "-sTCP:LISTEN", "-P", "-n"])
        .output()
        .await
        .map_err(|e| format!("执行 lsof 失败: {}", e))?;

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

/// 解析 lsof 输出
fn parse_lsof(raw: &str) -> Vec<(u32, String, PortInfo)> {
    let mut out = Vec::new();
    for line in raw.lines().skip(1) {
        let cols: Vec<&str> = line.split_whitespace().collect();
        if cols.len() < 10 { continue; }
        let proc_name = cols[0].to_string();
        let pid: u32 = match cols[1].parse() { Ok(n) => n, Err(_) => continue };
        let proto = cols[7].to_string().to_lowercase();
        let addr = cols[8];

        // addr 形如 "*:1200" / "127.0.0.1:3589" / "[::1]:18789"
        let (bind, port_str) = if let Some(idx) = addr.rfind(':') {
            (addr[..idx].trim_matches(|c| c == '[' || c == ']').to_string(), &addr[idx + 1..])
        } else {
            continue;
        };
        let port: u16 = match port_str.parse() { Ok(n) => n, Err(_) => continue };

        out.push((pid, proc_name, PortInfo {
            port,
            protocol: proto,
            bind,
            service_type: None,
        }));
    }
    out
}

/// 探测 Web UI — HTTP GET / with 2s timeout
async fn probe_web(port: u16) -> (bool, Option<String>, Option<String>, Option<String>) {
    let url = format!("http://127.0.0.1:{}/", port);

    let result = tokio::time::timeout(Duration::from_secs(2), async {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).await.ok()?;
        let req = format!(
            "GET / HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nUser-Agent: LemonKit/0.1\r\nConnection: close\r\nAccept: */*\r\n\r\n",
            port
        );
        stream.write_all(req.as_bytes()).await.ok()?;
        let mut buf = Vec::with_capacity(4096);
        let _ = tokio::time::timeout(Duration::from_millis(1500), async {
            let mut tmp = [0u8; 2048];
            loop {
                match stream.read(&mut tmp).await {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        buf.extend_from_slice(&tmp[..n]);
                        if buf.len() > 8192 { break; }
                    }
                }
            }
        }).await;
        Some(buf)
    }).await;

    let buf = match result {
        Ok(Some(b)) if !b.is_empty() => b,
        _ => return (false, None, None, None),
    };

    let text = String::from_utf8_lossy(&buf);
    // 只有看起来是 HTTP 响应才算
    if !text.starts_with("HTTP/") {
        return (false, None, None, Some("Unknown".into()));
    }

    let lower = text.to_ascii_lowercase();
    let is_html = lower.contains("content-type: text/html")
        || lower.contains("content-type:text/html")
        || lower.contains("<html")
        || lower.contains("<!doctype html");
    let is_json = lower.contains("content-type: application/json")
        || lower.contains("content-type:application/json");

    let service_type = if is_html { "HTTP" }
        else if is_json { "JSON-API" }
        else { "HTTP-Other" };

    let title = if is_html {
        extract_title(&text)
    } else {
        None
    };

    (is_html, Some(url), title, Some(service_type.to_string()))
}

fn extract_title(html: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let start = lower.find("<title")?;
    let gt = html[start..].find('>')? + start + 1;
    let end = lower[gt..].find("</title>")? + gt;
    let t = html[gt..end].trim();
    if t.is_empty() { None } else { Some(t.to_string()) }
}

#[derive(Debug, Clone)]
struct LaunchAgentInfo {
    filename: String,
    label: String,
    pid: Option<u32>,
}

async fn scan_launch_agents() -> Vec<LaunchAgentInfo> {
    let mut out = Vec::new();
    let home = match dirs::home_dir() { Some(h) => h, None => return out };
    let dir = home.join("Library/LaunchAgents");
    let entries = match std::fs::read_dir(&dir) { Ok(e) => e, Err(_) => return out };

    // launchctl list 拿 label -> pid
    let list = Command::new("launchctl").arg("list").output().await.ok();
    let mut label_pid: HashMap<String, u32> = HashMap::new();
    if let Some(o) = list {
        let text = String::from_utf8_lossy(&o.stdout).to_string();
        for line in text.lines().skip(1) {
            let cols: Vec<&str> = line.split_whitespace().collect();
            if cols.len() >= 3 {
                if let Ok(pid) = cols[0].parse::<u32>() {
                    label_pid.insert(cols[2].to_string(), pid);
                }
            }
        }
    }

    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) != Some("plist") { continue; }
        let filename = path.file_name().unwrap_or_default().to_string_lossy().to_string();
        let label = filename.trim_end_matches(".plist").to_string();
        let pid = label_pid.get(&label).copied();
        out.push(LaunchAgentInfo { filename, label, pid });
    }
    out
}

async fn process_stats(pid: u32) -> (u64, f32) {
    // 用 ps 拿 rss（KB）和 %cpu
    let output = Command::new("/bin/ps")
        .args(["-o", "rss=,%cpu=", "-p", &pid.to_string()])
        .output()
        .await;
    if let Ok(o) = output {
        let s = String::from_utf8_lossy(&o.stdout);
        let parts: Vec<&str> = s.split_whitespace().collect();
        if parts.len() >= 2 {
            let rss_kb: u64 = parts[0].parse().unwrap_or(0);
            let cpu: f32 = parts[1].parse().unwrap_or(0.0);
            return (rss_kb / 1024, cpu);
        }
    }
    (0, 0.0)
}

/// Kill 进程（SIGTERM，5s 无响应再 SIGKILL）
pub async fn kill_process(pid: u32) -> Result<String, String> {
    let _ = Command::new("/bin/kill").args(["-TERM", &pid.to_string()]).output().await;
    tokio::time::sleep(Duration::from_secs(5)).await;
    // 检查还在不在
    let still = Command::new("/bin/ps").args(["-p", &pid.to_string()]).output().await
        .map(|o| o.status.success()).unwrap_or(false);
    if still {
        let _ = Command::new("/bin/kill").args(["-KILL", &pid.to_string()]).output().await;
        Ok(format!("已强制结束 PID {}", pid))
    } else {
        Ok(format!("已优雅结束 PID {}", pid))
    }
}
