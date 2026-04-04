use serde::Serialize;
use std::process::Command;

#[derive(Debug, Serialize, Clone)]
pub struct NetworkInfo {
    pub is_connected: bool,
    pub interface_type: String, // "WiFi" or "Ethernet" or "None"
    pub wifi_ssid: String,
    pub wifi_rssi: i32, // signal strength dBm
    pub external_ip: String,
    pub local_ip: String,
    pub upload_speed: String,   // formatted
    pub download_speed: String, // formatted
}

pub fn collect() -> NetworkInfo {
    let is_connected = std::net::TcpStream::connect_timeout(
        &"1.1.1.1:80".parse().unwrap(),
        std::time::Duration::from_secs(2),
    )
    .is_ok();

    // WiFi info via airport utility
    let wifi_output = Command::new("/System/Library/PrivateFrameworks/Apple80211.framework/Versions/Current/Resources/airport")
        .args(["-I"])
        .output()
        .ok();

    let mut ssid = String::new();
    let mut rssi: i32 = 0;
    if let Some(output) = wifi_output {
        let text = String::from_utf8_lossy(&output.stdout);
        for line in text.lines() {
            let trimmed = line.trim();
            if trimmed.starts_with("SSID:") {
                ssid = trimmed.replace("SSID:", "").trim().to_string();
            }
            if trimmed.starts_with("agrCtlRSSI:") {
                rssi = trimmed.replace("agrCtlRSSI:", "").trim().parse().unwrap_or(0);
            }
        }
    }

    let interface_type = if !ssid.is_empty() {
        "WiFi"
    } else if is_connected {
        "Ethernet"
    } else {
        "None"
    };

    // Local IP via ipconfig
    let local_ip = Command::new("ipconfig")
        .args(["getifaddr", "en0"])
        .output()
        .ok()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .unwrap_or_default();

    NetworkInfo {
        is_connected,
        interface_type: interface_type.to_string(),
        wifi_ssid: ssid,
        wifi_rssi: rssi,
        external_ip: String::new(), // skip external IP to avoid network call
        local_ip,
        upload_speed: "—".to_string(),
        download_speed: "—".to_string(),
    }
}
