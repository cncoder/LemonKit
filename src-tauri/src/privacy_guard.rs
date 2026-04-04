use serde::Serialize;
use std::process::Command;

#[derive(Debug, Serialize, Clone)]
pub struct PrivacyStatus {
    pub camera_in_use: bool,
    pub camera_app: String,
    pub microphone_in_use: bool,
    pub microphone_app: String,
    pub screen_recording_apps: Vec<String>,
    pub location_apps: Vec<String>,
}

pub fn check() -> PrivacyStatus {
    // Camera: check lsof for VDC (Video Device Camera)
    let cam_output = Command::new("lsof").args(["-n", "-w"]).output().ok();

    let mut camera_in_use = false;
    let mut camera_app = String::new();
    let mut mic_in_use = false;
    let mut mic_app = String::new();

    if let Some(output) = cam_output {
        let text = String::from_utf8_lossy(&output.stdout);
        for line in text.lines() {
            if line.contains("AppleCamera") || line.contains("VDC") || line.contains("iSight") {
                camera_in_use = true;
                camera_app = line.split_whitespace().next().unwrap_or("").to_string();
            }
            // coreaudiod is always running, check for other audio consumers
            if line.contains("coreaudiod") || line.contains("AudioDevice") {
                let proc = line.split_whitespace().next().unwrap_or("");
                if proc != "coreaudiod" {
                    mic_in_use = true;
                    mic_app = proc.to_string();
                }
            }
        }
    }

    PrivacyStatus {
        camera_in_use,
        camera_app,
        microphone_in_use: mic_in_use,
        microphone_app: mic_app,
        screen_recording_apps: vec![],
        location_apps: vec![],
    }
}
