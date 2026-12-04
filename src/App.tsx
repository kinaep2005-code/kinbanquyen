import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { TitleBar } from "./components/TitleBar";
import { TopBar } from "./components/TopBar";
import { InfoPanel } from "./components/InfoPanel";
import { MiniPlayer } from "./components/MiniPlayer";
import { ItemDialog } from "./components/ItemDialog";
import { SettingsDrawer } from "./components/SettingsDrawer";
import { Showroom, type Entry } from "./showroom/Showroom";
import { useLibrary, newId } from "./library/useLibrary";
import type { Category, ItemType, LibraryItem } from "./library/types";
import { useUpdater } from "./lib/useUpdater";
import { useAutostart } from "./lib/useAutostart";
import { useSystemStats } from "./lib/useSystemStats";
import { isTauri } from "./lib/env";
import { load, save } from "./lib/storage";

/** Chỉ vẽ 3D liên tục khi cửa sổ đang hiện và đang được dùng (focus hoặc có chuột). */
function useActive() {
  const [active, setActive] = useState(true);
  useEffect(() => {
    let hovered = false;
    // Ngoài app (xem trên trình duyệt) thì luôn vẽ để dễ chỉnh giao diện
    const upd = () => setActive(document.visibilityState === "visible" && (!isTauri || document.hasFocus() || hovered));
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
    };
  }, []);
  return active;
}

export default function App() {
  const updater = useUpdater();
  const autostart = useAutostart();
  const stats = useSystemStats(2000);
  const lib = useLibrary();
  const active = useActive();

  const [category, setCategory] = useState<Category>(() => load<Category>("cockpit.category", "all"));
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string>("");
  const [dialog, setDialog] = useState<{ open: boolean; editing: LibraryItem | null }>({ open: false, editing: null });
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const notify = useCallback((m: string) => {
    setToast(m);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  // Lọc theo danh mục + tìm kiếm; mục mở gần đây đứng trước
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return lib.items
      .filter((it) => (category === "all" || it.type === category) && (!q || it.name.toLowerCase().includes(q)))
      .sort((a, b) => (b.lastLaunched ?? 0) - (a.lastLaunched ?? 0) || a.addedAt - b.addedAt);
  }, [lib.items, category, query]);

  const entries: Entry[] = useMemo(() => (lib.ready ? [...filtered, "add"] : []), [filtered, lib.ready]);
  const selIndex = Math.max(0, entries.findIndex((e) => (e === "add" ? "add" : e.id) === selectedId));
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

  const launchItem = useCallback(
    async (item: LibraryItem) => {
      try {
        await lib.launch(item);
        notify(`Đang mở ${item.name}…`);
        if (isTauri && item.type === "game") await getCurrentWindow().minimize();
      } catch (e) {
        notify(`Không mở được ${item.name}: ${e}`);
      }
    },
    [lib, notify],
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

  const submitDialog = async (data: { name: string; path: string; type: ItemType; color?: string }) => {
    if (dialog.editing) {
      await lib.update(dialog.editing.id, data);
    } else {
      const item: LibraryItem = { id: newId(), addedAt: Date.now(), ...data };
      await lib.add(item);
      if (category !== "all" && category !== item.type) setCategory("all");
      setQuery("");
      setSelectedId(item.id);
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

  const changeModel = async (item: LibraryItem) => {
    if (!isTauri) return notify("Nhập mẫu xe chỉ dùng được trong app");
    const p = await open({
      multiple: false,
      title: "Chọn mẫu xe 3D (.glb hoặc .zip tải từ Sketchfab)",
      filters: [{ name: "Mẫu xe 3D", extensions: ["glb", "zip"] }],
    });
    if (typeof p !== "string") return;
    try {
      notify("Đang chép mẫu xe…");
      const dest = await invoke<string>("save_asset", { kind: "models", id: item.id, src: p });
      await lib.update(item.id, { model: dest, modelFlip: false });
      notify(`Đã gắn mẫu xe cho ${item.name}`);
    } catch (e) {
      notify(`Không nhập được mẫu xe: ${e}`);
    }
  };

  useEffect(() => save("cockpit.category", category), [category]);

  // Bàn phím: ← → chọn, Enter mở
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (dialog.open || settingsOpen || t.tagName === "INPUT" || t.tagName === "TEXTAREA") return;
      if (e.key === "ArrowRight") { e.preventDefault(); selectIndex(selIndex + 1); }
      if (e.key === "ArrowLeft") { e.preventDefault(); selectIndex(selIndex - 1); }
      if (e.key === "Home") selectIndex(0);
      if (e.key === "End") selectIndex(entries.length - 1);
      if (e.key === "Enter") activate(selIndex);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog.open, settingsOpen, selIndex, selectIndex, activate, entries.length]);

  // Lăn chuột để xoay vòng trưng bày
  const lastWheel = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    if ((e.target as HTMLElement).closest(".topbar, .info, .player")) return;
    const now = performance.now();
    if (now - lastWheel.current < 130 || Math.abs(e.deltaY) < 4) return;
    lastWheel.current = now;
    selectIndex(selIndex + (e.deltaY > 0 ? 1 : -1));
  };

  return (
    <div className="app">
      <TitleBar update={updater.state} onInstall={updater.install} />

      <div className="stage" onWheel={onWheel}>
        <Showroom entries={entries} selected={selIndex} onSelect={selectIndex} onActivate={activate} active={active} />
        <div className="vignette" />

        <TopBar category={category} counts={counts} onCategory={(c) => { setCategory(c); setSelectedId(""); }}
          query={query} onQuery={setQuery} stats={stats} onAdd={openAdd} onSettings={() => setSettingsOpen(true)} />

        {lib.ready && (
          <InfoPanel item={selItem} position={`${selIndex + 1} / ${entries.length}`}
            onLaunch={() => selItem && launchItem(selItem)} onAdd={openAdd}
            onEdit={() => selItem && setDialog({ open: true, editing: selItem })}
            onCover={() => selItem && changeCover(selItem)}
            onModel={() => selItem && changeModel(selItem)}
            onModelFlip={() => selItem && lib.update(selItem.id, { modelFlip: !selItem.modelFlip })}
            onModelReset={() => selItem && lib.update(selItem.id, { model: undefined, modelFlip: undefined })}
            onReveal={() => selItem && lib.reveal(selItem).catch((e) => notify(`Không mở được thư mục: ${e}`))}
            onRemove={() => selItem && lib.remove(selItem.id).then(() => notify(`Đã xóa ${selItem.name} khỏi thư viện`))} />
        )}

        <div className="hint">
          {query && filtered.length === 0
            ? `Không tìm thấy “${query}”`
            : "Rê chuột lên xe để xem · bấm để chọn · nháy đúp hoặc Enter để mở"}
        </div>

        <MiniPlayer notify={notify} />
      </div>

      <ItemDialog open={dialog.open} editing={dialog.editing}
        onClose={() => setDialog({ open: false, editing: null })} onSubmit={submitDialog} />
      <SettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} autostart={autostart} updater={updater} />
      <div className={`toast ${toast ? "is-show" : ""}`} role="status">{toast}</div>
    </div>
  );
}
