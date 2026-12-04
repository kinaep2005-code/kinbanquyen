import { useCallback, useEffect, useRef, useState } from "react";
import { load as loadStore, type Store } from "@tauri-apps/plugin-store";
import { isTauri } from "../lib/env";
import { load, save } from "../lib/storage";

/**
 * Dữ liệu lưu trong file library.json ở thư mục AppData, nên còn nguyên sau mỗi lần cập nhật.
 * Khi xem trên trình duyệt (chỉnh giao diện) thì lưu ở localStorage, kèm dữ liệu mẫu.
 */
let storePromise: Promise<Store> | null = null;
const getStore = () => (storePromise ??= loadStore("library.json", { defaults: {}, autoSave: false }));

export const newId = () =>
  (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`).replace(/[^a-zA-Z0-9-]/g, "");

/** Một danh sách có id, lưu bền: thêm / sửa / xóa đều ghi xuống đĩa ngay. */
export function usePersistedList<T extends { id: string }>(storeKey: string, browserKey: string, demo: T[]) {
  const [items, setItems] = useState<T[]>([]);
  const [ready, setReady] = useState(false);
  const ref = useRef<T[]>([]);

  useEffect(() => {
    (async () => {
      let initial: T[] = [];
      if (isTauri) {
        try {
          initial = (await (await getStore()).get<T[]>(storeKey)) ?? [];
        } catch (e) {
          console.error(`Không đọc được ${storeKey}:`, e);
        }
      } else {
        initial = load<T[]>(browserKey, demo);
      }
      ref.current = initial;
      setItems(initial);
      setReady(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const commit = useCallback(
    async (next: T[]) => {
      ref.current = next;
      setItems(next);
      if (isTauri) {
        const s = await getStore();
        await s.set(storeKey, next);
        await s.save();
      } else {
        save(browserKey, next);
      }
    },
    [storeKey, browserKey],
  );

  const add = useCallback((...more: T[]) => commit([...ref.current, ...more]), [commit]);
  const update = useCallback(
    (id: string, patch: Partial<T>) => commit(ref.current.map((it) => (it.id === id ? { ...it, ...patch } : it))),
    [commit],
  );
  const remove = useCallback((id: string) => commit(ref.current.filter((it) => it.id !== id)), [commit]);
  /** Sửa nhiều mục một lúc (ví dụ: gỡ một xe khỏi mọi mục đang dùng nó). */
  const mapAll = useCallback((fn: (it: T) => T) => commit(ref.current.map(fn)), [commit]);

  return { items, ready, add, update, remove, mapAll, ref };
}
