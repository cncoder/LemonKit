// Tray — 菜单栏图标 + 右键菜单 + popover 小面板

use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    App, AppHandle, Manager, PhysicalPosition,
};

pub fn setup_tray(app: &mut App) -> Result<(), Box<dyn std::error::Error>> {
    let handle = app.handle();

    let scan_now = MenuItem::with_id(handle, "scan_now", "立即扫描", true, None::<&str>)?;
    let show_main = MenuItem::with_id(handle, "show_main", "打开主窗口", true, None::<&str>)?;
    let health = MenuItem::with_id(handle, "health", "服务健康", true, None::<&str>)?;
    let services = MenuItem::with_id(handle, "services", "本地服务", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(handle)?;
    let quit = MenuItem::with_id(handle, "quit", "退出 LemonKit", true, None::<&str>)?;

    let menu = Menu::with_items(handle, &[
        &scan_now, &show_main, &health, &services, &sep, &quit
    ])?;

    let _tray = TrayIconBuilder::with_id("main")
        .icon(app.default_window_icon().unwrap().clone())
        .icon_as_template(true)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "scan_now" | "show_main" => show_main_window(app, None),
            "health" => show_main_window(app, Some("healthCheck")),
            "services" => show_main_window(app, Some("localServices")),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                position,
                rect,
                ..
            } = event
            {
                let app = tray.app_handle();
                toggle_popover(app, position, rect);
            }
        })
        .build(handle)?;

    Ok(())
}

fn show_main_window(app: &AppHandle, _hash: Option<&str>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
        let _ = window.unminimize();
    }
}

fn toggle_popover(app: &AppHandle, _click_pos: tauri::PhysicalPosition<f64>, rect: tauri::Rect) {
    let window = match app.get_webview_window("tray-popover") {
        Some(w) => w,
        None => return,
    };

    if window.is_visible().unwrap_or(false) {
        let _ = window.hide();
        return;
    }

    // Position / Size 是 enum，需要 match 出 Physical 变体
    let (tray_x, tray_y) = match rect.position {
        tauri::Position::Physical(p) => (p.x, p.y),
        tauri::Position::Logical(p) => {
            let scale = window.scale_factor().unwrap_or(2.0);
            ((p.x * scale) as i32, (p.y * scale) as i32)
        }
    };
    let tray_w = match rect.size {
        tauri::Size::Physical(s) => s.width as i32,
        tauri::Size::Logical(s) => {
            let scale = window.scale_factor().unwrap_or(2.0);
            (s.width * scale) as i32
        }
    };

    let scale = window.scale_factor().unwrap_or(2.0);
    let popover_w = (340.0 * scale) as i32;
    let menubar_height = (24.0 * scale) as i32;
    let x = tray_x + tray_w / 2 - popover_w / 2;
    let y = tray_y + menubar_height;

    let _ = window.set_position(PhysicalPosition { x, y });
    let _ = window.show();
    let _ = window.set_focus();
}

/// 设置焦点监听，popover 失焦自动 hide
pub fn setup_popover_focus_listener(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("tray-popover") {
        let window_clone = window.clone();
        window.on_window_event(move |event| {
            if let tauri::WindowEvent::Focused(false) = event {
                let _ = window_clone.hide();
            }
        });
    }
}
