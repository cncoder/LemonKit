// Docker Manager — 列出本机 Docker 容器 / 镜像 / 磁盘占用

use serde::{Deserialize, Serialize};
use tokio::process::Command;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DockerContainer {
    pub id: String,
    pub image: String,
    pub name: String,
    pub state: String,      // running / exited / paused
    pub status: String,     // "Up 2 days"
    pub ports: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DockerImage {
    pub id: String,
    pub repository: String,
    pub tag: String,
    pub size: String,
    pub created: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DockerSummary {
    pub available: bool,
    pub error: Option<String>,
    pub containers: Vec<DockerContainer>,
    pub images: Vec<DockerImage>,
    pub disk_used_gb: f64,
    pub reclaimable_gb: f64,
}

fn find_docker() -> Option<String> {
    for p in ["/opt/homebrew/bin/docker", "/usr/local/bin/docker", "/usr/bin/docker"] {
        if std::path::Path::new(p).exists() { return Some(p.into()); }
    }
    None
}

pub async fn scan_docker() -> DockerSummary {
    let docker = match find_docker() {
        Some(p) => p,
        None => return DockerSummary {
            available: false,
            error: Some("未安装 Docker".into()),
            containers: vec![], images: vec![],
            disk_used_gb: 0.0, reclaimable_gb: 0.0,
        },
    };

    // ping daemon
    let ping = Command::new(&docker).arg("info").output().await;
    if ping.as_ref().map(|o| !o.status.success()).unwrap_or(true) {
        return DockerSummary {
            available: false,
            error: Some("Docker daemon 未运行".into()),
            containers: vec![], images: vec![],
            disk_used_gb: 0.0, reclaimable_gb: 0.0,
        };
    }

    let containers = list_containers(&docker).await;
    let images = list_images(&docker).await;
    let (disk_used_gb, reclaimable_gb) = disk_usage(&docker).await;

    DockerSummary {
        available: true,
        error: None,
        containers,
        images,
        disk_used_gb,
        reclaimable_gb,
    }
}

async fn list_containers(docker: &str) -> Vec<DockerContainer> {
    let output = Command::new(docker)
        .args(["ps", "-a", "--format",
               "{{.ID}}\t{{.Image}}\t{{.Names}}\t{{.State}}\t{{.Status}}\t{{.Ports}}"])
        .output().await;
    let raw = match output {
        Ok(o) if o.status.success() => String::from_utf8_lossy(&o.stdout).to_string(),
        _ => return vec![],
    };
    raw.lines().filter_map(|line| {
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() < 6 { return None; }
        Some(DockerContainer {
            id: cols[0].to_string(),
            image: cols[1].to_string(),
            name: cols[2].to_string(),
            state: cols[3].to_string(),
            status: cols[4].to_string(),
            ports: cols[5].to_string(),
        })
    }).collect()
}

async fn list_images(docker: &str) -> Vec<DockerImage> {
    let output = Command::new(docker)
        .args(["images", "--format",
               "{{.ID}}\t{{.Repository}}\t{{.Tag}}\t{{.Size}}\t{{.CreatedSince}}"])
        .output().await;
    let raw = match output {
        Ok(o) if o.status.success() => String::from_utf8_lossy(&o.stdout).to_string(),
        _ => return vec![],
    };
    raw.lines().filter_map(|line| {
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() < 5 { return None; }
        Some(DockerImage {
            id: cols[0].to_string(),
            repository: cols[1].to_string(),
            tag: cols[2].to_string(),
            size: cols[3].to_string(),
            created: cols[4].to_string(),
        })
    }).collect()
}

async fn disk_usage(docker: &str) -> (f64, f64) {
    let output = Command::new(docker).args(["system", "df", "--format", "json"]).output().await;
    let raw = match output {
        Ok(o) if o.status.success() => String::from_utf8_lossy(&o.stdout).to_string(),
        _ => return (0.0, 0.0),
    };
    // docker system df --format json 每行一个 JSON 对象
    let mut used: u64 = 0;
    let mut reclaim: u64 = 0;
    for line in raw.lines() {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(line) {
            // 字段为人类可读字符串，转简单解析
            if let Some(s) = v.get("Size").and_then(|v| v.as_str()) {
                used += parse_size_to_bytes(s);
            }
            if let Some(s) = v.get("Reclaimable").and_then(|v| v.as_str()) {
                reclaim += parse_size_to_bytes(s.split(" (").next().unwrap_or(s));
            }
        }
    }
    (used as f64 / 1e9, reclaim as f64 / 1e9)
}

fn parse_size_to_bytes(s: &str) -> u64 {
    let s = s.trim();
    let (num_part, unit): (String, &str) = {
        let end = s.find(|c: char| c.is_alphabetic()).unwrap_or(s.len());
        (s[..end].trim().to_string(), s[end..].trim())
    };
    let n: f64 = num_part.parse().unwrap_or(0.0);
    let mult = match unit.to_lowercase().as_str() {
        "b" => 1.0,
        "kb" | "k" => 1e3,
        "mb" | "m" => 1e6,
        "gb" | "g" => 1e9,
        "tb" | "t" => 1e12,
        _ => 1.0,
    };
    (n * mult) as u64
}

pub async fn docker_prune() -> Result<String, String> {
    let docker = find_docker().ok_or("未安装 Docker")?;
    let output = Command::new(&docker)
        .args(["system", "prune", "-f"])
        .output().await
        .map_err(|e| e.to_string())?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).to_string())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).to_string())
    }
}

pub async fn stop_container(id: &str) -> Result<String, String> {
    let docker = find_docker().ok_or("未安装 Docker")?;
    let output = Command::new(&docker).args(["stop", id]).output().await
        .map_err(|e| e.to_string())?;
    if output.status.success() { Ok(format!("已停止 {}", id)) }
    else { Err(String::from_utf8_lossy(&output.stderr).to_string()) }
}

pub async fn remove_container(id: &str) -> Result<String, String> {
    let docker = find_docker().ok_or("未安装 Docker")?;
    let output = Command::new(&docker).args(["rm", "-f", id]).output().await
        .map_err(|e| e.to_string())?;
    if output.status.success() { Ok(format!("已删除 {}", id)) }
    else { Err(String::from_utf8_lossy(&output.stderr).to_string()) }
}

pub async fn remove_image(id: &str) -> Result<String, String> {
    let docker = find_docker().ok_or("未安装 Docker")?;
    let output = Command::new(&docker).args(["rmi", "-f", id]).output().await
        .map_err(|e| e.to_string())?;
    if output.status.success() { Ok(format!("已删除镜像 {}", id)) }
    else { Err(String::from_utf8_lossy(&output.stderr).to_string()) }
}
