use std::sync::Mutex;

use serde::Serialize;
use sysinfo::System;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, State, WindowEvent,
};

/// Giữ một đối tượng System dùng lại giữa các lần đo (đo CPU cần so với lần trước).
struct SysState(Mutex<System>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SystemStats {
    cpu: f32,
    mem_used: u64,
    mem_total: u64,
}

/// Lệnh gọi từ giao diện: `invoke("system_stats")`
#[tauri::command]
fn system_stats(state: State<'_, SysState>) -> SystemStats {
    let mut sys = state.0.lock().unwrap();
    sys.refresh_cpu_usage();
    sys.refresh_memory();
    SystemStats {
        cpu: sys.global_cpu_usage(),
        mem_used: sys.used_memory(),
        mem_total: sys.total_memory(),
    }
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
        builder = builder
            // Mở app lần 2 → chỉ hiện lại cửa sổ đang chạy, không mở thêm bản mới
            .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
                show_main(app)
            }))
            // Tự chạy khi bật máy, kèm cờ --minimized để nằm im dưới khay
            .plugin(tauri_plugin_autostart::init(
                tauri_plugin_autostart::MacosLauncher::LaunchAgent,
                Some(vec!["--minimized"]),
            ))
            .plugin(tauri_plugin_updater::Builder::new().build());
    }

    builder
        .plugin(tauri_plugin_process::init())
        .manage(SysState(Mutex::new(System::new().expect("Không đọc được thông tin hệ thống"))))
        .invoke_handler(tauri::generate_handler![system_stats])
        .setup(|app| {
            // --- Biểu tượng dưới khay hệ thống ---
            let show = MenuItem::with_id(app, "show", "Mở Cockpit", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Thoát hẳn", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;

            TrayIconBuilder::with_id("main-tray")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Cockpit")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;

            // Cửa sổ khởi tạo ở trạng thái ẩn; chỉ hiện nếu không phải autostart.
            let started_minimized = std::env::args().any(|a| a == "--minimized");
            if !started_minimized {
                show_main(app.handle());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Bấm nút đóng → ẩn xuống khay thay vì thoát (nhạc, stream vẫn chạy tiếp)
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("Không khởi động được Cockpit");
}
