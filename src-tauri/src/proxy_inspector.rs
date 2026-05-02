// Proxy Inspector — 系统代理、shell 环境代理、Clash/Stash 进程状态

use serde::{Deserialize, Serialize};
use tokio::process::Command;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ProxyInfo {
    pub system_http: Option<ProxyEntry>,
    pub system_https: Option<ProxyEntry>,
    pub system_socks: Option<ProxyEntry>,
    pub env_http: Option<String>,
    pub env_https: Option<String>,
    pub env_all: Option<String>,
    pub env_no: Option<String>,
    pub clash_running: bool,
    pub stash_running: bool,
    pub clash_port: Option<u16>,
    pub active_proxy_service: String, // "Clash" / "Stash" / "无" / "系统原生"
    pub warnings: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ProxyEntry {
    pub enabled: bool,
    pub host: String,
    pub port: u16,
}

pub async fn inspect_proxy() -> ProxyInfo {
    let sys_http = read_system_proxy("getwebproxy").await;
    let sys_https = read_system_proxy("getsecurewebproxy").await;
    let sys_socks = read_system_proxy("getsocksfirewallproxy").await;

    // 从用户默认 shell 读取（zsh）
    let env_http = read_env("http_proxy").await;
    let env_https = read_env("https_proxy").await;
    let env_all = read_env("all_proxy").await;
    let env_no = read_env("no_proxy").await;

    // 进程状态
    let clash_running = process_running("clash-verge").await || process_running("clashX").await || process_running("mihomo").await;
    let stash_running = process_running("Stash").await;

    // 探测常见代理端口
    let mut clash_port: Option<u16> = None;
    for port in [7890, 7897, 1087, 8080] {
        if port_open(port).await {
            clash_port = Some(port);
            break;
        }
    }

    let active_proxy_service = if clash_running { "Clash".into() }
        else if stash_running { "Stash".into() }
        else if sys_http.as_ref().map(|p| p.enabled).unwrap_or(false) { "系统原生".into() }
        else { "无".into() };

    let mut warnings = Vec::new();
    // 一致性检查
    let sys_port = sys_http.as_ref().filter(|p| p.enabled).map(|p| p.port);
    let env_port = env_http.as_ref().and_then(|s| {
        s.rsplit(':').next().and_then(|p| p.trim_end_matches('/').parse::<u16>().ok())
    });
    if let (Some(sp), Some(ep)) = (sys_port, env_port) {
        if sp != ep {
            warnings.push(format!("系统代理端口 {} 与 shell env 端口 {} 不一致", sp, ep));
        }
    }
    if clash_running && stash_running {
        warnings.push("Clash 和 Stash 同时在运行，可能冲突".into());
    }

    ProxyInfo {
        system_http: sys_http,
        system_https: sys_https,
        system_socks: sys_socks,
        env_http, env_https, env_all, env_no,
        clash_running, stash_running,
        clash_port,
        active_proxy_service,
        warnings,
    }
}

async fn read_system_proxy(subcmd: &str) -> Option<ProxyEntry> {
    // 先拿 network service 名
    let list_output = Command::new("/usr/sbin/networksetup")
        .args(["-listallnetworkservices"])
        .output().await.ok()?;
    let text = String::from_utf8_lossy(&list_output.stdout);
    let service = text.lines().skip(1).find(|l| !l.starts_with('*')).unwrap_or("Wi-Fi").trim().to_string();

    let output = Command::new("/usr/sbin/networksetup")
        .args([&format!("-{}", subcmd), &service])
        .output().await.ok()?;
    let text = String::from_utf8_lossy(&output.stdout).to_string();

    let mut enabled = false;
    let mut host = String::new();
    let mut port: u16 = 0;
    for line in text.lines() {
        if line.starts_with("Enabled:") {
            enabled = line.contains("Yes");
        } else if line.starts_with("Server:") {
            host = line.trim_start_matches("Server:").trim().to_string();
        } else if line.starts_with("Port:") {
            port = line.trim_start_matches("Port:").trim().parse().unwrap_or(0);
        }
    }
    Some(ProxyEntry { enabled, host, port })
}

async fn read_env(var: &str) -> Option<String> {
    let output = Command::new("/bin/zsh")
        .args(["-ic", &format!("echo ${}", var)])
        .output().await.ok()?;
    let s = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if s.is_empty() { None } else { Some(s) }
}

async fn process_running(name: &str) -> bool {
    let output = Command::new("/bin/ps").arg("-axo").arg("comm").output().await;
    if let Ok(o) = output {
        let text = String::from_utf8_lossy(&o.stdout);
        return text.lines().any(|l| l.contains(name));
    }
    false
}

async fn port_open(port: u16) -> bool {
    tokio::time::timeout(
        std::time::Duration::from_millis(300),
        tokio::net::TcpStream::connect(("127.0.0.1", port)),
    ).await.ok().and_then(|r| r.ok()).is_some()
}
