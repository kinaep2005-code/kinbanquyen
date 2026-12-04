use std::{sync::Mutex, time::Instant};

use serde::Serialize;
use sysinfo::{Networks, System};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, State, WindowEvent,
};

/// Giữ trạng thái đo giữa các lần gọi (CPU và tốc độ mạng cần so với lần đo trước).
struct Monitor {
    sys: System,
    nets: Networks,
    last_rx: u64,
    last_tx: u64,
    last_at: Instant,
}

struct SysState(Mutex<Monitor>);

impl Monitor {
    fn new() -> Self {
        let nets = Networks::new_with_refreshed_list().expect("Không đọc được card mạng");
        let (rx, tx) = totals(&nets);
        Monitor {
            sys: System::new().expect("Không đọc được thông tin hệ thống"),
            nets,
            last_rx: rx,
            last_tx: tx,
            last_at: Instant::now(),
        }
    }
}

/// Tổng byte nhận/gửi trên mọi card mạng (bỏ qua loopback).
fn totals(nets: &Networks) -> (u64, u64) {
    nets.iter()
        .filter(|(name, _)| {
            let n = name.to_string_lossy();
            !n.starts_with("lo") && !n.contains("Loopback")
        })
        .fold((0, 0), |(rx, tx), (_, d)| (rx + d.total_received(), tx + d.total_transmitted()))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SystemStats {
    cpu: f32,
    mem_used: u64,
    mem_total: u64,
    /// byte/giây
    net_down: f64,
    net_up: f64,
}

/// Lệnh gọi từ giao diện mỗi giây: `invoke("system_stats")`
#[tauri::command]
fn system_stats(state: State<'_, SysState>) -> SystemStats {
    let mut m = state.0.lock().unwrap();
    m.sys.refresh_cpu_usage();
    m.sys.refresh_memory();
    m.nets.refresh(true);

    let (rx, tx) = totals(&m.nets);
    let secs = m.last_at.elapsed().as_secs_f64().max(0.001);
    let net_down = rx.saturating_sub(m.last_rx) as f64 / secs;
    let net_up = tx.saturating_sub(m.last_tx) as f64 / secs;
    m.last_rx = rx;
    m.last_tx = tx;
    m.last_at = Instant::now();

    SystemStats {
        cpu: m.sys.global_cpu_usage(),
        mem_used: m.sys.used_memory(),
        mem_total: m.sys.total_memory(),
        net_down,
        net_up,
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SystemInfo {
    os: String,
    host: String,
    cpu_brand: String,
    cores: usize,
    threads: usize,
    uptime: u64,
}

/// Thông tin máy (ít thay đổi), dùng cho trang Hệ thống.
#[tauri::command]
fn system_info(state: State<'_, SysState>) -> SystemInfo {
    let mut m = state.0.lock().unwrap();
    m.sys.refresh_cpu_all();
    let cpus = m.sys.cpus();
    SystemInfo {
        os: System::long_os_version().unwrap_or_default(),
        host: System::host_name().unwrap_or_default(),
        cpu_brand: cpus.first().map(|c| c.brand().trim().to_string()).unwrap_or_default(),
        cores: System::physical_core_count().unwrap_or(0),
        threads: cpus.len(),
        uptime: System::uptime().unwrap_or(0),
    }
}

/// Chép file người dùng chọn (ảnh bìa hoặc mẫu xe 3D) vào thư mục dữ liệu của app
/// (AppData/.../covers hoặc .../models) để file vẫn còn dù bản gốc bị xóa. Trả về đường dẫn mới.
#[tauri::command]
fn save_asset(app: AppHandle, kind: String, id: String, src: String) -> Result<String, String> {
    let allowed: &[&str] = match kind.as_str() {
        "covers" => &["png", "jpg", "jpeg", "webp"],
        "models" => &["glb"],
        _ => return Err("Loại file không hợp lệ".into()),
    };
    let safe_id: String = id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
    if safe_id.is_empty() {
        return Err("id không hợp lệ".into());
    }
    let src = std::path::PathBuf::from(src);
    let ext = src
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .filter(|e| allowed.contains(&e.as_str()))
        .ok_or_else(|| format!("Chỉ nhận file: {}", allowed.join(", ")))?;
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join(&kind);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    // Xóa file cũ của mục này; tên mới kèm thời gian để giao diện không dùng lại bản cũ trong bộ nhớ đệm
    for entry in std::fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
        if entry.file_name().to_string_lossy().starts_with(&format!("{safe_id}_")) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let dest = dir.join(format!("{safe_id}_{stamp}.{ext}"));
    std::fs::copy(&src, &dest).map_err(|e| e.to_string())?;
    Ok(dest.to_string_lossy().into_owned())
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
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .manage(SysState(Mutex::new(Monitor::new())))
        .invoke_handler(tauri::generate_handler![system_stats, system_info, save_asset])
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
