// Privacy Audit — macOS TCC 权限审计
// 读 ~/Library/Application Support/com.apple.TCC/TCC.db（只读）

use serde::{Deserialize, Serialize};
use tokio::process::Command;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PermissionGrant {
    pub service: String,       // "kTCCServiceScreenCapture" 等
    pub service_label: String, // 人话名字
    pub client: String,         // bundle ID 或 executable 路径
    pub client_label: String,
    pub allowed: bool,
    pub last_modified: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PrivacyAudit {
    pub available: bool,
    pub error: Option<String>,
    pub grants: Vec<PermissionGrant>,
}

fn service_label(key: &str) -> &'static str {
    match key {
        "kTCCServiceScreenCapture" => "屏幕录制",
        "kTCCServiceMicrophone" => "麦克风",
        "kTCCServiceCamera" => "摄像头",
        "kTCCServiceAccessibility" => "辅助功能",
        "kTCCServiceSystemPolicyAllFiles" => "完全磁盘访问",
        "kTCCServiceSystemPolicyDesktopFolder" => "桌面文件夹",
        "kTCCServiceSystemPolicyDocumentsFolder" => "文稿文件夹",
        "kTCCServiceSystemPolicyDownloadsFolder" => "下载文件夹",
        "kTCCServiceAddressBook" => "通讯录",
        "kTCCServiceCalendar" => "日历",
        "kTCCServiceReminders" => "提醒事项",
        "kTCCServicePhotos" => "照片",
        "kTCCServiceAppleEvents" => "自动化（AppleEvents）",
        "kTCCServicePostEvent" => "控制键鼠（PostEvent）",
        "kTCCServiceListenEvent" => "监听键盘（ListenEvent）",
        "kTCCServiceBluetoothAlways" => "蓝牙",
        "kTCCServiceLocation" => "位置",
        _ => "其他",
    }
}

pub async fn audit_privacy() -> PrivacyAudit {
    let home = match dirs::home_dir() {
        Some(h) => h,
        None => return PrivacyAudit {
            available: false, error: Some("无法获取 home".into()), grants: vec![],
        },
    };
    let db = home.join("Library/Application Support/com.apple.TCC/TCC.db");
    if !db.exists() {
        return PrivacyAudit {
            available: false,
            error: Some("TCC.db 不存在（可能需要完全磁盘访问权限）".into()),
            grants: vec![],
        };
    }

    // sqlite3 TCC.db
    let output = Command::new("/usr/bin/sqlite3")
        .arg(&db)
        .arg("SELECT service, client, auth_value, datetime(last_modified, 'unixepoch', 'localtime') FROM access ORDER BY service, client;")
        .output().await;

    let raw = match output {
        Ok(o) if o.status.success() => String::from_utf8_lossy(&o.stdout).to_string(),
        Ok(o) => return PrivacyAudit {
            available: false,
            error: Some(format!("读取 TCC.db 失败（需要 LemonKit 有完全磁盘访问权限）: {}",
                String::from_utf8_lossy(&o.stderr))),
            grants: vec![],
        },
        Err(e) => return PrivacyAudit {
            available: false, error: Some(e.to_string()), grants: vec![],
        },
    };

    let mut grants = Vec::new();
    for line in raw.lines() {
        let cols: Vec<&str> = line.split('|').collect();
        if cols.len() < 3 { continue; }
        let service = cols[0].to_string();
        let client = cols[1].to_string();
        let auth_value: i32 = cols[2].parse().unwrap_or(0);
        let last_modified = cols.get(3).map(|s| s.to_string());
        grants.push(PermissionGrant {
            service_label: service_label(&service).to_string(),
            service,
            client_label: shorten_bundle_id(&client),
            client,
            allowed: auth_value >= 2, // 0=ask/denied, 1=unknown, 2=allowed
            last_modified,
        });
    }

    PrivacyAudit { available: true, error: None, grants }
}

fn shorten_bundle_id(s: &str) -> String {
    // com.apple.Xcode → Xcode
    if let Some(last) = s.rsplit('.').next() {
        return last.to_string();
    }
    s.to_string()
}
