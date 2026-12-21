mod accounts;
mod scan;

use std::{
    path::{Path, PathBuf},
    sync::Mutex,
    time::Instant,
};

use serde::Serialize;
use sysinfo::{Networks, System};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WindowEvent,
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

const MAX_ZIP_BYTES: u64 = 1024 * 1024 * 1024; // giải nén tối đa 1 GB
const MAX_ZIP_FILES: usize = 10_000;

/// Giải nén file zip mẫu xe (kiểu tải từ Sketchfab) vào `dest`, trả về file .gltf/.glb nằm nông nhất.
fn extract_model_zip(zip_path: &Path, dest: &Path) -> Result<PathBuf, String> {
    let file = std::fs::File::open(zip_path).map_err(|e| e.to_string())?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("File zip lỗi: {e}"))?;
    if archive.len() > MAX_ZIP_FILES {
        return Err("File zip có quá nhiều file".into());
    }
    let mut total: u64 = 0;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        // enclosed_name() bỏ các đường dẫn nguy hiểm như "../" hoặc đường dẫn tuyệt đối
        let Some(rel) = entry.enclosed_name() else { continue };
        let out = dest.join(rel);
        if entry.is_dir() {
            std::fs::create_dir_all(&out).map_err(|e| e.to_string())?;
            continue;
        }
        total += entry.size();
        if total > MAX_ZIP_BYTES {
            return Err("Mẫu xe giải nén ra quá lớn (trên 1 GB)".into());
        }
        if let Some(parent) = out.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut f = std::fs::File::create(&out).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut f).map_err(|e| e.to_string())?;
    }
    find_model_file(dest, 0).ok_or_else(|| "Không thấy file .gltf hoặc .glb trong zip".into())
}

fn find_model_file(dir: &Path, depth: usize) -> Option<PathBuf> {
    if depth > 4 {
        return None;
    }
    let mut subdirs = Vec::new();
    for entry in std::fs::read_dir(dir).ok()?.flatten() {
        let p = entry.path();
        if p.is_dir() {
            subdirs.push(p);
        } else if let Some(ext) = p.extension().and_then(|e| e.to_str()) {
            if ext.eq_ignore_ascii_case("gltf") || ext.eq_ignore_ascii_case("glb") {
                return Some(p);
            }
        }
    }
    subdirs.into_iter().find_map(|d| find_model_file(&d, depth + 1))
}

fn has_ext(p: &Path, exts: &[&str]) -> bool {
    p.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| exts.iter().any(|x| e.eq_ignore_ascii_case(x)))
}

/// File .gltf nằm ngay trong thư mục (ưu tiên hơn .glb đi kèm nếu có).
fn gltf_in(dir: &Path) -> Option<PathBuf> {
    let mut v: Vec<PathBuf> = std::fs::read_dir(dir).ok()?.flatten().map(|e| e.path()).filter(|p| p.is_file() && has_ext(p, &["gltf"])).collect();
    v.sort();
    v.into_iter().next()
}

/// Thư mục chứa trực tiếp file .gltf (mẫu xe dạng glTF kèm texture, ví dụ zip Sketchfab đã giải nén).
fn is_gltf_dir(dir: &Path) -> bool {
    std::fs::read_dir(dir)
        .map(|rd| rd.flatten().any(|e| e.path().is_file() && has_ext(&e.path(), &["gltf"])))
        .unwrap_or(false)
}

fn collect_models(dir: &Path, depth: usize, out: &mut Vec<String>) {
    if out.len() >= 200 {
        return;
    }
    if is_gltf_dir(dir) {
        // cả thư mục là một xe (file .gltf + .bin + texture)
        out.push(dir.to_string_lossy().into_owned());
        return;
    }
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let mut entries: Vec<_> = rd.flatten().map(|e| e.path()).collect();
    entries.sort();
    for p in entries {
        if p.is_dir() {
            if depth < 4 {
                collect_models(&p, depth + 1, out);
            }
        } else if has_ext(&p, &["glb", "zip"]) && out.len() < 200 {
            out.push(p.to_string_lossy().into_owned());
        }
    }
}

/// Liệt kê các mẫu xe trong một thư mục (kể cả thư mục con): file .glb, .zip, và thư mục glTF.
#[tauri::command]
fn scan_model_dir(dir: String) -> Vec<String> {
    let mut out = Vec::new();
    collect_models(Path::new(&dir), 0, &mut out);
    out
}

/// Chép nguyên một thư mục mẫu xe glTF sang `dest` (có giới hạn dung lượng và số file).
fn copy_model_dir(src: &Path, dest: &Path, total: &mut u64, files: &mut usize, depth: usize) -> Result<(), String> {
    if depth > 6 {
        return Ok(());
    }
    std::fs::create_dir_all(dest).map_err(|e| e.to_string())?;
    for entry in std::fs::read_dir(src).map_err(|e| e.to_string())?.flatten() {
        let p = entry.path();
        let ft = entry.file_type().map_err(|e| e.to_string())?;
        if ft.is_symlink() {
            continue;
        }
        let out = dest.join(entry.file_name());
        if ft.is_dir() {
            copy_model_dir(&p, &out, total, files, depth + 1)?;
        } else {
            *files += 1;
            *total += entry.metadata().map(|m| m.len()).unwrap_or(0);
            if *files > MAX_ZIP_FILES {
                return Err("Thư mục xe có quá nhiều file".into());
            }
            if *total > MAX_ZIP_BYTES {
                return Err("Thư mục xe quá lớn (trên 1 GB)".into());
            }
            std::fs::copy(&p, &out).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// Chép file người dùng chọn (ảnh bìa hoặc mẫu xe 3D) vào thư mục dữ liệu của app
/// (AppData/.../covers hoặc .../models) để file vẫn còn dù bản gốc bị xóa. Trả về đường dẫn mới.
/// Mẫu xe dạng .zip (glTF kèm texture) được giải nén vào một thư mục riêng.
fn safe_asset_id(id: &str) -> Result<String, String> {
    let safe: String = id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
    if safe.is_empty() {
        return Err("id không hợp lệ".into());
    }
    Ok(safe)
}

/// Xóa mọi file/thư mục "{id}_*" trong thư mục covers/ hoặc models/.
fn remove_asset_files(dir: &Path, safe_id: &str) -> Result<(), String> {
    if !dir.exists() {
        return Ok(());
    }
    for entry in std::fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
        if entry.file_name().to_string_lossy().starts_with(&format!("{safe_id}_")) {
            let p = entry.path();
            let _ = if p.is_dir() { std::fs::remove_dir_all(p) } else { std::fs::remove_file(p) };
        }
    }
    Ok(())
}

/// Xóa ảnh bìa hoặc mẫu xe đã chép vào AppData (khi xóa xe khỏi gara, xóa mục khỏi thư viện).
#[tauri::command]
fn delete_asset(app: AppHandle, kind: String, id: String) -> Result<(), String> {
    if !["covers", "models", "sounds"].contains(&kind.as_str()) {
        return Err("Loại file không hợp lệ".into());
    }
    let safe_id = safe_asset_id(&id)?;
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join(&kind);
    remove_asset_files(&dir, &safe_id)
}

const AUDIO_EXTS: &[&str] = &["mp3", "m4a", "aac", "wav", "ogg", "oga", "opus", "flac", "webm"];

fn is_audio(p: &Path) -> bool {
    p.extension()
        .and_then(|e| e.to_str())
        .map(|e| AUDIO_EXTS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// Cho giao diện phát các file nhạc này (file nhạc nằm ở đâu cũng được, app không chép lại cho đỡ tốn ổ).
/// Chỉ mở quyền đọc cho file nhạc, không cho file khác.
#[tauri::command]
fn music_allow(app: AppHandle, paths: Vec<String>) -> Vec<String> {
    let scope = app.asset_protocol_scope();
    paths
        .into_iter()
        .filter(|p| {
            let path = Path::new(p);
            path.is_file() && is_audio(path) && scope.allow_file(path).is_ok()
        })
        .collect()
}

fn collect_audio(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let mut entries: Vec<_> = rd.flatten().map(|e| e.path()).collect();
    entries.sort();
    for p in entries {
        if p.is_dir() {
            if depth < 5 {
                collect_audio(&p, depth + 1, out);
            }
        } else if is_audio(&p) && out.len() < 5000 {
            out.push(p);
        }
    }
}

/// Liệt kê file nhạc trong một thư mục (kể cả thư mục con) và cho phép phát chúng.
#[tauri::command]
fn music_scan_dir(app: AppHandle, dir: String) -> Vec<String> {
    let mut found = Vec::new();
    collect_audio(Path::new(&dir), 0, &mut found);
    music_allow(app, found.into_iter().map(|p| p.to_string_lossy().into_owned()).collect())
}

/// Quét game/app đã cài (Steam, Epic, shortcut Start Menu/Desktop). Chạy ở luồng riêng cho khỏi đơ giao diện.
#[tauri::command]
async fn scan_games() -> Result<Vec<scan::Found>, String> {
    tauri::async_runtime::spawn_blocking(|| scan::scan(&scan::default_roots()))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_asset(app: AppHandle, kind: String, id: String, src: String) -> Result<String, String> {
    let allowed: &[&str] = match kind.as_str() {
        "covers" => &["png", "jpg", "jpeg", "webp"],
        "models" => &["glb", "zip"],
        "sounds" => &["mp3", "m4a", "aac", "wav", "ogg", "oga", "opus", "flac", "webm"],
        _ => return Err("Loại file không hợp lệ".into()),
    };
    let safe_id = safe_asset_id(&id)?;
    let src = PathBuf::from(src);
    // mẫu xe dạng thư mục glTF (scene.gltf + scene.bin + textures/)
    if kind == "models" && src.is_dir() {
        if !is_gltf_dir(&src) {
            return Err("Thư mục không có file .gltf".into());
        }
        let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join(&kind);
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        remove_asset_files(&dir, &safe_id)?;
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let target = dir.join(format!("{safe_id}_{stamp}"));
        let (mut total, mut files) = (0u64, 0usize);
        let res = copy_model_dir(&src, &target, &mut total, &mut files, 0)
            .and_then(|_| gltf_in(&target).ok_or_else(|| "Không thấy file .gltf".into()));
        if res.is_err() {
            let _ = std::fs::remove_dir_all(&target);
        }
        return res.map(|m| m.to_string_lossy().into_owned());
    }
    let ext = src
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .filter(|e| allowed.contains(&e.as_str()))
        .ok_or_else(|| format!("Chỉ nhận file: {}", allowed.join(", ")))?;
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join(&kind);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    // Xóa file/thư mục cũ của mục này; tên mới kèm thời gian để giao diện không dùng lại bản cũ
    remove_asset_files(&dir, &safe_id)?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);

    if ext == "zip" {
        let target = dir.join(format!("{safe_id}_{stamp}"));
        std::fs::create_dir_all(&target).map_err(|e| e.to_string())?;
        return match extract_model_zip(&src, &target) {
            Ok(model) => Ok(model.to_string_lossy().into_owned()),
            Err(e) => {
                let _ = std::fs::remove_dir_all(&target);
                Err(e)
            }
        };
    }

    let dest = dir.join(format!("{safe_id}_{stamp}.{ext}"));
    std::fs::copy(&src, &dest).map_err(|e| e.to_string())?;
    Ok(dest.to_string_lossy().into_owned())
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        let _ = w.emit("window-shown", ());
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
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(SysState(Mutex::new(Monitor::new())))
        .invoke_handler(tauri::generate_handler![
            system_stats,
            system_info,
            save_asset,
            delete_asset,
            scan_games,
            music_allow,
            music_scan_dir,
            scan_model_dir,
            accounts::account_set_password,
            accounts::account_delete_password,
            accounts::account_reveal_password,
            accounts::account_copy_password,
            accounts::riot_sign_in,
            accounts::riot_client_running,
            accounts::riot_open_client
        ])
        .setup(|app| {
            // --- Biểu tượng dưới khay hệ thống ---
            let show = MenuItem::with_id(app, "show", "Mở kinbanquyen", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Thoát hẳn", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;

            TrayIconBuilder::with_id("main-tray")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("kinbanquyen")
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
                    // báo giao diện: ngừng vẽ 3D, tắt mọi tiếng hiệu ứng / ngoài vườn
                    let _ = window.emit("window-hidden", ());
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("Không khởi động được kinbanquyen");
}

#[cfg(test)]
mod model_dir_tests {
    use super::*;

    #[test]
    fn finds_glb_zip_and_gltf_folders() {
        let root = std::env::temp_dir().join(format!("cockpit-models-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        for f in ["a.glb", "b.zip", "notes.txt", "sub/c.GLB", "gl/scene.gltf", "gl/scene.bin", "gl/textures/x.png", "gl/inner.glb"] {
            let p = root.join(f);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(&p, b"x").unwrap();
        }
        let found = scan_model_dir(root.to_string_lossy().into_owned());
        let rel: Vec<String> = found
            .iter()
            .map(|p| Path::new(p).strip_prefix(&root).unwrap().to_string_lossy().replace('\\', "/"))
            .collect();
        assert_eq!(rel, vec!["a.glb", "b.zip", "gl", "sub/c.GLB"]);

        let dest = root.join("copy");
        let (mut total, mut files) = (0u64, 0usize);
        copy_model_dir(&root.join("gl"), &dest, &mut total, &mut files, 0).unwrap();
        assert_eq!(files, 4);
        assert!(dest.join("textures/x.png").is_file());
        assert_eq!(gltf_in(&dest).unwrap(), dest.join("scene.gltf"));
        let _ = std::fs::remove_dir_all(&root);
    }
}
