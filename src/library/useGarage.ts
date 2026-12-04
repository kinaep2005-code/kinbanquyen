import { useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "../lib/env";
import { newId, usePersistedList } from "./persisted";
import type { GarageCar, LibraryItem } from "./types";

/** "2025_bmw_m4_gt3_evo_g82.zip" → "2025 Bmw M4 Gt3 Evo G82" */
export const carNameFromFile = (p: string) =>
  (p.split(/[\\/]/).pop() ?? "Xe")
    .replace(/\.(glb|zip)$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\p{L}/gu, (c) => c.toUpperCase()) || "Xe";

/**
 * Chọn xe cho mục mới: ưu tiên xe đang ít mục dùng nhất, để mỗi game một xe khác nhau.
 * Gara trống thì trả về undefined (dùng xe tự dựng).
 */
export function pickCarFor(cars: GarageCar[], items: LibraryItem[]): string | undefined {
  if (!cars.length) return undefined;
  const used = new Map<string, number>();
  items.forEach((it) => it.car && used.set(it.car, (used.get(it.car) ?? 0) + 1));
  const min = Math.min(...cars.map((c) => used.get(c.id) ?? 0));
  const least = cars.filter((c) => (used.get(c.id) ?? 0) === min);
  return least[Math.floor(Math.random() * least.length)].id;
}

/** Gara: các mẫu xe 3D đã nhập, mục nào trong thư viện cũng chọn được. */
export function useGarage() {
  const list = usePersistedList<GarageCar>("garage", "cockpit.garage", []);

  /** Chép các file .glb/.zip vào AppData/models rồi thêm vào gara. Trả về các xe đã thêm. */
  const importFiles = useCallback(
    async (paths: string[]) => {
      const added: GarageCar[] = [];
      const errors: string[] = [];
      for (const src of paths) {
        const id = `car-${newId()}`;
        try {
          const path = await invoke<string>("save_asset", { kind: "models", id, src });
          added.push({ id, name: carNameFromFile(src), path, addedAt: Date.now() });
        } catch (e) {
          errors.push(`${carNameFromFile(src)}: ${e}`);
        }
      }
      if (added.length) await list.add(...added);
      return { added, errors };
    },
    [list],
  );

  const remove = useCallback(
    async (id: string) => {
      await list.remove(id);
      if (isTauri) invoke("delete_asset", { kind: "models", id }).catch(() => {});
    },
    [list],
  );

  return { cars: list.items, ready: list.ready, importFiles, update: list.update, remove };
}
