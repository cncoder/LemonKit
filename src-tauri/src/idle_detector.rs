// Idle Detector — 复合空闲判定
// 键鼠空闲 + CPU 低 + 无重载进程 + 插电

use sysinfo::System;
use tokio::process::Command;

pub struct IdleStatus {
    pub is_idle: bool,
    pub idle_seconds: u64,
    pub cpu_percent: f32,
    pub rogue_processes: Vec<String>,
    pub on_ac_power: bool,
    pub reason: String,
}

const IDLE_KEYBOARD_THRESHOLD: u64 = 300;
const CPU_IDLE_THRESHOLD: f32 = 30.0;
const ROGUE_CPU_THRESHOLD: f32 = 50.0;

const PROCESS_WHITELIST: &[&str] = &[
    "kernel_task", "WindowServer", "mdworker", "mds", "mds_stores", "launchd", "configd",
    "ollama", "Ollama", "ffmpeg", "node", "Chrome Helper", "Code Helper", "claude",
    "python3", "python", "mDNSResponder", "corebrightnessd", "bird",
    "distnoted", "UserEventAgent", "logd", "syslogd",
];

pub async fn check_idle() -> IdleStatus {
    // 1. 键鼠空闲（通过 ioreg 读 HIDIdleTime）
    let idle_seconds = read_hid_idle_time().await;

    // 2. 系统 CPU（sysinfo 全局）
    let mut sys = System::new();
    sys.refresh_cpu_all();
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    sys.refresh_cpu_all();
    let cpu_percent = sys.global_cpu_usage();

    // 3. 重载进程
    sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
    let mut rogue_processes = Vec::new();
    for (_pid, proc) in sys.processes() {
        let name = proc.name().to_string_lossy().to_string();
        let cpu = proc.cpu_usage();
        if cpu > ROGUE_CPU_THRESHOLD
            && !PROCESS_WHITELIST.iter().any(|w| name.contains(w))
        {
            rogue_processes.push(format!("{} ({:.0}%)", name, cpu));
            if rogue_processes.len() >= 5 { break; }
        }
    }

    // 4. 电源状态
    let on_ac_power = check_ac_power().await;

    let mut reasons = Vec::new();
    if idle_seconds < IDLE_KEYBOARD_THRESHOLD {
        reasons.push(format!("用户刚操作 ({}s 前)", idle_seconds));
    }
    if cpu_percent > CPU_IDLE_THRESHOLD {
        reasons.push(format!("CPU 繁忙 ({:.0}%)", cpu_percent));
    }
    if !rogue_processes.is_empty() {
        reasons.push(format!("存在重载进程: {}", rogue_processes.join(", ")));
    }
    if !on_ac_power {
        reasons.push("未插电".into());
    }

    IdleStatus {
        is_idle: reasons.is_empty(),
        idle_seconds,
        cpu_percent,
        rogue_processes,
        on_ac_power,
        reason: if reasons.is_empty() { "空闲".into() } else { reasons.join(" · ") },
    }
}

async fn read_hid_idle_time() -> u64 {
    // ioreg -c IOHIDSystem | grep HIDIdleTime
    let output = Command::new("/usr/sbin/ioreg")
        .args(["-c", "IOHIDSystem"])
        .output().await;
    if let Ok(o) = output {
        let text = String::from_utf8_lossy(&o.stdout);
        for line in text.lines() {
            if line.contains("HIDIdleTime") {
                if let Some(eq) = line.find('=') {
                    let rest = line[eq+1..].trim();
                    if let Ok(nanos) = rest.parse::<u64>() {
                        return nanos / 1_000_000_000; // ns -> s
                    }
                }
            }
        }
    }
    0
}

async fn check_ac_power() -> bool {
    // pmset -g ps
    let output = Command::new("/usr/bin/pmset").args(["-g", "ps"]).output().await;
    if let Ok(o) = output {
        let text = String::from_utf8_lossy(&o.stdout);
        return text.contains("AC Power");
    }
    true // 默认当作插电（台式机）
}
