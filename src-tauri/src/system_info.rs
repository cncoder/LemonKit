use serde::Serialize;
use sysinfo::System;

#[derive(Debug, Serialize)]
pub struct TopProcess {
    pub pid: u32,
    pub name: String,
    pub cpu_percent: f32,
    pub memory_bytes: u64,
    pub memory_display: String,
}

#[derive(Debug, Serialize)]
pub struct SystemInfo {
    pub cpu_usage: f32,
    pub cpu_count: usize,
    pub per_core_usage: Vec<f32>,
    pub memory_total: u64,
    pub memory_used: u64,
    pub memory_percent: f32,
    pub disk_total: u64,
    pub disk_free: u64,
    pub disk_percent: f32,
    pub hostname: String,
    pub os_version: String,
    pub cpu_brand: String,
    pub top_cpu: Vec<TopProcess>,
    pub top_memory: Vec<TopProcess>,
}

#[cfg(target_os = "macos")]
fn macos_used_memory() -> Option<u64> {
    let out = std::process::Command::new("vm_stat").output().ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let mut page_size: u64 = 16384;
    let mut wired: u64 = 0;
    let mut active: u64 = 0;
    let mut compressor: u64 = 0;
    for line in text.lines() {
        if let Some(idx) = line.find("page size of ") {
            if let Some(n) = line[idx + 13..].split_whitespace().next() {
                if let Ok(v) = n.parse() { page_size = v; }
            }
        }
        let parse = |s: &str| -> u64 {
            s.split(':').nth(1).and_then(|v| v.trim().trim_end_matches('.').parse().ok()).unwrap_or(0)
        };
        if line.starts_with("Pages wired down:") { wired = parse(line); }
        else if line.starts_with("Pages active:") { active = parse(line); }
        else if line.starts_with("Pages occupied by compressor:") { compressor = parse(line); }
    }
    Some((wired + active + compressor) * page_size)
}

#[cfg(not(target_os = "macos"))]
fn macos_used_memory() -> Option<u64> { None }

fn format_mem(bytes: u64) -> String {
    if bytes >= 1_073_741_824 {
        format!("{:.1} GB", bytes as f64 / 1_073_741_824.0)
    } else if bytes >= 1_048_576 {
        format!("{:.0} MB", bytes as f64 / 1_048_576.0)
    } else {
        format!("{:.0} KB", bytes as f64 / 1024.0)
    }
}

pub fn collect() -> SystemInfo {
    // sysinfo 的 CPU 百分比是两次 refresh 之间的差值。
    // 只刷一次的话所有进程 cpu_usage 都是 0（对应截图里"100% CPU 但无高 CPU 进程"的 bug）
    // 解决：两次刷新，中间 sleep 500ms 让采样窗口有数据
    let mut sys = System::new_all();
    sys.refresh_all();
    sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
    std::thread::sleep(std::time::Duration::from_millis(500));
    sys.refresh_cpu_all();
    sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
    sys.refresh_memory();

    let cpu_usage = sys.global_cpu_usage();
    let per_core: Vec<f32> = sys.cpus().iter().map(|c| c.cpu_usage()).collect();

    let memory_total = sys.total_memory();
    // sysinfo 0.35 在 macOS 只算 active pages, 漏掉 wired + compressor,
    // 导致 16GB 机器显示 ~2.9GB / 18% (实际活动监视器 12-14GB).
    // 解析 vm_stat 取 wired + active + compressor (= macOS "App Memory + Wired + Compressed")
    let memory_used = macos_used_memory().unwrap_or_else(|| sys.used_memory());
    let memory_percent = if memory_total > 0 {
        (memory_used as f64 / memory_total as f64 * 100.0) as f32
    } else {
        0.0
    };

    let mut disk_total: u64 = 0;
    let mut disk_free: u64 = 0;
    for disk in sysinfo::Disks::new_with_refreshed_list().list() {
        if disk.mount_point() == std::path::Path::new("/") {
            disk_total = disk.total_space();
            disk_free = disk.available_space();
            break;
        }
    }
    let disk_percent = if disk_total > 0 {
        ((disk_total - disk_free) as f64 / disk_total as f64 * 100.0) as f32
    } else {
        0.0
    };

    let cpu_brand = sys.cpus().first()
        .map(|c| c.brand().to_string())
        .unwrap_or_default();

    // Top processes by CPU — 取排名前 8 就好，不做阈值过滤
    // （之前用 >0.1% 过滤，sysinfo 采样窗口不足时会把所有进程过滤掉，导致"无高 CPU 进程"）
    let mut procs: Vec<(&sysinfo::Pid, &sysinfo::Process)> = sys.processes().iter().collect();
    procs.sort_by(|a, b| b.1.cpu_usage().partial_cmp(&a.1.cpu_usage()).unwrap_or(std::cmp::Ordering::Equal));
    let top_cpu: Vec<TopProcess> = procs.iter().take(8).map(|(pid, proc)| {
        let mem = proc.memory();
        TopProcess {
            pid: pid.as_u32(),
            name: proc.name().to_string_lossy().to_string(),
            cpu_percent: proc.cpu_usage(),
            memory_bytes: mem,
            memory_display: format_mem(mem),
        }
    }).collect();

    // Top processes by Memory
    procs.sort_by(|a, b| b.1.memory().cmp(&a.1.memory()));
    let top_memory: Vec<TopProcess> = procs.iter().take(8).map(|(pid, proc)| {
        let mem = proc.memory();
        TopProcess {
            pid: pid.as_u32(),
            name: proc.name().to_string_lossy().to_string(),
            cpu_percent: proc.cpu_usage(),
            memory_bytes: mem,
            memory_display: format_mem(mem),
        }
    }).filter(|p| p.memory_bytes > 10_000_000).collect();

    SystemInfo {
        cpu_usage,
        cpu_count: sys.cpus().len(),
        per_core_usage: per_core,
        memory_total,
        memory_used,
        memory_percent,
        disk_total,
        disk_free,
        disk_percent,
        hostname: System::host_name().unwrap_or_default(),
        os_version: System::long_os_version().unwrap_or_default(),
        cpu_brand,
        top_cpu,
        top_memory,
    }
}
