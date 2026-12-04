import { useCallback, useEffect, useRef, useState } from "react";
import { load as loadStore, type Store } from "@tauri-apps/plugin-store";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import { isTauri } from "../lib/env";
import { load, save } from "../lib/storage";
import type { LibraryItem } from "./types";

/**
 * Thư viện game/app/tool. Trong app Tauri, lưu ở file library.json trong thư mục dữ liệu (AppData),
 * nên vẫn còn nguyên sau mỗi lần cập nhật. Khi xem trên trình duyệt thì dùng dữ liệu mẫu.
 */
let storePromise: Promise<Store> | null = null;
const getStore = () => (storePromise ??= loadStore("library.json", { defaults: {}, autoSave: false }));

const DEMO: LibraryItem[] = [
  { id: "d1", name: "Valorant", path: "C:\\Riot Games\\VALORANT.exe", type: "game", addedAt: 1, lastLaunched: Date.now() - 3600e3 },
  { id: "d2", name: "Counter-Strike 2", path: "C:\\Steam\\cs2.exe", type: "game", addedAt: 2 },
  { id: "d3", name: "GTA V", path: "C:\\Games\\GTA5.exe", type: "game", addedAt: 3, lastLaunched: Date.now() - 86400e3 },
  { id: "d4", name: "Liên Minh Huyền Thoại", path: "C:\\Riot Games\\LeagueClient.exe", type: "game", addedAt: 4 },
  { id: "d5", name: "Forza Horizon 5", path: "C:\\Games\\ForzaHorizon5.exe", type: "game", addedAt: 5 },
  { id: "d6", name: "Discord", path: "C:\\Discord\\Discord.exe", type: "app", addedAt: 6 },
  { id: "d7", name: "OBS Studio", path: "C:\\OBS\\obs64.exe", type: "app", addedAt: 7 },
  { id: "d8", name: "NVIDIA Control Panel", path: "C:\\NVIDIA\\nvcplui.exe", type: "tool", addedAt: 8 },
  { id: "d9", name: "Phần mềm chuột", path: "C:\\Mouse\\driver.exe", type: "tool", addedAt: 9 },
];

export const newId = () =>
  (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`).replace(/[^a-zA-Z0-9-]/g, "");

export function useLibrary() {
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [ready, setReady] = useState(false);
  const itemsRef = useRef<LibraryItem[]>([]);

  useEffect(() => {
    (async () => {
      let initial: LibraryItem[] = [];
      if (isTauri) {
        try {
          initial = (await (await getStore()).get<LibraryItem[]>("items")) ?? [];
        } catch (e) {
          console.error("Không đọc được thư viện:", e);
        }
      } else {
        initial = load<LibraryItem[]>("cockpit.library", DEMO);
      }
      itemsRef.current = initial;
      setItems(initial);
      setReady(true);
    })();
  }, []);

  const commit = useCallback(async (next: LibraryItem[]) => {
    itemsRef.current = next;
    setItems(next);
    if (isTauri) {
      const s = await getStore();
      await s.set("items", next);
      await s.save();
    } else {
      save("cockpit.library", next);
    }
  }, []);

  const add = useCallback((item: LibraryItem) => commit([...itemsRef.current, item]), [commit]);

  const update = useCallback(
    (id: string, patch: Partial<LibraryItem>) =>
      commit(itemsRef.current.map((it) => (it.id === id ? { ...it, ...patch } : it))),
    [commit],
  );

  const remove = useCallback((id: string) => commit(itemsRef.current.filter((it) => it.id !== id)), [commit]);

  /** Mở chương trình. Ném lỗi nếu không mở được (file bị xóa, sai đường dẫn…). */
  const launch = useCallback(
    async (item: LibraryItem) => {
      if (isTauri) await openPath(item.path);
      await update(item.id, { lastLaunched: Date.now() });
    },
    [update],
  );

  const reveal = useCallback(async (item: LibraryItem) => {
    if (isTauri) await revealItemInDir(item.path);
  }, []);

  return { items, ready, add, update, remove, launch, reveal };
}
