// SSH Manager — 扫描 ~/.ssh/ 下的 keys, known_hosts, config

use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SSHKey {
    pub filename: String,
    pub path: String,
    pub is_private: bool,
    pub key_type: String,      // "rsa" / "ed25519" / "ecdsa"
    pub fingerprint: String,
    pub comment: String,
    pub bits: Option<u32>,
    pub permissions: String,   // "0600" 等
    pub permission_issue: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SSHConfigEntry {
    pub host: String,
    pub hostname: Option<String>,
    pub user: Option<String>,
    pub port: Option<String>,
    pub identity_file: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SSHSummary {
    pub keys: Vec<SSHKey>,
    pub known_hosts_count: usize,
    pub config_entries: Vec<SSHConfigEntry>,
}

pub async fn scan_ssh() -> SSHSummary {
    let home = match dirs::home_dir() { Some(h) => h, None => return SSHSummary {
        keys: vec![], known_hosts_count: 0, config_entries: vec![]
    }};
    let ssh_dir = home.join(".ssh");

    let mut keys = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&ssh_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            let name = path.file_name().unwrap_or_default().to_string_lossy().to_string();
            // 跳过 known_hosts / config / authorized_keys / 目录
            if !path.is_file() { continue; }
            if matches!(name.as_str(), "known_hosts" | "config" | "authorized_keys"
                | "known_hosts.old" | "allowed_signers") { continue; }
            // .pub = 公钥，其他推测为私钥
            let is_pub = name.ends_with(".pub");
            let key = parse_key(&path, is_pub).await;
            keys.push(key);
        }
    }

    // known_hosts 条目数
    let known_hosts = ssh_dir.join("known_hosts");
    let known_hosts_count = std::fs::read_to_string(&known_hosts)
        .map(|s| s.lines().filter(|l| !l.trim().is_empty() && !l.starts_with('#')).count())
        .unwrap_or(0);

    // config 条目
    let config_entries = parse_ssh_config(&ssh_dir.join("config"));

    SSHSummary { keys, known_hosts_count, config_entries }
}

async fn parse_key(path: &std::path::Path, is_pub: bool) -> SSHKey {
    let filename = path.file_name().unwrap_or_default().to_string_lossy().to_string();
    let meta = std::fs::metadata(path).ok();
    let permissions = meta.as_ref()
        .map(|m| {
            use std::os::unix::fs::PermissionsExt;
            format!("{:o}", m.permissions().mode() & 0o777)
        })
        .unwrap_or_default();

    // 私钥可接受 400 / 600 (400 更严, OpenSSH 也接受); 公钥 644
    // R+ 之前 != "600" 把 400 误标 issue, 实际 400 比 600 安全 (read-only owner)
    let permission_issue = if is_pub {
        permissions != "644" && permissions != "664"
    } else {
        permissions != "600" && permissions != "400"
    };

    // 跑 ssh-keygen -l -f 获取指纹
    let output = tokio::process::Command::new("/usr/bin/ssh-keygen")
        .args(["-l", "-f", &path.to_string_lossy()])
        .output().await;
    let (bits, fingerprint, comment, key_type) = if let Ok(o) = output {
        if o.status.success() {
            let text = String::from_utf8_lossy(&o.stdout).trim().to_string();
            // 格式: "2048 SHA256:xxx comment (RSA)"
            let parts: Vec<&str> = text.splitn(4, ' ').collect();
            let bits = parts.first().and_then(|s| s.parse::<u32>().ok());
            let fp = parts.get(1).unwrap_or(&"").to_string();
            let comment = parts.get(2).unwrap_or(&"").to_string();
            let ktype = parts.get(3)
                .and_then(|s| s.trim_start_matches('(').trim_end_matches(')').split_whitespace().next().map(String::from))
                .unwrap_or_default()
                .to_lowercase();
            (bits, fp, comment, ktype)
        } else {
            (None, String::new(), String::new(), String::new())
        }
    } else {
        (None, String::new(), String::new(), String::new())
    };

    SSHKey {
        filename, path: path.to_string_lossy().to_string(),
        is_private: !is_pub,
        key_type, fingerprint, comment, bits,
        permissions, permission_issue,
    }
}

fn parse_ssh_config(path: &std::path::Path) -> Vec<SSHConfigEntry> {
    let content = match std::fs::read_to_string(path) { Ok(s) => s, Err(_) => return vec![] };
    let mut entries: Vec<SSHConfigEntry> = Vec::new();
    let mut current: Option<SSHConfigEntry> = None;
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') { continue; }
        let (key, val) = match trimmed.split_once(|c: char| c.is_whitespace()) {
            Some((k, v)) => (k.to_lowercase(), v.trim().to_string()),
            None => continue,
        };
        match key.as_str() {
            "host" => {
                if let Some(e) = current.take() { entries.push(e); }
                current = Some(SSHConfigEntry {
                    host: val, hostname: None, user: None, port: None, identity_file: None,
                });
            }
            "hostname" => if let Some(e) = current.as_mut() { e.hostname = Some(val); }
            "user" => if let Some(e) = current.as_mut() { e.user = Some(val); }
            "port" => if let Some(e) = current.as_mut() { e.port = Some(val); }
            "identityfile" => if let Some(e) = current.as_mut() { e.identity_file = Some(val); }
            _ => {}
        }
    }
    if let Some(e) = current { entries.push(e); }
    entries
}
