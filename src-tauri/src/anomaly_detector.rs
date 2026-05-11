// Anomaly Detector — 进程异常侦察
//
// 检测 5 种病态模式：
//   1. process_explosion  — 相同 cmdline（前 80 字符）的用户进程 > 10 个（cron watchdog 风暴）
//   2. port_drift         — 同一 binary 监听 > 3 个不同端口
//   3. zombie             — RSS < 50 MB && 运行 > 24h && CPU < 0.1%（僵尸常驻，跳过系统进程）
//   4. fork_flood         — 某非系统父进程后代 > 10（worker 失控），跳过 PID 0/1
//   5. cron_storm         — crontab 里 */N（N < 5）且命令含 watchdog/daemon/guardian

use serde::Serialize;
use std::collections::HashMap;
use sysinfo::{ProcessesToUpdate, System};
use tokio::process::Command;

// ──────────────────────────── 数据结构 ────────────────────────────

#[derive(Debug, Serialize, Clone)]
pub enum Severity {
    Critical,
    High,
    Warn,
    Info,
}

#[derive(Debug, Serialize, Clone)]
pub struct Anomaly {
    pub id: String,
    pub kind: String,
    pub severity: Severity,
    pub title: String,
    pub detail: String,
    pub evidence: Vec<String>,
    pub affected_pids: Vec<u32>,
    pub memory_impact_mb: u64,
    pub suggested_action: String,
    pub action_command: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct AnomalyReport {
    pub anomalies: Vec<Anomaly>,
    pub scanned_at: String,
    pub total_processes: usize,
}

// ──────────────────────────── 内部辅助 ────────────────────────────

/// 把进程 cmdline 归一化：切分 tokens，去掉纯数字 token，避免随机端口/PID 破坏聚合
/// 例：`python -m litellm --port 4000` → `python -m litellm --port`
/// 注：保留非纯数字 token（如 v1.2.3、4000ms 等保持原样只过滤纯数字）
fn normalize_cmdline(cmd: &str) -> String {
    let tokens: Vec<&str> = cmd.trim().split_whitespace().collect();
    let filtered: Vec<&str> = tokens.into_iter()
        .filter(|t| t.parse::<u64>().is_err()) // skip purely numeric tokens
        .collect();
    let joined = filtered.join(" ");
    // 截取前 80 字符防止超长 key
    if joined.len() > 80 {
        joined[..80].to_string()
    } else {
        joined
    }
}

/// 判断进程是否为系统进程，应跳过异常检测
/// why: macOS 上 /System/ /usr/ /Library/ 下的进程全是系统组件，不是用户 bug
fn is_system_process(cmd: &str, exe_path: &str) -> bool {
    // exe_path 前缀检查
    let system_exe_prefixes = [
        "/System/",
        "/usr/libexec/",
        "/usr/sbin/",
        "/usr/bin/",
        "/Library/Apple/",
        "/Library/Application Support/",
    ];
    for prefix in &system_exe_prefixes {
        if exe_path.starts_with(prefix) {
            return true;
        }
    }

    // cmd 路径前缀检查（cmdline 第一个 token 可能是完整路径）
    let first_token = cmd.split_whitespace().next().unwrap_or("");
    for prefix in &system_exe_prefixes {
        if first_token.starts_with(prefix) {
            return true;
        }
    }

    // 已知系统 helper 关键字（Electron / WebKit / Chromium 沙箱架构）
    let system_keywords = [
        "Google Chrome Framework",
        "Google Chrome Helper",
        "SafariPlatformSupport",
        "WebKit.framework",
        "Lark Framework",
        "Lark Helper",
        "Electron Framework",
        "Electron Helper",
        "Slack Helper",
        "Discord Helper",
        "CoreServices.framework",
        "Safari.app",
        "com.apple.",
        "mDNSResponder",
        "tccd",
        "logd",
        "bluetoothd",
        "configd",
        "launchd",
        "xpcproxy",
    ];
    for kw in &system_keywords {
        if cmd.contains(kw) {
            return true;
        }
    }

    false
}

/// 从 chrono-free 的系统时间获取当前 ISO 8601 字符串
fn now_iso() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    // 简单格式化，不引入 chrono
    let (y, mo, d, h, mi, s) = epoch_to_ymdhms(secs);
    format!("{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z", y, mo, d, h, mi, s)
}

fn epoch_to_ymdhms(secs: u64) -> (u64, u64, u64, u64, u64, u64) {
    let s = secs % 60;
    let total_min = secs / 60;
    let mi = total_min % 60;
    let total_hr = total_min / 60;
    let h = total_hr % 24;
    let total_days = total_hr / 24;
    // 粗略日期（够用于 ISO 字符串显示，不需精确到闰年）
    let y = 1970 + total_days / 365;
    let day_of_year = total_days % 365;
    let mo = day_of_year / 30 + 1;
    let d = day_of_year % 30 + 1;
    (y, mo.min(12), d.min(31), h, mi, s)
}

/// 把进程启动时间（Unix epoch secs）格式化为简短字符串
fn format_start_time(start_secs: u64) -> String {
    let (_, mo, d, h, mi, _) = epoch_to_ymdhms(start_secs);
    format!("{:02}-{:02} {:02}:{:02}", mo, d, h, mi)
}

// ──────────────────────────── 检测逻辑 ────────────────────────────

/// 1. 进程爆炸：相同 cmdline 的用户进程 > 10 个（系统进程跳过）
fn detect_process_explosion(
    sys: &System,
    anomalies: &mut Vec<Anomaly>,
) {
    // key: normalized cmdline → Vec<(pid, memory_bytes, start_time_secs)>
    let mut groups: HashMap<String, Vec<(u32, u64, u64)>> = HashMap::new();

    for (pid, proc) in sys.processes() {
        let cmd = proc.cmd().iter()
            .map(|a| a.to_string_lossy().to_string())
            .collect::<Vec<_>>()
            .join(" ");

        let exe_path = proc.exe()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default();

        // 跳过系统进程
        if is_system_process(&cmd, &exe_path) {
            continue;
        }

        let key = normalize_cmdline(&cmd);
        if key.is_empty() { continue; }
        groups.entry(key).or_default().push((
            pid.as_u32(),
            proc.memory(),
            proc.start_time(),
        ));
    }

    for (cmdline, mut procs) in groups {
        // 阈值改为 10（用户进程才会触发）
        if procs.len() <= 10 { continue; }

        // 按 start_time 升序（最老的排最前）
        procs.sort_by_key(|p| p.2);

        let count = procs.len();
        let total_mem: u64 = procs.iter().map(|p| p.1).sum();
        let pids: Vec<u32> = procs.iter().map(|p| p.0).collect();

        let evidence: Vec<String> = procs.iter().take(8).map(|p| {
            format!("PID {} (start {})", p.0, format_start_time(p.2))
        }).collect();

        // 保留最老的（start_time 最小），kill 其余
        let oldest_pid = procs[0].0;
        let kill_pids: Vec<u32> = procs[1..].iter().map(|p| p.0).collect();
        let kill_cmd = if kill_pids.is_empty() {
            None
        } else {
            Some(format!("kill {}", kill_pids.iter().map(|p| p.to_string()).collect::<Vec<_>>().join(" ")))
        };

        // 用 cmdline 前 20 字符做稳定 ID
        let id_slug: String = cmdline.chars()
            .filter(|c| c.is_alphanumeric() || *c == '_')
            .take(20)
            .collect();
        let name_short = cmdline.split_whitespace().next().unwrap_or("unknown");

        anomalies.push(Anomaly {
            id: format!("proc_explosion:{}", id_slug),
            kind: "process_explosion".into(),
            severity: Severity::Critical,
            title: format!("{} 进程爆炸 ({} 个)", name_short, count),
            detail: format!(
                "检测到相同命令行的进程 {} 个（阈值 10）。\n命令：{}\n合计内存：{} MB。\n最老实例 PID {} 将被保留，其余 {} 个建议 kill。",
                count,
                &cmdline[..cmdline.len().min(120)],
                total_mem / 1_048_576,
                oldest_pid,
                kill_pids.len(),
            ),
            evidence,
            affected_pids: pids,
            memory_impact_mb: total_mem / 1_048_576,
            suggested_action: format!("kill 冗余进程，只保留最老的 PID {}", oldest_pid),
            action_command: kill_cmd,
        });
    }
}

/// 2. 端口漂移：同一 binary 监听 > 3 个不同端口（通过 lsof 获取）
async fn detect_port_drift(anomalies: &mut Vec<Anomaly>) {
    // lsof -iTCP -sTCP:LISTEN -n -P 输出示例：
    //   python3.12  1234  abel  3u  IPv4  ...  TCP *:4001 (LISTEN)
    let output = Command::new("/usr/bin/lsof")
        .args(["-iTCP", "-sTCP:LISTEN", "-n", "-P"])
        .output()
        .await;

    let Ok(o) = output else { return };
    let text = String::from_utf8_lossy(&o.stdout);

    // key: binary name → HashMap<port, Vec<pid>>
    let mut binary_ports: HashMap<String, HashMap<u16, Vec<u32>>> = HashMap::new();

    for line in text.lines().skip(1) {
        let cols: Vec<&str> = line.split_whitespace().collect();
        if cols.len() < 9 { continue; }
        let binary = cols[0].to_string();
        let pid: u32 = cols[1].parse().unwrap_or(0);
        if pid == 0 { continue; }

        // cols[8] 类似 "*:4000" 或 "127.0.0.1:4000"
        let addr = cols[8];
        let port: u16 = addr.rsplit(':').next()
            .and_then(|p| p.parse().ok())
            .unwrap_or(0);
        if port == 0 { continue; }

        binary_ports
            .entry(binary)
            .or_default()
            .entry(port)
            .or_default()
            .push(pid);
    }

    for (binary, port_map) in binary_ports {
        if port_map.len() <= 3 { continue; }

        let ports: Vec<u16> = port_map.keys().cloned().collect();
        let all_pids: Vec<u32> = port_map.values().flatten().cloned().collect();
        let total_ports = ports.len();

        let evidence: Vec<String> = ports.iter().take(8).map(|p| {
            let pids_on_port: Vec<String> = port_map[p].iter().map(|id| id.to_string()).collect();
            format!(":{} (PID {})", p, pids_on_port.join(","))
        }).collect();

        let id_slug: String = binary.chars()
            .filter(|c| c.is_alphanumeric())
            .take(20)
            .collect();

        anomalies.push(Anomaly {
            id: format!("port_drift:{}", id_slug),
            kind: "port_drift".into(),
            severity: Severity::High,
            title: format!("{} 端口漂移 ({} 个端口)", binary, total_ports),
            detail: format!(
                "进程 {} 正在监听 {} 个不同端口（阈值 3）。\n端口列表：{}\n可能原因：bind 失败后反复 fallback 到随机端口。",
                binary,
                total_ports,
                ports.iter().map(|p| p.to_string()).collect::<Vec<_>>().join(", "),
            ),
            evidence,
            affected_pids: {
                let mut v = all_pids;
                v.dedup();
                v
            },
            memory_impact_mb: 0,
            suggested_action: format!("检查 {} 配置，确认 bind 端口唯一，kill 冗余实例", binary),
            action_command: None,
        });
    }
}

/// 3. 僵尸常驻：RSS < 50 MB && 运行 > 24h && CPU < 0.1%
/// 跳过：PID < 1000、系统路径进程、已知系统关键字进程
fn detect_zombie_resident(sys: &System, anomalies: &mut Vec<Anomaly>) {
    use std::time::{SystemTime, UNIX_EPOCH};

    let now_secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    const TWENTY_FOUR_H: u64 = 86_400;
    const MAX_RSS_BYTES: u64 = 50 * 1_048_576;   // 50 MB
    const MAX_CPU: f32 = 0.1;

    let mut zombies: Vec<(u32, String, u64, u64)> = Vec::new(); // (pid, name, rss, start)

    for (pid, proc) in sys.processes() {
        let pid_u32 = pid.as_u32();

        // 跳过低 PID 系统 daemon（macOS 核心进程都是低 PID）
        if pid_u32 < 1000 {
            continue;
        }

        let cmd = proc.cmd().iter()
            .map(|a| a.to_string_lossy().to_string())
            .collect::<Vec<_>>()
            .join(" ");

        let exe_path = proc.exe()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default();

        // 跳过系统进程
        if is_system_process(&cmd, &exe_path) {
            continue;
        }

        let rss = proc.memory();
        let cpu = proc.cpu_usage();
        let start = proc.start_time();
        let age_secs = now_secs.saturating_sub(start);

        if rss < MAX_RSS_BYTES && age_secs > TWENTY_FOUR_H && cpu < MAX_CPU {
            zombies.push((
                pid_u32,
                proc.name().to_string_lossy().to_string(),
                rss,
                start,
            ));
        }
    }

    if zombies.is_empty() { return; }

    // 按 RSS 降序，取最有嫌疑的
    zombies.sort_by(|a, b| b.2.cmp(&a.2));

    let count = zombies.len();
    let total_mem: u64 = zombies.iter().map(|z| z.2).sum();
    let pids: Vec<u32> = zombies.iter().map(|z| z.0).collect();

    let evidence: Vec<String> = zombies.iter().take(8).map(|z| {
        format!("PID {} {} (RSS {}KB, start {})",
            z.0, z.1, z.2 / 1024, format_start_time(z.3))
    }).collect();

    anomalies.push(Anomaly {
        id: "zombie_resident:all".into(),
        kind: "zombie".into(),
        severity: Severity::Warn,
        title: format!("{} 个僵尸常驻进程", count),
        detail: format!(
            "发现 {} 个用户进程：运行超 24h、CPU < 0.1%、RSS < 50 MB。\n可能是崩溃但未退出的 Python / Node 守护进程。\n合计占用内存：{} MB。",
            count,
            total_mem / 1_048_576,
        ),
        evidence,
        affected_pids: pids.clone(),
        memory_impact_mb: total_mem / 1_048_576,
        suggested_action: "确认这些进程是否仍有必要，无用则 kill".into(),
        action_command: Some(format!(
            "kill {}",
            pids.iter().map(|p| p.to_string()).collect::<Vec<_>>().join(" ")
        )),
    });
}

/// 4. Fork 泛滥：某非系统父进程的后代 > 10
/// 跳过：PID 0 / PID 1 (launchd)、系统路径父进程、父进程名含 launchd/xpcproxy
fn detect_fork_flood(sys: &System, anomalies: &mut Vec<Anomaly>) {
    // parent_pid → Vec<(child_pid, name, rss)>
    let mut children: HashMap<u32, Vec<(u32, String, u64)>> = HashMap::new();

    for (pid, proc) in sys.processes() {
        if let Some(ppid) = proc.parent() {
            children
                .entry(ppid.as_u32())
                .or_default()
                .push((
                    pid.as_u32(),
                    proc.name().to_string_lossy().to_string(),
                    proc.memory(),
                ));
        }
    }

    for (ppid, kids) in children {
        // 跳过 PID 0 (kernel_task) 和 PID 1 (launchd)
        if ppid == 0 || ppid == 1 {
            continue;
        }

        if kids.len() <= 10 { continue; }

        let parent_proc = sys.process(sysinfo::Pid::from_u32(ppid));

        let parent_name = parent_proc
            .map(|p| p.name().to_string_lossy().to_string())
            .unwrap_or_else(|| "unknown".into());

        let parent_exe = parent_proc
            .and_then(|p| p.exe())
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default();

        let parent_cmd = parent_proc
            .map(|p| p.cmd().iter()
                .map(|a| a.to_string_lossy().to_string())
                .collect::<Vec<_>>()
                .join(" "))
            .unwrap_or_default();

        // 跳过系统父进程（/System/ /usr/ /Library/ 及已知系统关键字）
        if is_system_process(&parent_cmd, &parent_exe) {
            continue;
        }

        let count = kids.len();
        let total_mem: u64 = kids.iter().map(|k| k.2).sum();
        let pids: Vec<u32> = kids.iter().map(|k| k.0).collect();

        let evidence: Vec<String> = kids.iter().take(8).map(|k| {
            format!("PID {} {} (RSS {}MB)", k.0, k.1, k.2 / 1_048_576)
        }).collect();

        let id_slug: String = parent_name.chars()
            .filter(|c| c.is_alphanumeric())
            .take(20)
            .collect();

        anomalies.push(Anomaly {
            id: format!("fork_flood:{}:{}", id_slug, ppid),
            kind: "fork_flood".into(),
            severity: Severity::High,
            title: format!("{} fork 泛滥 ({} 个子进程)", parent_name, count),
            detail: format!(
                "父进程 PID {} ({}) 产生了 {} 个子进程（阈值 10）。\n合计子进程内存：{} MB。\n可能是 worker pool 失控或无限 fork 循环。",
                ppid, parent_name, count, total_mem / 1_048_576,
            ),
            evidence,
            affected_pids: {
                let mut v = vec![ppid];
                v.extend(pids);
                v
            },
            memory_impact_mb: total_mem / 1_048_576,
            suggested_action: format!("检查 {} 的 worker 配置，或 kill 父进程重启", parent_name),
            // 不自动 kill 父进程，风险太大
            action_command: None,
        });
    }
}

/// 5. Cron 高频 watchdog：*/N（N < 5）且命令含 watchdog/daemon/guardian
async fn detect_cron_storm(anomalies: &mut Vec<Anomaly>) {
    let output = Command::new("/usr/bin/crontab")
        .arg("-l")
        .output()
        .await;

    let Ok(o) = output else { return };
    if !o.status.success() { return; }

    let text = String::from_utf8_lossy(&o.stdout);
    let watchdog_keywords = ["watchdog", "daemon", "guardian", "monitor", "keepalive"];

    let mut storm_entries: Vec<(String, String, u64)> = Vec::new(); // (schedule, command, interval_min)

    for line in text.lines() {
        let t = line.trim();
        if t.is_empty() || t.starts_with('#') { continue; }

        let parts: Vec<&str> = t.splitn(6, char::is_whitespace).collect();
        if parts.len() < 6 { continue; }

        let schedule = parts[..5].join(" ");
        let command = parts[5];

        // 检查命令是否含 watchdog 关键词（大小写不敏感）
        let cmd_lower = command.to_lowercase();
        let is_watchdog = watchdog_keywords.iter().any(|kw| cmd_lower.contains(kw));
        if !is_watchdog { continue; }

        // 解析 minute 字段（parts[0]）是否为 */N 且 N < 5
        let minute_field = parts[0];
        if let Some(n) = parse_every_n(minute_field) {
            if n < 5 {
                storm_entries.push((schedule.clone(), command.to_string(), n));
            }
        }
    }

    if storm_entries.is_empty() { return; }

    let count = storm_entries.len();
    let evidence: Vec<String> = storm_entries.iter().take(8).map(|(_sched, cmd, n)| {
        format!("*/{}min: {}", n, &cmd[..cmd.len().min(80)])
    }).collect();

    let kill_cmds: Vec<String> = storm_entries.iter().map(|(_, cmd, _)| {
        // 提取脚本路径（命令的第一个 token）
        let path = cmd.split_whitespace().next().unwrap_or(cmd);
        format!("crontab -l | grep -v '{}' | crontab -", path)
    }).collect();

    let action = if count == 1 {
        Some(kill_cmds[0].clone())
    } else {
        None // 多条时不自动生成复合命令，避免误删
    };

    anomalies.push(Anomaly {
        id: "cron_storm:watchdog".into(),
        kind: "cron_storm".into(),
        severity: Severity::Warn,
        title: format!("{} 个高频 cron watchdog（< 5 分钟间隔）", count),
        detail: format!(
            "发现 {} 条 crontab 条目：执行间隔 < 5 分钟且命令含 watchdog/daemon/guardian 关键词。\n高频 watchdog 可能引发进程风暴。\n建议改为 launchd + KeepAlive 代替。",
            count
        ),
        evidence,
        affected_pids: vec![],
        memory_impact_mb: 0,
        suggested_action: "停止高频 cron watchdog，改用 launchd KeepAlive 机制".into(),
        action_command: action,
    });
}

/// 解析 cron 的 */N 格式，返回 N；不匹配则返回 None
fn parse_every_n(field: &str) -> Option<u64> {
    if let Some(rest) = field.strip_prefix("*/") {
        rest.parse::<u64>().ok()
    } else {
        None
    }
}

// ──────────────────────────── 公开 API ────────────────────────────

/// 主扫描入口，返回 AnomalyReport
pub async fn scan() -> AnomalyReport {
    let mut sys = System::new_all();
    sys.refresh_all();
    // 双刷确保 CPU 采样有效
    sys.refresh_processes(ProcessesToUpdate::All, true);
    std::thread::sleep(std::time::Duration::from_millis(300));
    sys.refresh_processes(ProcessesToUpdate::All, true);

    let total_processes = sys.processes().len();
    let mut anomalies: Vec<Anomaly> = Vec::new();

    detect_process_explosion(&sys, &mut anomalies);
    detect_zombie_resident(&sys, &mut anomalies);
    detect_fork_flood(&sys, &mut anomalies);

    // async 检测并行跑
    let (port_result, cron_result) = tokio::join!(
        async {
            let mut buf = Vec::new();
            detect_port_drift(&mut buf).await;
            buf
        },
        async {
            let mut buf = Vec::new();
            detect_cron_storm(&mut buf).await;
            buf
        },
    );

    anomalies.extend(port_result);
    anomalies.extend(cron_result);

    // Critical 优先排序
    anomalies.sort_by_key(|a| match a.severity {
        Severity::Critical => 0,
        Severity::High => 1,
        Severity::Warn => 2,
        Severity::Info => 3,
    });

    AnomalyReport {
        anomalies,
        scanned_at: now_iso(),
        total_processes,
    }
}

/// 一键修复：执行 anomaly 里的 action_command
/// 只支持 kill 类命令（process_explosion / zombie），拒绝执行其他 shell 命令
pub async fn apply_fix(id: &str) -> Result<String, Box<dyn std::error::Error + Send + Sync>> {
    // 重新扫描获取最新数据，找到对应 anomaly
    let report = scan().await;
    let anomaly = report.anomalies.iter()
        .find(|a| a.id == id)
        .ok_or_else(|| format!("找不到 anomaly id: {}", id))?;

    let cmd_str = anomaly.action_command.as_deref()
        .ok_or("该 anomaly 没有可执行的修复命令")?;

    // 安全检查：只允许 kill 命令
    // why: 防止前端传入任意 id 执行恶意 shell
    if !cmd_str.starts_with("kill ") {
        return Err(format!("apply_fix 只支持 kill 命令，拒绝执行：{}", cmd_str).into());
    }

    // 解析 PID 列表
    let pids: Vec<u32> = cmd_str
        .strip_prefix("kill ")
        .unwrap_or("")
        .split_whitespace()
        .filter_map(|s| s.parse::<u32>().ok())
        .collect();

    if pids.is_empty() {
        return Err("kill 命令中没有有效 PID".into());
    }

    let mut killed = Vec::new();
    let mut failed = Vec::new();

    for pid in &pids {
        // 用 /bin/kill 避免 shell injection；不用 sudo
        let result = Command::new("/bin/kill")
            .arg(pid.to_string())
            .output()
            .await;

        match result {
            Ok(o) if o.status.success() => killed.push(*pid),
            Ok(o) => {
                let msg = String::from_utf8_lossy(&o.stderr).to_string();
                failed.push(format!("PID {} 失败: {}", pid, msg.trim()));
            }
            Err(e) => failed.push(format!("PID {} 错误: {}", pid, e)),
        }
    }

    if failed.is_empty() {
        Ok(format!("已 kill {} 个进程: {}", killed.len(),
            killed.iter().map(|p| p.to_string()).collect::<Vec<_>>().join(", ")))
    } else {
        Err(format!(
            "部分成功 — kill {} 个，失败 {} 个:\n{}",
            killed.len(),
            failed.len(),
            failed.join("\n"),
        ).into())
    }
}
