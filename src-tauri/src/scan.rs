//! Quét game và ứng dụng đã cài trên máy: Steam, Epic Games, và shortcut trong Start Menu / Desktop
//! (Riot, Battle.net, phần mềm chuột phím, Discord…). Chỉ đọc file, không sửa gì trên máy.

use serde::Serialize;
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
};

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    pub name: String,
    /// file .exe/.lnk/.url, hoặc đường dẫn mở qua launcher (steam://…, com.epicgames.launcher://…)
    pub path: String,
    /// "game" | "app" | "tool"
    pub kind: &'static str,
    /// "steam" | "epic" | "shortcut"
    pub source: &'static str,
    /// ảnh bìa dọc (Steam lưu sẵn trên máy)
    pub cover: Option<String>,
    /// ảnh ngang lớn cho tường sau
    pub hero: Option<String>,
    /// gợi ý tick sẵn (game, phần mềm chuột phím/card đồ họa, vài app hay dùng)
    pub suggested: bool,
}

pub struct Roots {
    pub steam: Vec<PathBuf>,
    pub epic_manifests: Vec<PathBuf>,
    pub shortcut_dirs: Vec<PathBuf>,
}

fn env_path(var: &str) -> Option<PathBuf> {
    std::env::var_os(var).map(PathBuf::from)
}

/// Thư mục cài Steam lưu trong registry (HKCU\Software\Valve\Steam → SteamPath).
#[cfg(windows)]
fn steam_from_registry() -> Option<PathBuf> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let out = std::process::Command::new("reg")
        .args(["query", r"HKCU\Software\Valve\Steam", "/v", "SteamPath"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let line = text.lines().find(|l| l.contains("SteamPath"))?;
    let value = line.split("REG_SZ").nth(1)?.trim();
    (!value.is_empty()).then(|| PathBuf::from(value.replace('/', "\\")))
}

#[cfg(not(windows))]
fn steam_from_registry() -> Option<PathBuf> {
    None
}

/// Các vị trí mặc định trên Windows.
pub fn default_roots() -> Roots {
    let mut steam = Vec::new();
    steam.extend(steam_from_registry());
    for var in ["ProgramFiles(x86)", "ProgramFiles"] {
        if let Some(p) = env_path(var) {
            steam.push(p.join("Steam"));
        }
    }
    let epic_manifests = env_path("ProgramData")
        .map(|p| vec![p.join(r"Epic\EpicGamesLauncher\Data\Manifests")])
        .unwrap_or_default();

    let mut shortcut_dirs = Vec::new();
    if let Some(p) = env_path("APPDATA") {
        shortcut_dirs.push(p.join(r"Microsoft\Windows\Start Menu\Programs"));
    }
    if let Some(p) = env_path("ProgramData") {
        shortcut_dirs.push(p.join(r"Microsoft\Windows\Start Menu\Programs"));
    }
    for var in ["USERPROFILE", "PUBLIC", "OneDrive"] {
        if let Some(p) = env_path(var) {
            shortcut_dirs.push(p.join("Desktop"));
        }
    }
    Roots { steam, epic_manifests, shortcut_dirs }
}

/* ---------- Steam ---------- */

/// Đọc các cặp "khóa" "giá trị" trên cùng một dòng của file VDF/ACF (định dạng của Steam).
fn vdf_pairs(text: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for line in text.lines() {
        let mut tokens = Vec::new();
        let mut chars = line.trim().chars().peekable();
        while let Some(c) = chars.next() {
            if c != '"' {
                continue;
            }
            let mut tok = String::new();
            while let Some(c) = chars.next() {
                match c {
                    '\\' => {
                        if let Some(n) = chars.next() {
                            tok.push(n);
                        }
                    }
                    '"' => break,
                    _ => tok.push(c),
                }
            }
            tokens.push(tok);
        }
        if tokens.len() == 2 {
            let mut it = tokens.into_iter();
            out.push((it.next().unwrap(), it.next().unwrap()));
        }
    }
    out
}

fn vdf_get<'a>(pairs: &'a [(String, String)], key: &str) -> Option<&'a str> {
    pairs.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v.as_str())
}

const STEAM_SKIP_IDS: &[&str] = &["228980", "250820", "1070560", "1391110", "1628350", "1493710", "1161040", "1420170"];
const STEAM_SKIP_WORDS: &[&str] = &["redistributable", "proton", "steam linux runtime", "steamvr", "dedicated server", "soundtrack", " sdk", "steamworks"];

fn steam_libraries(root: &Path) -> Vec<PathBuf> {
    let mut libs = vec![root.to_path_buf()];
    for vdf in [root.join("steamapps").join("libraryfolders.vdf"), root.join("config").join("libraryfolders.vdf")] {
        if let Ok(text) = fs::read_to_string(&vdf) {
            for (k, v) in vdf_pairs(&text) {
                if k.eq_ignore_ascii_case("path") {
                    libs.push(PathBuf::from(v));
                }
            }
        }
    }
    let mut seen = HashSet::new();
    libs.retain(|p| seen.insert(p.to_string_lossy().to_lowercase().trim_end_matches(['\\', '/']).to_string()));
    libs
}

/// Ảnh Steam tải sẵn trong appcache/librarycache. Kiểu cũ: "730_library_600x900.jpg";
/// kiểu mới: "730/library_600x900.jpg" hoặc "730/<mã>/library_600x900.jpg".
fn steam_art(root: &Path, appid: &str, names: &[&str]) -> Option<String> {
    let cache = root.join("appcache").join("librarycache");
    for name in names {
        let flat = cache.join(format!("{appid}_{name}"));
        if flat.is_file() {
            return Some(flat.to_string_lossy().into_owned());
        }
        let dir = cache.join(appid);
        let direct = dir.join(name);
        if direct.is_file() {
            return Some(direct.to_string_lossy().into_owned());
        }
        if let Ok(rd) = fs::read_dir(&dir) {
            for e in rd.flatten() {
                let p = e.path().join(name);
                if p.is_file() {
                    return Some(p.to_string_lossy().into_owned());
                }
            }
        }
    }
    None
}

const COVER_NAMES: &[&str] = &["library_600x900_2x.jpg", "library_600x900.jpg"];
const HERO_NAMES: &[&str] = &["library_hero.jpg", "header.jpg"];

fn steam_game(root: Option<&Path>, appid: &str, name: String) -> Found {
    Found {
        name,
        path: format!("steam://rungameid/{appid}"),
        kind: "game",
        source: "steam",
        cover: root.and_then(|r| steam_art(r, appid, COVER_NAMES)),
        hero: root.and_then(|r| steam_art(r, appid, HERO_NAMES)),
        suggested: true,
    }
}

fn scan_steam(root: &Path, out: &mut Vec<Found>) {
    for lib in steam_libraries(root) {
        let Ok(rd) = fs::read_dir(lib.join("steamapps")) else { continue };
        for e in rd.flatten() {
            let fname = e.file_name().to_string_lossy().to_lowercase();
            if !(fname.starts_with("appmanifest_") && fname.ends_with(".acf")) {
                continue;
            }
            let Ok(text) = fs::read_to_string(e.path()) else { continue };
            let pairs = vdf_pairs(&text);
            let (Some(appid), Some(name)) = (vdf_get(&pairs, "appid"), vdf_get(&pairs, "name")) else { continue };
            let lname = name.to_lowercase();
            if STEAM_SKIP_IDS.contains(&appid) || STEAM_SKIP_WORDS.iter().any(|w| lname.contains(w)) {
                continue;
            }
            out.push(steam_game(Some(root), appid, name.to_string()));
        }
    }
}

/* ---------- Epic Games ---------- */

fn scan_epic(dir: &Path, out: &mut Vec<Found>) {
    let Ok(rd) = fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        if e.path().extension().and_then(|x| x.to_str()).map(|x| x.eq_ignore_ascii_case("item")) != Some(true) {
            continue;
        }
        let Ok(text) = fs::read_to_string(e.path()) else { continue };
        let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) else { continue };
        let s = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
        if v.get("bIsIncompleteInstall").and_then(|x| x.as_bool()) == Some(true) {
            continue;
        }
        // bỏ DLC (có game chính khác) và thứ không phải game (Unreal Engine…)
        let app = s("AppName");
        let main = s("MainGameAppName");
        if !main.is_empty() && main != app {
            continue;
        }
        if let Some(cats) = v.get("AppCategories").and_then(|x| x.as_array()) {
            if !cats.iter().any(|c| c.as_str() == Some("games")) {
                continue;
            }
        }
        let name = s("DisplayName");
        if name.is_empty() {
            continue;
        }
        let (ns, id) = (s("CatalogNamespace"), s("CatalogItemId"));
        let path = if !ns.is_empty() && !id.is_empty() && !app.is_empty() {
            format!("com.epicgames.launcher://apps/{ns}%3A{id}%3A{app}?action=launch&silent=true")
        } else {
            let exe = Path::new(&s("InstallLocation")).join(s("LaunchExecutable"));
            if !exe.is_file() {
                continue;
            }
            exe.to_string_lossy().into_owned()
        };
        out.push(Found { name, path, kind: "game", source: "epic", cover: None, hero: None, suggested: true });
    }
}

/* ---------- Shortcut trong Start Menu / Desktop ---------- */

const SKIP_DIRS: &[&str] = &[
    "windows tools", "administrative tools", "accessibility", "accessories", "system tools", "startup",
    "windows powershell", "maintenance", "windows accessories", "windows administrative tools",
    "windows ease of access", "windows system",
];

const JUNK: &[&str] = &[
    "uninstall", "gỡ cài", "gỡ bỏ", "remove", "readme", "read me", "help", "manual", "documentation", "website",
    "web site", "support", "license", "release notes", "changelog", "what's new", "safe mode", "crash", "report",
    "feedback", "debug", "repair", "updater", "check for update", "setup", "installer", "migration", "eula", "faq",
    "privacy", "homepage", "tutorial", "on the web",
];

const GAME_WORDS: &[&str] = &[
    "valorant", "league of legends", "liên minh", "teamfight tactics", "legends of runeterra", "overwatch", "diablo",
    "hearthstone", "starcraft", "world of warcraft", "call of duty", "minecraft", "roblox", "genshin", "honkai",
    "zenless", "wuthering", "fortnite", "apex legends", "pubg", "dota", "counter-strike", "grand theft auto", "gta",
    "forza", "ea sports", "fifa", "fc online", "fc 2", "lost ark", "elden ring", "cyberpunk", "witcher",
    "rainbow six", "naraka", "delta force", "marvel rivals", "the finals", "rocket league", "battlefield",
    "assassin's creed", "far cry", "need for speed", "euro truck", "osu!", "warframe", "destiny", "palworld",
    "black myth", "monster hunter", "street fighter", "tekken", "mortal kombat", "red dead",
];

const LAUNCHER_WORDS: &[&str] = &["riot client", "battle.net", "ea app", "origin", "ubisoft connect", "uplay", "rockstar games launcher", "garena", "epic games launcher", "steam", "xbox"];

const TOOL_WORDS: &[&str] = &[
    "nvidia", "geforce", "amd software", "radeon", "logitech", "g hub", "lghub", "razer", "synapse", "steelseries",
    "corsair", "icue", "afterburner", "rivatuner", "hwinfo", "cpu-z", "gpu-z", "hwmonitor", "wooting", "armoury",
    "rog ", "msi center", "dragon center", "aura", "nzxt", "glorious", "hyperx", "ngenuity", "roccat", "swarm",
    "zowie", "pulsar", "lamzu", "vgn", "attack shark", "rapoo", "dareu", "e-dra", "akko", "keychron",
    "mouse", "keyboard", "chuột", "bàn phím", "process lasso", "intel graphics", "control panel",
];

const SUGGESTED_APPS: &[&str] = &["discord", "obs", "streamlabs", "spotify", "zalo", "telegram"];

fn has_word(name: &str, words: &[&str]) -> bool {
    words.iter().any(|w| name.contains(w))
}

fn classify(name: &str) -> (&'static str, bool) {
    let n = format!("{} ", name.to_lowercase());
    if has_word(&n, GAME_WORDS) {
        ("game", true)
    } else if has_word(&n, TOOL_WORDS) {
        ("tool", true)
    } else if has_word(&n, LAUNCHER_WORDS) {
        ("app", false)
    } else {
        ("app", has_word(&n, SUGGESTED_APPS))
    }
}

fn url_target(path: &Path) -> Option<String> {
    let text = fs::read_to_string(path).ok()?;
    text.lines().find_map(|l| l.trim().strip_prefix("URL=").map(|u| u.trim().to_string()))
}

fn walk_shortcuts(dir: &Path, depth: usize, steam_root: Option<&Path>, out: &mut Vec<Found>) {
    let Ok(rd) = fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let path = e.path();
        let name = path.file_stem().map(|s| s.to_string_lossy().trim().to_string()).unwrap_or_default();
        if path.is_dir() {
            if depth < 4 && !SKIP_DIRS.contains(&name.to_lowercase().as_str()) {
                walk_shortcuts(&path, depth + 1, steam_root, out);
            }
            continue;
        }
        let ext = path.extension().and_then(|x| x.to_str()).map(|x| x.to_ascii_lowercase()).unwrap_or_default();
        if name.is_empty() || has_word(&name.to_lowercase(), JUNK) {
            continue;
        }
        match ext.as_str() {
            "url" => {
                // shortcut game Steam/Epic ngoài Desktop; link trang web thì bỏ qua
                let Some(url) = url_target(&path) else { continue };
                if let Some(appid) = url.strip_prefix("steam://rungameid/") {
                    let appid: String = appid.chars().take_while(|c| c.is_ascii_digit()).collect();
                    if !appid.is_empty() {
                        out.push(steam_game(steam_root, &appid, name));
                    }
                } else if url.starts_with("com.epicgames.launcher://") {
                    out.push(Found { name, path: url, kind: "game", source: "epic", cover: None, hero: None, suggested: true });
                }
            }
            "lnk" => {
                let (kind, suggested) = classify(&name);
                out.push(Found {
                    name,
                    path: path.to_string_lossy().into_owned(),
                    kind,
                    source: "shortcut",
                    cover: None,
                    hero: None,
                    suggested,
                });
            }
            _ => {}
        }
    }
}

/* ---------- Gộp kết quả ---------- */

fn name_key(name: &str) -> String {
    name.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect()
}

pub fn scan(roots: &Roots) -> Vec<Found> {
    let steam_root = roots.steam.iter().find(|p| p.join("steamapps").is_dir()).cloned();
    let mut found = Vec::new();
    if let Some(root) = &steam_root {
        scan_steam(root, &mut found);
    }
    for dir in &roots.epic_manifests {
        scan_epic(dir, &mut found);
    }
    for dir in &roots.shortcut_dirs {
        walk_shortcuts(dir, 0, steam_root.as_deref(), &mut found);
    }
    // trùng tên thì giữ mục tìm thấy trước (Steam/Epic có ảnh bìa, đáng tin hơn shortcut)
    let mut seen = HashSet::new();
    found.retain(|f| {
        let k = name_key(&f.name);
        !k.is_empty() && seen.insert(k)
    });
    let rank = |k: &str| match k {
        "game" => 0,
        "tool" => 1,
        _ => 2,
    };
    found.sort_by(|a, b| rank(a.kind).cmp(&rank(b.kind)).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(p: &Path, text: &str) {
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, text).unwrap();
    }

    #[test]
    fn scans_steam_epic_and_shortcuts() {
        let tmp = std::env::temp_dir().join(format!("cockpit-scan-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let steam = tmp.join("Steam");
        let lib2 = tmp.join("SteamLibrary");
        let lib2_vdf = lib2.to_string_lossy().replace('\\', "\\\\");
        write(
            &steam.join("steamapps/libraryfolders.vdf"),
            &format!("\"libraryfolders\"\n{{\n\t\"0\"\n\t{{\n\t\t\"path\"\t\t\"{}\"\n\t}}\n\t\"1\"\n\t{{\n\t\t\"path\"\t\t\"{lib2_vdf}\"\n\t}}\n}}\n", steam.to_string_lossy().replace('\\', "\\\\")),
        );
        write(&steam.join("steamapps/appmanifest_730.acf"), "\"AppState\"\n{\n\t\"appid\"\t\t\"730\"\n\t\"name\"\t\t\"Counter-Strike 2\"\n}\n");
        write(&steam.join("steamapps/appmanifest_228980.acf"), "\"AppState\"\n{\n\t\"appid\"\t\t\"228980\"\n\t\"name\"\t\t\"Steamworks Common Redistributables\"\n}\n");
        write(&lib2.join("steamapps/appmanifest_271590.acf"), "\"AppState\"\n{\n\t\"appid\"\t\t\"271590\"\n\t\"name\"\t\t\"Grand Theft Auto V\"\n}\n");
        write(&steam.join("appcache/librarycache/730/abc123/library_600x900.jpg"), "x");
        write(&steam.join("appcache/librarycache/730/library_hero.jpg"), "x");
        write(&steam.join("appcache/librarycache/271590_library_600x900.jpg"), "x");

        let epic = tmp.join("Manifests");
        write(&epic.join("a.item"), r#"{"DisplayName":"Rocket League","AppName":"Sugar","CatalogNamespace":"9773","CatalogItemId":"c8e","AppCategories":["public","games"]}"#);
        write(&epic.join("b.item"), r#"{"DisplayName":"Unreal Engine","AppName":"UE_5","CatalogNamespace":"ue","CatalogItemId":"x","AppCategories":["engines"]}"#);
        write(&epic.join("c.item"), r#"{"DisplayName":"Half done","AppName":"H","CatalogNamespace":"n","CatalogItemId":"i","bIsIncompleteInstall":true}"#);

        let menu = tmp.join("Start Menu");
        write(&menu.join("Riot Games/VALORANT.lnk"), "");
        write(&menu.join("Riot Games/Uninstall VALORANT.lnk"), "");
        write(&menu.join("Logitech/Logitech G HUB.lnk"), "");
        write(&menu.join("Discord Inc/Discord.lnk"), "");
        write(&menu.join("Notepad++.lnk"), "");
        write(&menu.join("Windows Tools/Command Prompt.lnk"), "");
        let desk = tmp.join("Desktop");
        write(&desk.join("Counter-Strike 2.url"), "[InternetShortcut]\nURL=steam://rungameid/730\n");
        write(&desk.join("Hollow Knight.url"), "[InternetShortcut]\nURL=steam://rungameid/367520\nIconFile=x\n");
        write(&desk.join("Some Website.url"), "[InternetShortcut]\nURL=https://example.com\n");

        let r = scan(&Roots { steam: vec![tmp.join("nope"), steam.clone()], epic_manifests: vec![epic], shortcut_dirs: vec![menu, desk] });
        let names: Vec<&str> = r.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(
            names,
            ["Counter-Strike 2", "Grand Theft Auto V", "Hollow Knight", "Rocket League", "VALORANT", "Logitech G HUB", "Discord", "Notepad++"]
        );
        let cs = &r[0];
        assert_eq!(cs.path, "steam://rungameid/730");
        assert_eq!(cs.source, "steam");
        assert!(cs.cover.as_deref().unwrap().ends_with("library_600x900.jpg"));
        assert!(cs.hero.as_deref().unwrap().ends_with("library_hero.jpg"));
        assert!(r[1].cover.is_some() && r[1].hero.is_none());
        assert_eq!(r[3].path, "com.epicgames.launcher://apps/9773%3Ac8e%3ASugar?action=launch&silent=true");
        let g = r.iter().find(|f| f.name == "Logitech G HUB").unwrap();
        assert_eq!((g.kind, g.suggested), ("tool", true));
        let d = r.iter().find(|f| f.name == "Discord").unwrap();
        assert_eq!((d.kind, d.suggested), ("app", true));
        let n = r.iter().find(|f| f.name == "Notepad++").unwrap();
        assert_eq!((n.kind, n.suggested), ("app", false));
        let _ = fs::remove_dir_all(&tmp);
    }
}
