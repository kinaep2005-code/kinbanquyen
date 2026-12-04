//! Lưu tài khoản Riot và đăng nhập vào Riot Client.
//!
//! - Mật khẩu nằm trong Windows Credential Manager (mã hóa theo tài khoản Windows), không nằm trong
//!   file của app và không bao giờ được gửi đi đâu. Giao diện chỉ thấy mật khẩu khi bấm "hiện".
//! - Đăng nhập = gõ phím vào ô đăng nhập của cửa sổ Riot Client, y như bạn tự gõ. Không đọc, không sửa
//!   file game, không đụng tới VALORANT hay Vanguard.

use tauri::AppHandle;
use tauri_plugin_clipboard_manager::ClipboardExt;

const SERVICE: &str = "Cockpit · Riot";

fn entry(id: &str) -> Result<keyring::Entry, String> {
    if id.is_empty() || id.len() > 80 {
        return Err("id không hợp lệ".into());
    }
    keyring::Entry::new(SERVICE, id).map_err(|e| e.to_string())
}

fn password_of(id: &str) -> Result<String, String> {
    entry(id)?.get_password().map_err(|e| match e {
        keyring::Error::NoEntry => "Chưa lưu mật khẩu cho tài khoản này".to_string(),
        e => e.to_string(),
    })
}

#[tauri::command]
pub fn account_set_password(id: String, password: String) -> Result<(), String> {
    if password.is_empty() {
        return Err("Mật khẩu trống".into());
    }
    entry(&id)?.set_password(&password).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn account_delete_password(id: String) -> Result<(), String> {
    match entry(&id)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

/// Chỉ gọi khi người dùng bấm nút "hiện mật khẩu".
#[tauri::command]
pub fn account_reveal_password(id: String) -> Result<String, String> {
    password_of(&id)
}

/// Chép mật khẩu vào clipboard, 30 giây sau tự xóa (nếu clipboard vẫn đang là mật khẩu đó).
#[tauri::command]
pub fn account_copy_password(app: AppHandle, id: String) -> Result<(), String> {
    let pw = password_of(&id)?;
    app.clipboard().write_text(pw.clone()).map_err(|e| e.to_string())?;
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(30));
        if app.clipboard().read_text().ok().as_deref() == Some(pw.as_str()) {
            let _ = app.clipboard().write_text(String::new());
        }
    });
    Ok(())
}

/// Đưa cửa sổ Riot Client lên trước rồi gõ tên đăng nhập, Tab, mật khẩu, Enter.
/// `launch` = true (mặc định): chưa mở thì tự mở Riot Client. false: chỉ đợi cửa sổ hiện ra (dùng khi
/// vừa bấm CHƠI Valorant, shortcut của game đang tự mở Riot Client).
#[tauri::command]
pub async fn riot_sign_in(id: String, username: String, launch: Option<bool>) -> Result<(), String> {
    let password = password_of(&id)?;
    let launch = launch.unwrap_or(true);
    tauri::async_runtime::spawn_blocking(move || riot::sign_in(&username, &password, launch))
        .await
        .map_err(|e| e.to_string())?
}

/// Riot Client có đang chạy không (có cửa sổ hoặc tiến trình, kể cả đang nằm dưới khay).
/// Chỉ xem danh sách tiến trình, không đụng vào tiến trình nào.
#[tauri::command]
pub fn riot_client_running() -> bool {
    riot::client_running()
}

/// Chỉ mở Riot Client.
#[tauri::command]
pub fn riot_open_client() -> Result<(), String> {
    riot::launch_client()
}

#[cfg(windows)]
mod riot {
    use std::{
        mem::size_of,
        path::PathBuf,
        thread::sleep,
        time::{Duration, Instant},
    };
    use windows_sys::Win32::{
        Foundation::{CloseHandle, BOOL, HWND, LPARAM},
        System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION},
        UI::{
            Input::KeyboardAndMouse::{
                SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, VIRTUAL_KEY,
                VK_CONTROL, VK_MENU, VK_RETURN, VK_TAB,
            },
            WindowsAndMessaging::{
                EnumWindows, GetForegroundWindow, GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindowVisible,
                SetForegroundWindow, ShowWindow, SW_RESTORE,
            },
        },
    };

    /// Đường dẫn RiotClientServices.exe ghi trong C:\ProgramData\Riot Games\RiotClientInstalls.json
    fn client_path() -> Option<PathBuf> {
        let base = std::env::var_os("ProgramData").map(PathBuf::from)?;
        let text = std::fs::read_to_string(base.join(r"Riot Games\RiotClientInstalls.json")).ok()?;
        let v: serde_json::Value = serde_json::from_str(&text).ok()?;
        ["rc_default", "rc_live"]
            .iter()
            .filter_map(|k| v.get(*k).and_then(|x| x.as_str()))
            .map(PathBuf::from)
            .find(|p| p.is_file())
    }

    pub fn launch_client() -> Result<(), String> {
        let exe = client_path().ok_or("Không tìm thấy Riot Client trên máy")?;
        std::process::Command::new(exe).spawn().map_err(|e| format!("Không mở được Riot Client: {e}"))?;
        Ok(())
    }

    fn process_name(hwnd: HWND) -> String {
        unsafe {
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, &mut pid);
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return String::new();
            }
            let mut buf = [0u16; 520];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(h, 0, buf.as_mut_ptr(), &mut len);
            CloseHandle(h);
            if ok == 0 {
                return String::new();
            }
            String::from_utf16_lossy(&buf[..len as usize]).to_lowercase()
        }
    }

    unsafe extern "system" fn collect(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let out = &mut *(lparam as *mut Vec<HWND>);
        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        let mut buf = [0u16; 128];
        let n = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        if n > 0 && String::from_utf16_lossy(&buf[..n as usize]) == "Riot Client" {
            out.push(hwnd);
        }
        1
    }

    /// Cửa sổ có tiêu đề đúng "Riot Client" và thuộc tiến trình của Riot Client.
    fn find_window() -> Option<HWND> {
        let mut found: Vec<HWND> = Vec::new();
        unsafe { EnumWindows(Some(collect), &mut found as *mut Vec<HWND> as LPARAM) };
        found.into_iter().find(|&h| {
            let p = process_name(h);
            p.contains("riot client") || p.contains("riotclient")
        })
    }

    fn key(vk: VIRTUAL_KEY, up: bool) -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: if up { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0 },
            },
        }
    }

    fn unicode(unit: u16, up: bool) -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: 0,
                    wScan: unit,
                    dwFlags: KEYEVENTF_UNICODE | if up { KEYEVENTF_KEYUP } else { 0 },
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        }
    }

    fn send(inputs: &[INPUT]) -> Result<(), String> {
        let n = unsafe { SendInput(inputs.len() as u32, inputs.as_ptr(), size_of::<INPUT>() as i32) };
        if n as usize != inputs.len() {
            return Err("Windows chặn gõ phím vào Riot Client (Riot Client đang chạy quyền Administrator?)".into());
        }
        Ok(())
    }

    /// Dừng ngay nếu cửa sổ đang nhận phím không còn là Riot Client (không gõ mật khẩu nhầm chỗ).
    fn guard(hwnd: HWND) -> Result<(), String> {
        if unsafe { GetForegroundWindow() } != hwnd {
            return Err("Đã dừng: cửa sổ Riot Client không còn ở trên cùng".into());
        }
        Ok(())
    }

    fn type_text(hwnd: HWND, text: &str) -> Result<(), String> {
        for unit in text.encode_utf16() {
            guard(hwnd)?;
            send(&[unicode(unit, false), unicode(unit, true)])?;
            sleep(Duration::from_millis(12));
        }
        Ok(())
    }

    fn select_all(hwnd: HWND) -> Result<(), String> {
        guard(hwnd)?;
        let a = 'A' as VIRTUAL_KEY;
        send(&[key(VK_CONTROL, false), key(a, false), key(a, true), key(VK_CONTROL, true)])
    }

    fn press(hwnd: HWND, vk: VIRTUAL_KEY) -> Result<(), String> {
        guard(hwnd)?;
        send(&[key(vk, false), key(vk, true)])
    }

    pub fn client_running() -> bool {
        if find_window().is_some() {
            return true;
        }
        use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};
        let Ok(mut s) = System::new() else { return false };
        s.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
        s.processes().values().any(|p| {
            let n = p.name().to_string_lossy().to_lowercase();
            n == "riotclientservices.exe" || n == "riot client.exe" || n == "riotclientux.exe"
        })
    }

    pub fn sign_in(username: &str, password: &str, launch: bool) -> Result<(), String> {
        let hwnd = match find_window() {
            Some(h) => h,
            None => {
                if launch {
                    launch_client()?;
                }
                let start = Instant::now();
                let limit = Duration::from_secs(if launch { 45 } else { 90 });
                loop {
                    sleep(Duration::from_millis(500));
                    if let Some(h) = find_window() {
                        sleep(Duration::from_secs(4)); // đợi màn đăng nhập hiện xong
                        break h;
                    }
                    if start.elapsed() > limit {
                        return Err("Đợi Riot Client quá lâu, thử lại sau khi nó mở xong".into());
                    }
                }
            }
        };
        unsafe {
            if IsIconic(hwnd) != 0 {
                ShowWindow(hwnd, SW_RESTORE);
            }
            SetForegroundWindow(hwnd);
        }
        sleep(Duration::from_millis(400));
        if unsafe { GetForegroundWindow() } != hwnd {
            // Windows không cho app đang ở dưới đổi cửa sổ trên cùng; nhấn nhả phím Alt một cái là được phép
            let _ = send(&[key(VK_MENU, false), key(VK_MENU, true)]);
            unsafe { SetForegroundWindow(hwnd) };
        }
        sleep(Duration::from_millis(500));
        guard(hwnd).map_err(|_| "Không đưa được Riot Client lên trên cùng. Bấm vào cửa sổ Riot Client rồi thử lại.".to_string())?;

        // ô tên đăng nhập được chọn sẵn khi mở màn đăng nhập
        select_all(hwnd)?;
        type_text(hwnd, username)?;
        press(hwnd, VK_TAB)?;
        sleep(Duration::from_millis(80));
        select_all(hwnd)?;
        type_text(hwnd, password)?;
        sleep(Duration::from_millis(80));
        press(hwnd, VK_RETURN)
    }
}

#[cfg(not(windows))]
mod riot {
    pub fn launch_client() -> Result<(), String> {
        Err("Chỉ dùng được trên Windows".into())
    }
    pub fn client_running() -> bool {
        false
    }
    pub fn sign_in(_username: &str, _password: &str, _launch: bool) -> Result<(), String> {
        Err("Chỉ dùng được trên Windows".into())
    }
}
