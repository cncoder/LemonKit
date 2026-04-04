use serde::Serialize;
use sysinfo::System;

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
}

pub fn collect() -> SystemInfo {
    let mut sys = System::new_all();
    sys.refresh_all();
    std::thread::sleep(std::time::Duration::from_millis(200));
    sys.refresh_cpu_all();

    let cpu_usage = sys.global_cpu_usage();
    let per_core: Vec<f32> = sys.cpus().iter().map(|c| c.cpu_usage()).collect();

    let memory_total = sys.total_memory();
    let memory_used = sys.used_memory();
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
    }
}
