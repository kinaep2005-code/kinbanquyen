import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isAppHidden, onAppHidden } from "./lib/appHidden";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { TitleBar } from "./components/TitleBar";
import { TopBar } from "./components/TopBar";
import { InfoPanel } from "./components/InfoPanel";
import { MiniPlayer } from "./components/MiniPlayer";
import { ItemDialog } from "./components/ItemDialog";
import { SettingsDrawer } from "./components/SettingsDrawer";
import { CarPicker } from "./components/CarPicker";
import { ScanDialog } from "./components/ScanDialog";
import { MusicPanel } from "./components/MusicPanel";
import { AccountsPanel } from "./components/AccountsPanel";
import { PrepPanel } from "./components/PrepPanel";
import { PrepRunner } from "./components/PrepRunner";
import { RiotChoice } from "./components/RiotChoice";
import { useMusic } from "./music/useMusic";
import { useAccounts } from "./library/useAccounts";
import { carSound, sfx, unlockAudio } from "./lib/sfx";
import { Showroom, type Entry } from "./showroom/Showroom";
import { useLibrary, newId } from "./library/useLibrary";
import { pickCarFor, useGarage } from "./library/useGarage";
import { isRiotGame, type Category, type FoundItem, type GarageCar, type ItemType, type LibraryItem, type RiotAccount } from "./library/types";
import { useUpdater } from "./lib/useUpdater";
import { useAutostart } from "./lib/useAutostart";
import { useSystemStats } from "./lib/useSystemStats";
import { isTauri } from "./lib/env";
import { load, save } from "./lib/storage";

/** Gợn sóng tại chỗ bấm cho các nút, tab, dòng trong danh sách. */
const RIPPLE = ".btn, .icon-btn, .ghost-btn, .play-btn, .mini-btn, .tab, .menu button, .track-main, .garage-row, .scan-main, .prep-chip, .acc-pick";
function ripple(e: PointerEvent) {
  if (e.button !== 0) return;
  const el = (e.target as HTMLElement).closest<HTMLElement>(RIPPLE);
  if (!el || (el as HTMLButtonElement).disabled) return;
  const r = el.getBoundingClientRect();
  const d = Math.max(r.width, r.height) * 2.2;
  const s = document.createElement("span");
  s.className = "ripple";
  s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
  el.appendChild(s);
  s.addEventListener("animationend", () => s.remove());
  window.setTimeout(() => s.remove(), 900);
}

/**
 * Chỉ vẽ 3D liên tục khi cửa sổ đang hiện và đang được dùng (focus hoặc có chuột).
 * `keep`: vẫn vẽ đủ tốc độ dù không focus (màn mở đầu — app tự mở cùng Windows / bấm sang chỗ khác lúc đang tải
 * thì màn mở đầu vẫn chạy, không đứng hình).
 */
function useActive(keep: boolean) {
  const [active, setActive] = useState(true);
  const keepRef = useRef(keep);
  keepRef.current = keep;
  const updRef = useRef<() => void>(() => {});
  useEffect(() => updRef.current(), [keep]);
  useEffect(() => {
    let hovered = false;
    // Ngoài app (xem trên trình duyệt) thì luôn vẽ để dễ chỉnh giao diện
    const upd = () => setActive(!isAppHidden() && document.visibilityState === "visible" && (!isTauri || keepRef.current || document.hasFocus() || hovered));
    updRef.current = upd;
    // bấm X ẩn xuống khay: chuột không kịp "rời" cửa sổ nên phải tự bỏ trạng thái đang trỏ chuột
    const offHidden = onAppHidden((h) => { if (h) hovered = false; upd(); });
    const enter = () => { hovered = true; upd(); };
    const leave = () => { hovered = false; upd(); };
    window.addEventListener("focus", upd);
    window.addEventListener("blur", upd);
    document.addEventListener("visibilitychange", upd);
    document.documentElement.addEventListener("mouseenter", enter);
    document.documentElement.addEventListener("mouseleave", leave);
    upd();
    return () => {
      window.removeEventListener("focus", upd);
      window.removeEventListener("blur", upd);
      document.removeEventListener("visibilitychange", upd);
      document.documentElement.removeEventListener("mouseenter", enter);
      document.documentElement.removeEventListener("mouseleave", leave);
      offHidden();
    };
  }, []);
  return active;
}

export default function App() {
  const updater = useUpdater();
  const autostart = useAutostart();
  const stats = useSystemStats(2000);
  const lib = useLibrary();
  const garage = useGarage();

  const [category, setCategory] = useState<Category>(() => load<Category>("cockpit.category", "all"));
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string>("");
  const [dialog, setDialog] = useState<{ open: boolean; editing: LibraryItem | null }>({ open: false, editing: null });
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** bảng bên phải đang mở (chỉ một bảng một lúc) */
  const [panel, setPanel] = useState<null | "cars" | "music" | "accounts" | "prep">(null);
  const [running, setRunning] = useState<LibraryItem | null>(null);
  const pickerOpen = panel === "cars";
  const closePanel = useCallback(() => setPanel(null), []);
  const [scanOpen, setScanOpen] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const notify = useCallback((m: string) => {
    setToast(m);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);
  const music = useMusic(notify);
  const accounts = useAccounts();

  // Thứ tự xe: mục mở gần đây đứng trước, nhưng chốt theo lúc mở app. Bấm CHƠI chỉ ghi lại giờ chơi,
  // xe vẫn đứng yên tại chỗ (lần mở app sau mới xếp lại), không nhảy lên đầu hàng giữa màn khởi động.
  const orderSnap = useRef<Map<string, number> | null>(null);
  const filtered = useMemo(() => {
    if (!lib.ready) return [];
    const snap = (orderSnap.current ??= new Map(lib.items.map((it) => [it.id, it.lastLaunched ?? 0])));
    for (const it of lib.items) if (!snap.has(it.id)) snap.set(it.id, it.lastLaunched ?? 0);
    const q = query.trim().toLowerCase();
    return lib.items
      .filter((it) => (category === "all" || it.type === category) && (!q || it.name.toLowerCase().includes(q)))
      .sort((a, b) => snap.get(b.id)! - snap.get(a.id)! || a.addedAt - b.addedAt);
  }, [lib.items, lib.ready, category, query]);

  const ready = lib.ready && garage.ready;
  const entries: Entry[] = useMemo(() => (ready ? [...filtered, "add"] : []), [filtered, ready]);
  const carsById = useMemo(() => Object.fromEntries(garage.cars.map((c) => [c.id, c])), [garage.cars]);
  const carUsage = useMemo(() => {
    const u: Record<string, number> = {};
    lib.items.forEach((it) => it.car && (u[it.car] = (u[it.car] ?? 0) + 1));
    return u;
  }, [lib.items]);
  // chưa chọn gì (mới mở app) thì chọn Valorant: xe đứng bục giữa, camera và dàn đèn trần hướng vào đó trước
  const found = entries.findIndex((e) => (e === "add" ? "add" : e.id) === selectedId);
  const selIndex = found >= 0 ? found : Math.max(0, entries.findIndex((e) => e !== "add" && /valorant/i.test(e.name)));
  const selEntry = entries[selIndex];
  const selItem = selEntry && selEntry !== "add" ? selEntry : null;

  const counts = useMemo(() => {
    const c: Record<Category, number> = { all: lib.items.length, game: 0, app: 0, tool: 0 };
    lib.items.forEach((it) => c[it.type]++);
    return c;
  }, [lib.items]);

  const selectIndex = useCallback(
    (i: number) => {
      const e = entries[Math.min(entries.length - 1, Math.max(0, i))];
      if (e) setSelectedId(e === "add" ? "add" : e.id);
    },
    [entries],
  );

  const openAdd = useCallback(() => setDialog({ open: true, editing: null }), []);
  // xe gợi ý cho mục sắp thêm: chọn lại mỗi lần mở hộp thoại
  const suggestedCar = useMemo(
    () => (dialog.open && !dialog.editing ? pickCarFor(garage.cars, lib.items) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dialog.open, dialog.editing],
  );

  // màn khởi động khi bấm CHƠI: đèn xe bật, camera sà vào đầu xe, viền phim đen
  const [launch, setLaunch] = useState<{ id: string; name: string; at: number; ms: number } | null>(null);

  // Intro khi mở app (bay từ mây vào gara tối, đèn rọi lên xe). Bấm chuột / phím bất kỳ để bỏ qua.
  const [intro, setIntro] = useState(() => load<boolean>("cockpit.intro", true));
  const active = useActive(intro);
  const [introAt, setIntroAt] = useState<number | null>(null);
  // tiến độ tải trong lúc bay trên mây (null = chưa bắt đầu)
  const [introProg, setIntroProg] = useState<{ p: number; label: string } | null>(null);
  const onIntroProgress = useCallback((p: number, label: string) => setIntroProg({ p, label }), []);
  const endIntro = useCallback(() => {
    setIntro(false);
    setIntroAt(null);
    setIntroProg(null);
  }, []);
  useEffect(() => {
    if (!intro) return;
    // nuốt luôn cú bấm dùng để bỏ qua, không để nó chọn xe / bấm nút phía dưới
    const swallow = (e: Event) => {
      e.stopPropagation();
      e.preventDefault();
    };
    const skip = (e: Event) => {
      swallow(e);
      ["pointerup", "click"].forEach((t) => window.addEventListener(t, swallow, { capture: true, once: true }));
      window.setTimeout(() => ["pointerup", "click"].forEach((t) => window.removeEventListener(t, swallow, { capture: true })), 500);
      endIntro();
    };
    const onKey = (e: KeyboardEvent) => {
      if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
      skip(e);
    };
    window.addEventListener("pointerdown", skip, { capture: true });
    window.addEventListener("keydown", onKey, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", skip, { capture: true });
      window.removeEventListener("keydown", onKey, { capture: true });
    };
  }, [intro, endIntro]);
  const launchTimer = useRef<number | undefined>(undefined);
  /**
   * Nổ máy + màn khởi động + mở chương trình. Game Riot có chọn tài khoản:
   * - "wait": Riot Client chưa chạy → mở game (shortcut tự mở Riot Client), đợi cửa sổ đăng nhập rồi điền TK
   * - "now": Riot Client đang ở màn đăng nhập → điền TK trước rồi mới mở game
   */
  const runLaunch = useCallback(
    async (item: LibraryItem, riot?: { acc: RiotAccount; mode: "wait" | "now" }) => {
      const ms = sfx.engine(item.car ? carSound(carsById[item.car], "start") : null) || 3200;
      window.clearTimeout(launchTimer.current);
      setSelectedId(item.id);
      setLaunch({ id: item.id, name: item.name, at: performance.now(), ms });
      launchTimer.current = window.setTimeout(() => setLaunch(null), ms + 250);
      const animDone = new Promise((r) => window.setTimeout(r, Math.max(600, ms - 300)));
      try {
        if (riot?.mode === "now") {
          notify(`Đang đăng nhập ${riot.acc.label}… đừng bấm chuột hay gõ phím vài giây`);
          await accounts.signIn(riot.acc);
        }
        await lib.launch(item); // màn khởi động đã hiện tên game, không cần thông báo thêm
        if (riot?.mode === "wait") {
          notify(`Đợi Riot Client để đăng nhập ${riot.acc.label}… đừng bấm chuột hay gõ phím`);
          try {
            await accounts.signIn(riot.acc, { launch: false });
            notify(`Đã đăng nhập ${riot.acc.label}`);
          } catch (e) {
            notify(`Không tự đăng nhập được: ${e}`);
            return; // để cửa sổ app mở cho bạn đọc lỗi
          }
        }
        await animDone;
        if (isTauri && item.type === "game") getCurrentWindow().minimize();
      } catch (e) {
        window.clearTimeout(launchTimer.current);
        setLaunch(null);
        sfx.error();
        notify(`Không mở được ${item.name}: ${e}`);
      }
    },
    [lib, notify, accounts, carsById],
  );
  const [riotAsk, setRiotAsk] = useState<{ item: LibraryItem; acc: RiotAccount } | null>(null);
  const startItem = useCallback(
    async (item: LibraryItem) => {
      const acc = isTauri && isRiotGame(item) && item.account ? accounts.accounts.find((a) => a.id === item.account) : undefined;
      if (!acc) return runLaunch(item);
      // Riot Client đang chạy thì không biết đã đăng nhập chưa → hỏi; chưa chạy thì tự điền khi nó hiện ra
      const running = await accounts.clientRunning().catch(() => false);
      if (running) setRiotAsk({ item, acc });
      else runLaunch(item, { acc, mode: "wait" });
    },
    [accounts, runLaunch],
  );
  // có bước "Trước khi chơi" thì chạy các bước đó trước, xong mới nổ máy và mở game
  const launchItem = useCallback(
    (item: LibraryItem) => {
      if (item.prep?.length) {
        setPanel(null);
        setRunning(item);
      } else startItem(item);
    },
    [startItem],
  );

  const activate = useCallback(
    (i: number) => {
      const e = entries[i];
      if (!e) return;
      if (e === "add") openAdd();
      else launchItem(e);
    },
    [entries, openAdd, launchItem],
  );

  const submitDialog = async (data: { name: string; path: string; type: ItemType; color?: string; car?: string }) => {
    if (dialog.editing) {
      await lib.update(dialog.editing.id, data);
    } else {
      const item: LibraryItem = { id: newId(), addedAt: Date.now(), ...data };
      await lib.add(item);
      if (category !== "all" && category !== item.type) setCategory("all");
      setQuery("");
      setSelectedId(item.id);
      sfx.chime();
      notify(`Đã thêm ${item.name}`);
    }
    setDialog({ open: false, editing: null });
  };

  const changeCover = async (item: LibraryItem) => {
    if (!isTauri) return notify("Đổi ảnh bìa chỉ dùng được trong app");
    const p = await open({
      multiple: false,
      title: "Chọn ảnh bìa (đẹp nhất là ảnh dọc tỉ lệ 2:3)",
      filters: [{ name: "Ảnh", extensions: ["png", "jpg", "jpeg", "webp"] }],
    });
    if (typeof p !== "string") return;
    try {
      const dest = await invoke<string>("save_asset", { kind: "covers", id: item.id, src: p });
      await lib.update(item.id, { cover: dest });
    } catch (e) {
      notify(`Không đổi được ảnh bìa: ${e}`);
    }
  };

  /** Nhập một hoặc nhiều mẫu xe vào gara; xe đầu tiên gắn luôn cho mục đang chọn. */
  const importCars = async () => {
    if (!isTauri) return notify("Nhập mẫu xe chỉ dùng được trong app");
    const picked = await open({
      multiple: true,
      title: "Chọn mẫu xe 3D (.glb hoặc .zip tải từ Sketchfab), chọn được nhiều file",
      filters: [{ name: "Mẫu xe 3D", extensions: ["glb", "zip"] }],
    });
    const paths = Array.isArray(picked) ? picked : typeof picked === "string" ? [picked] : [];
    if (!paths.length) return;
    notify(paths.length > 1 ? `Đang chép ${paths.length} mẫu xe…` : "Đang chép mẫu xe…");
    const { added, errors } = await garage.importFiles(paths);
    if (added.length && selItem) await lib.update(selItem.id, { car: added[0].id });
    if (added.length) sfx.chime();
    if (errors.length) notify(`Không nhập được ${errors.length} file: ${errors[0]}`);
    else notify(added.length > 1 ? `Đã thêm ${added.length} xe vào gara` : `Đã thêm ${added[0].name} vào gara`);
  };

  /** Nhập cả một thư mục xe: mọi file .glb/.zip và thư mục glTF bên trong (kể cả thư mục con). */
  const importCarFolder = async () => {
    if (!isTauri) return notify("Nhập mẫu xe chỉ dùng được trong app");
    const dir = await open({ directory: true, title: "Chọn thư mục chứa các mẫu xe 3D" });
    if (typeof dir !== "string") return;
    const paths = await invoke<string[]>("scan_model_dir", { dir });
    if (!paths.length) return notify("Thư mục này không có mẫu xe (.glb, .zip hoặc thư mục .gltf)");
    notify(`Đang chép ${paths.length} mẫu xe…`);
    const { added, errors } = await garage.importFiles(paths);
    if (added.length && selItem && !selItem.car) await lib.update(selItem.id, { car: added[0].id });
    if (added.length) sfx.chime();
    if (errors.length) notify(`Đã thêm ${added.length} xe, ${errors.length} lỗi: ${errors[0]}`);
    else notify(`Đã thêm ${added.length} xe vào gara`);
  };

  /** Thêm các mục chọn từ màn Quét máy: tự gắn xe, chép ảnh bìa/ảnh nền Steam vào AppData. */
  const addScanned = async (found: FoundItem[]) => {
    const now = Date.now();
    const running = [...lib.items];
    const copy = async (src: string | null | undefined, id: string) => {
      if (!src || !isTauri) return undefined;
      try {
        return await invoke<string>("save_asset", { kind: "covers", id, src });
      } catch {
        return undefined;
      }
    };
    const made: LibraryItem[] = [];
    for (const [i, f] of found.entries()) {
      const id = newId();
      const item: LibraryItem = {
        id, name: f.name, path: f.path, type: f.kind, addedAt: now + i,
        car: pickCarFor(garage.cars, running),
        cover: await copy(f.cover, id),
        hero: await copy(f.hero, `${id}-hero`),
      };
      running.push(item);
      made.push(item);
    }
    await lib.add(...made);
    setScanOpen(false);
    setCategory("all");
    setQuery("");
    if (made[0]) setSelectedId(made[0].id);
    sfx.chime();
    notify(`Đã thêm ${made.length} mục vào showroom`);
  };

  /** Tiếng riêng cho một xe: chép file vào AppData/sounds rồi phát thử. */
  const pickCarSound = async (car: GarageCar, kind: "start" | "rev") => {
    if (!isTauri) return notify("Chọn file âm thanh chỉ dùng được trong app");
    const p = await open({ multiple: false, directory: false, title: kind === "start" ? `Tiếng nổ máy cho ${car.name}` : `Tiếng rồ ga cho ${car.name}`,
      filters: [{ name: "Âm thanh", extensions: ["mp3", "m4a", "aac", "wav", "ogg", "opus", "flac", "webm"] }] });
    if (typeof p !== "string") return;
    try {
      const dest = await invoke<string>("save_asset", { kind: "sounds", id: `${car.id}-${kind}`, src: p });
      await garage.update(car.id, kind === "start" ? { startSound: dest } : { revSound: dest });
      window.setTimeout(() => (kind === "start" ? sfx.engine(dest) : sfx.rev(dest)), 300);
    } catch (e) {
      notify(`Không dùng được file này: ${e}`);
    }
  };
  const clearCarSound = async (car: GarageCar, kind: "start" | "rev") => {
    await garage.update(car.id, kind === "start" ? { startSound: undefined } : { revSound: undefined });
    if (isTauri) invoke("delete_asset", { kind: "sounds", id: `${car.id}-${kind}` }).catch(() => {});
  };

  const deleteCar = async (car: GarageCar) => {
    await lib.mapAll((it) => (it.car === car.id ? { ...it, car: undefined } : it));
    await garage.remove(car.id);
    sfx.thud();
    notify(`Đã xóa ${car.name} khỏi gara`);
  };

  useEffect(() => save("cockpit.category", category), [category]);

  // Lần đầu mở app với thư viện trống: tự mở màn Quét máy
  useEffect(() => {
    if (!ready || !isTauri || lib.items.length > 0 || load("cockpit.scanPrompted", false)) return;
    save("cockpit.scanPrompted", true);
    setScanOpen(true);
  }, [ready, lib.items.length]);
  useEffect(() => {
    if (!selItem && panel !== "music") setPanel(null);
  }, [selItem, panel]);

  // Âm thanh: mở khóa ở lần bấm đầu, tiếng bấm cho mọi nút, tiếng lướt khi đổi xe, tiếng mở bảng
  useEffect(() => {
    const down = (e: PointerEvent) => {
      unlockAudio();
      ripple(e);
      const el = (e.target as HTMLElement).closest("button, [role=tab], [role=menuitem], .swatch");
      if (el && !el.closest(".play-btn, [data-sfx=off]") && !(el as HTMLButtonElement).disabled) sfx.click();
    };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, []);
  const firstSel = useRef(true);
  useEffect(() => {
    if (firstSel.current) return void (firstSel.current = false);
    sfx.whoosh();
  }, [selIndex]);
  const anyOpen = !!panel || !!running || dialog.open || scanOpen || settingsOpen;
  useEffect(() => {
    if (anyOpen) sfx.open();
  }, [anyOpen, panel]);

  // ra khỏi gara (đi dạo W A S D, bay trên cao): ẩn bảng game, tắt phím chọn / mở game
  const [walking, setWalking] = useState(false);

  // Bàn phím: ← → chọn, Enter mở
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.defaultPrevented || walking || intro || running || launch || riotAsk || dialog.open || settingsOpen || scanOpen || panel === "accounts" || panel === "prep" || (!!panel && e.key === "Enter") || t.tagName === "INPUT" || t.tagName === "TEXTAREA") return;
      if (e.key === "ArrowRight") { e.preventDefault(); selectIndex(selIndex + 1); }
      if (e.key === "ArrowLeft") { e.preventDefault(); selectIndex(selIndex - 1); }
      if (e.key === "Home") selectIndex(0);
      if (e.key === "End") selectIndex(entries.length - 1);
      if (e.key === "Enter") activate(selIndex);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [walking, intro, running, launch, riotAsk, dialog.open, settingsOpen, scanOpen, panel, selIndex, selectIndex, activate, entries.length]);

  // Lăn chuột để xoay vòng trưng bày
  const lastWheel = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    if ((e.target as HTMLElement).closest(".topbar, .info, .player, .garage")) return;
    const now = performance.now();
    if (now - lastWheel.current < 130 || Math.abs(e.deltaY) < 4) return;
    lastWheel.current = now;
    selectIndex(selIndex + (e.deltaY > 0 ? 1 : -1));
  };

  return (
    <div className="app">
      <TitleBar update={updater.state} onInstall={updater.install} />

      <div className={`stage ${launch ? "is-launching" : ""} ${intro ? "is-intro" : ""}`} onWheel={launch || intro || walking ? undefined : onWheel}>
        <Showroom entries={entries} cars={carsById} selected={selIndex} onSelect={selectIndex} onActivate={activate} active={active}
          launch={launch && { id: launch.id, at: launch.at }} intro={intro} onIntroStart={setIntroAt} onIntroEnd={endIntro} onIntroProgress={onIntroProgress} onWalk={setWalking} />
        {intro && (
          <div className={`intro-overlay ${introAt !== null || (introProg && introProg.p >= 1) ? "is-started" : ""}`} aria-hidden>
            {!introProg && introAt === null && (
              <div className="intro-load">
                <div className="intro-load-label">Đang khởi động…</div>
                <div className="intro-load-bar"><i style={{ transform: "scaleX(0.04)" }} /></div>
              </div>
            )}
            {introProg && introProg.p < 1 && (
              <div className="intro-load">
                <div className="intro-load-label">{introProg.label}…</div>
                <div className="intro-load-bar"><i style={{ transform: `scaleX(${introProg.p})` }} /></div>
              </div>
            )}
            <div className="intro-skip">Bấm phím bất kỳ để bỏ qua</div>
          </div>
        )}
        <div className="vignette" />
        <div className="letterbox letterbox-top" aria-hidden />
        <div className="letterbox letterbox-bottom" aria-hidden />
        {launch && (
          <div className="launch-hud" key={launch.at} style={{ "--launch-ms": `${launch.ms}ms` } as React.CSSProperties} aria-live="polite">
            <div className="launch-eyebrow">Khởi động động cơ</div>
            <div className="launch-name">{launch.name}</div>
            <div className="launch-bar"><i /></div>
          </div>
        )}

        <TopBar category={category} counts={counts} onCategory={(c) => { setCategory(c); setSelectedId(""); }}
          query={query} onQuery={setQuery} stats={stats} onAdd={openAdd} onSettings={() => setSettingsOpen(true)} />

        {ready && !walking && (
          <InfoPanel item={selItem} position={`${selIndex + 1} / ${entries.length}`}
            onLaunch={() => selItem && launchItem(selItem)} onAdd={openAdd} onScan={() => setScanOpen(true)}
            onEdit={() => selItem && setDialog({ open: true, editing: selItem })}
            onCover={() => selItem && changeCover(selItem)}
            onCar={() => setPanel("cars")}
            riotAccounts={selItem && isRiotGame(selItem) ? accounts.accounts : null}
            onPickAccount={(account) => {
              if (!selItem) return;
              lib.update(selItem.id, { account });
              const a = accounts.accounts.find((x) => x.id === account);
              notify(a ? `Bấm CHƠI sẽ tự đăng nhập ${a.label}` : "Đã tắt tự đăng nhập");
            }}
            onAccounts={() => setPanel("accounts")}
            onPrep={() => setPanel("prep")}
            onReveal={() => selItem && lib.reveal(selItem).catch((e) => notify(`Không mở được thư mục: ${e}`))}
            onRemove={() => selItem && lib.remove(selItem.id).then(() => { sfx.thud(); notify(`Đã xóa ${selItem.name} khỏi thư viện`); })} />
        )}

        <div className="hint" key={walking ? "walk" : query && filtered.length === 0 ? "nf" : "hint"}>
          {walking
            ? "W A S D: đi · kéo chuột: nhìn quanh · giữ Space: bay lên · giữ Shift: hạ xuống · trỏ chuột vào xe: bật đèn · bấm vào xe: về lại xe và bảng game · Esc: về gara"
            : query && filtered.length === 0
            ? `Không tìm thấy “${query}”`
            : "Kéo chuột: xoay camera · chuột phải: dời · lăn chuột: gần xa · W A S D: đi dạo quanh biệt thự · giữ Space: bay lên · bấm xe: tới xe đó · Esc: toàn cảnh · nháy đúp / Enter: mở"}
        </div>

        <MiniPlayer music={music} onOpen={() => setPanel(panel === "music" ? null : "music")} />
      </div>

      <MusicPanel open={panel === "music"} music={music} onClose={closePanel} />
      <PrepPanel item={panel === "prep" ? selItem : null} onClose={closePanel} notify={notify}
        onChange={(prep) => selItem && lib.update(selItem.id, { prep: prep.length ? prep : undefined })} />
      <PrepRunner item={running} openTarget={lib.openTarget}
        onCancel={() => setRunning(null)}
        onDone={(item) => { setRunning(null); startItem(item); }} />
      <RiotChoice ask={riotAsk} onCancel={() => setRiotAsk(null)}
        onPlay={() => { const a = riotAsk; setRiotAsk(null); if (a) runLaunch(a.item); }}
        onSignIn={() => { const a = riotAsk; setRiotAsk(null); if (a) runLaunch(a.item, { acc: a.acc, mode: "now" }); }} />
      <AccountsPanel open={panel === "accounts"} api={accounts} onClose={closePanel} notify={notify} />
      <CarPicker item={pickerOpen ? selItem : null} cars={garage.cars} usage={carUsage}
        onClose={closePanel}
        onPick={(car) => selItem && lib.update(selItem.id, { car })}
        onImport={importCars}
        onImportFolder={importCarFolder}
        onFlip={(c) => garage.update(c.id, { flip: !c.flip })}
        onDelete={deleteCar}
        onPickSound={pickCarSound}
        onClearSound={clearCarSound}
        onSetBuiltin={(c, builtin) => {
          garage.update(c.id, { builtin });
          window.setTimeout(() => sfx.engine(carSound({ ...c, builtin }, "start")), 150); // nghe thử luôn
        }}
        onTestSound={(c, kind) => (kind === "start" ? sfx.engine(carSound(c, "start")) : sfx.rev(carSound(c, "rev")))} />
      <ScanDialog open={scanOpen} existing={lib.items} onClose={() => setScanOpen(false)} onAdd={addScanned} />
      <ItemDialog open={dialog.open} editing={dialog.editing} cars={garage.cars} suggestedCar={suggestedCar}
        onScan={() => { setDialog({ open: false, editing: null }); setScanOpen(true); }}
        onClose={() => setDialog({ open: false, editing: null })} onSubmit={submitDialog} />
      <SettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} autostart={autostart} updater={updater} />
      <div className={`toast ${toast ? "is-show" : ""}`} role="status">{toast}</div>
    </div>
  );
}
