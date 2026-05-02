// Tray — 菜单栏图标 + 右键菜单 + 主窗口显隐控制

use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    App, AppHandle, Manager,
};

pub fn setup_tray(app: &mut App) -> Result<(), Box<dyn std::error::Error>> {
    let handle = app.handle();

    let scan_now = MenuItem::with_id(handle, "scan_now", "立即扫描", true, None::<&str>)?;
    let show_main = MenuItem::with_id(handle, "show_main", "打开主窗口", true, None::<&str>)?;
    let preferences = MenuItem::with_id(handle, "preferences", "偏好设置", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(handle)?;
    let quit = MenuItem::with_id(handle, "quit", "退出 LemonKit", true, None::<&str>)?;

    let menu = Menu::with_items(handle, &[&scan_now, &show_main, &preferences, &sep, &quit])?;

    let _tray = TrayIconBuilder::with_id("main")
        .icon(app.default_window_icon().unwrap().clone())
        .icon_as_template(true)
        .menu(&menu)
        .show_menu_on_left_click(false) // 左键我们自己处理
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "scan_now" => {
                // TODO: 触发轻扫
                show_main_window(app);
            }
            "show_main" => show_main_window(app),
            "preferences" => show_main_window(app),
            "quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                show_main_window(app);
            }
        })
        .build(handle)?;

    Ok(())
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
        let _ = window.unminimize();
    }
}
