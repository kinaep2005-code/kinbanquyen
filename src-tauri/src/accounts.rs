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
        Foundation::{CloseHandle, BOOL, HWND, LPARAM, RECT},
        System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION},
        UI::{
            Input::KeyboardAndMouse::{
                SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, VIRTUAL_KEY,
                VK_CONTROL, VK_MENU, VK_RETURN, VK_TAB,
            },
            WindowsAndMessaging::{
                EnumWindows, GetForegroundWindow, GetWindowRect, GetWindowTextW, GetWindowThreadProcessId, IsIconic,
                IsWindowVisible, SetForegroundWindow, ShowWindow, SW_RESTORE,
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
        if n > 0 && String::from_utf16_lossy(&buf[..n as usize]).starts_with("Riot Client") {
            out.push(hwnd);
        }
        1
    }

    fn area(hwnd: HWND) -> (i32, i32) {
        let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        unsafe { GetWindowRect(hwnd, &mut r) };
        (r.right - r.left, r.bottom - r.top)
    }

    /// Cửa sổ có tiêu đề "Riot Client…" và thuộc tiến trình của Riot Client; nhiều cửa sổ thì lấy cái to nhất.
    fn find_window() -> Option<HWND> {
        let mut found: Vec<HWND> = Vec::new();
        unsafe { EnumWindows(Some(collect), &mut found as *mut Vec<HWND> as LPARAM) };
        found
            .into_iter()
            .filter(|&h| {
                let p = process_name(h);
                p.contains("riot client") || p.contains("riotclient")
            })
            .max_by_key(|&h| {
                let (w, h) = area(h);
                w * h
            })
    }

    /// Ô nhập trên màn đăng nhập của Riot Client, đọc qua UI Automation (cách trình đọc màn hình đọc cửa sổ).
    /// Chỉ đọc giao diện cửa sổ Riot Client, không đụng tới game.
    mod form {
        use windows::Win32::{
            Foundation::HWND,
            System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED},
            UI::Accessibility::{
                CUIAutomation, IUIAutomation, IUIAutomationElement, TreeScope_Descendants, UIA_ControlTypePropertyId,
                UIA_DocumentControlTypeId, UIA_EditControlTypeId,
            },
        };

        pub struct Fields {
            pub user: IUIAutomationElement,
            pub pass: IUIAutomationElement,
        }

        pub enum Scan {
            /// không đọc được nội dung trang (Windows / Riot Client không cho UI Automation đọc)
            NoTree,
            /// đọc được nội dung nhưng không có màn đăng nhập (đang tải, đang cập nhật, hoặc đã đăng nhập sẵn)
            NoLogin,
            Ready(Fields),
        }

        pub struct Form(IUIAutomation);

        impl Form {
            pub fn new() -> Option<Form> {
                unsafe {
                    let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
                    CoCreateInstance::<_, IUIAutomation>(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok().map(Form)
                }
            }

            /// Ô tên đăng nhập (ô nhập thường đầu tiên) và ô mật khẩu, nếu màn đăng nhập đã hiện xong.
            pub fn scan(&self, hwnd: *mut core::ffi::c_void) -> Scan {
                match self.fields(hwnd) {
                    Some(f) => Scan::Ready(f),
                    None if self.has_page(hwnd) => Scan::NoLogin,
                    None => Scan::NoTree,
                }
            }

            fn has_page(&self, hwnd: *mut core::ffi::c_void) -> bool {
                unsafe {
                    let Ok(root) = self.0.ElementFromHandle(HWND(hwnd)) else { return false };
                    let Ok(cond) = self.0.CreatePropertyCondition(UIA_ControlTypePropertyId, &UIA_DocumentControlTypeId.0.into()) else {
                        return false;
                    };
                    root.FindFirst(TreeScope_Descendants, &cond).is_ok() // không thấy thì trả về lỗi
                }
            }

            fn fields(&self, hwnd: *mut core::ffi::c_void) -> Option<Fields> {
                unsafe {
                    let root = self.0.ElementFromHandle(HWND(hwnd)).ok()?;
                    let cond = self
                        .0
                        .CreatePropertyCondition(UIA_ControlTypePropertyId, &UIA_EditControlTypeId.0.into())
                        .ok()?;
                    let all = root.FindAll(TreeScope_Descendants, &cond).ok()?;
                    let mut user = None;
                    let mut pass = None;
                    for i in 0..all.Length().ok()? {
                        let Ok(e) = all.GetElement(i) else { continue };
                        if e.CurrentIsOffscreen().map(|b| b.as_bool()).unwrap_or(true) {
                            continue;
                        }
                        if !e.CurrentIsEnabled().map(|b| b.as_bool()).unwrap_or(false) {
                            continue;
                        }
                        let is_pass = e.CurrentIsPassword().map(|b| b.as_bool()).unwrap_or(false);
                        if is_pass {
                            if pass.is_none() {
                                pass = Some(e);
                            }
                        } else if user.is_none() && pass.is_none() {
                            user = Some(e);
                        }
                    }
                    Some(Fields { user: user?, pass: pass? })
                }
            }
        }

        pub fn focus(e: &IUIAutomationElement) -> bool {
            unsafe { e.SetFocus().is_ok() }
        }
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

    /// Đưa cửa sổ Riot Client lên trên cùng (Windows chỉ cho phép khi vừa có phím được nhấn).
    fn bring_front(hwnd: HWND) -> Result<(), String> {
        unsafe {
            if IsIconic(hwnd) != 0 {
                ShowWindow(hwnd, SW_RESTORE);
            }
            SetForegroundWindow(hwnd);
        }
        sleep(Duration::from_millis(300));
        if unsafe { GetForegroundWindow() } != hwnd {
            // Windows không cho app đang ở dưới đổi cửa sổ trên cùng; nhấn nhả phím Alt một cái là được phép
            let _ = send(&[key(VK_MENU, false), key(VK_MENU, true)]);
            unsafe { SetForegroundWindow(hwnd) };
            sleep(Duration::from_millis(300));
        }
        guard(hwnd).map_err(|_| "Không đưa được Riot Client lên trên cùng. Bấm vào cửa sổ Riot Client rồi thử lại.".to_string())
    }

    fn fill(hwnd: HWND, text: &str) -> Result<(), String> {
        select_all(hwnd)?;
        sleep(Duration::from_millis(60));
        type_text(hwnd, text)
    }

    pub fn sign_in(username: &str, password: &str, launch: bool) -> Result<(), String> {
        let start = Instant::now();
        if find_window().is_none() && launch {
            launch_client()?;
        }
        let limit = Duration::from_secs(if launch { 60 } else { 120 });
        let form = form::Form::new();

        // Đợi tới khi màn đăng nhập hiện xong: thấy được ô tên đăng nhập + ô mật khẩu.
        // Riot Client hiện cửa sổ trước (màn chờ, kiểm tra cập nhật) rồi mới hiện ô nhập, nên không gõ sớm.
        let mut seen_at: Option<Instant> = None;
        let mut page_since: Option<Instant> = None;
        let mut last_size = (0, 0);
        let mut stable_since = Instant::now();
        loop {
            if start.elapsed() > limit {
                return Err(if seen_at.is_some() {
                    "Riot Client đã mở nhưng không thấy ô đăng nhập (có thể đang đăng nhập sẵn tài khoản khác, hoặc đang cập nhật). Đăng xuất trong Riot Client rồi bấm CHƠI lại.".into()
                } else {
                    "Đợi Riot Client quá lâu, thử lại sau khi nó mở xong".into()
                });
            }
            sleep(Duration::from_millis(500));
            let Some(hwnd) = find_window() else { continue };
            let now = Instant::now();
            let since = *seen_at.get_or_insert(now);

            let scan = form.as_ref().map_or(form::Scan::NoTree, |f| f.scan(hwnd as *mut core::ffi::c_void));
            if let form::Scan::Ready(f) = scan {
                // màn đăng nhập đã sẵn sàng: đặt con trỏ vào đúng từng ô rồi gõ
                sleep(Duration::from_millis(700));
                bring_front(hwnd)?;
                if !form::focus(&f.user) {
                    return Err("Không chọn được ô tên đăng nhập trong Riot Client".into());
                }
                sleep(Duration::from_millis(150));
                fill(hwnd, username)?;
                sleep(Duration::from_millis(120));
                if !form::focus(&f.pass) {
                    press(hwnd, VK_TAB)?;
                }
                sleep(Duration::from_millis(150));
                fill(hwnd, password)?;
                sleep(Duration::from_millis(120));
                return press(hwnd, VK_RETURN);
            }

            // Đọc được trang nhưng chưa có ô đăng nhập: cứ đợi, không gõ mò (tránh gõ mật khẩu vào ô khác
            // khi Riot Client đã đăng nhập sẵn).
            if matches!(scan, form::Scan::NoLogin) {
                if now.duration_since(*page_since.get_or_insert(now)) > Duration::from_secs(40) {
                    return Err("Riot Client không hiện màn đăng nhập (có thể đã đăng nhập sẵn tài khoản khác, hoặc đang cập nhật). Đăng xuất trong Riot Client rồi bấm CHƠI lại.".into());
                }
                continue;
            }
            // Không đọc được trang (Windows chặn UI Automation): dùng cách cũ, đợi cửa sổ đứng yên đủ lâu
            // rồi gõ vào ô đang được chọn sẵn (ô tên đăng nhập).
            let size = area(hwnd);
            if size != last_size {
                last_size = size;
                stable_since = now;
            }
            let blind_after = Duration::from_secs(if form.is_some() { 15 } else { 8 });
            if now.duration_since(since) > blind_after && now.duration_since(stable_since) > Duration::from_secs(3) && size.0 > 500 {
                bring_front(hwnd)?;
                fill(hwnd, username)?;
                press(hwnd, VK_TAB)?;
                sleep(Duration::from_millis(100));
                fill(hwnd, password)?;
                sleep(Duration::from_millis(100));
                return press(hwnd, VK_RETURN);
            }
        }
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
