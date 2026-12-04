import { useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openPath, openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { isTauri } from "../lib/env";
import { usePersistedList } from "./persisted";
import { isLauncherUrl, type LibraryItem } from "./types";

export { newId } from "./persisted";

/** Dữ liệu mẫu khi xem trên trình duyệt. */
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

/** Thư viện game/app/tool. */
export function useLibrary() {
  const list = usePersistedList<LibraryItem>("items", "cockpit.library", DEMO);
  const { update } = list;

  const remove = useCallback(
    async (id: string) => {
      await list.remove(id);
      if (isTauri) {
        invoke("delete_asset", { kind: "covers", id }).catch(() => {});
        invoke("delete_asset", { kind: "covers", id: `${id}-hero` }).catch(() => {});
      }
    },
    [list],
  );

  /** Mở một file/app/link (dùng cho cả các bước "Trước khi chơi"). */
  const openTarget = useCallback(async (path: string) => {
    if (isTauri) await (isLauncherUrl(path) ? openUrl(path) : openPath(path));
  }, []);

  /** Mở chương trình. Ném lỗi nếu không mở được (file bị xóa, sai đường dẫn…). */
  const launch = useCallback(
    async (item: LibraryItem) => {
      await openTarget(item.path);
      await update(item.id, { lastLaunched: Date.now() });
    },
    [update, openTarget],
  );

  const reveal = useCallback(async (item: LibraryItem) => {
    if (isLauncherUrl(item.path)) throw new Error("mục này mở qua Steam/Epic, không có file riêng");
    if (isTauri) await revealItemInDir(item.path);
  }, []);

  return { items: list.items, ready: list.ready, add: list.add, update, mapAll: list.mapAll, remove, launch, openTarget, reveal };
}
