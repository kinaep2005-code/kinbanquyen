import { useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "../lib/env";
import { newId, usePersistedList } from "./persisted";
import type { RiotAccount } from "./types";

/** Xem trên trình duyệt: giữ mật khẩu tạm trong bộ nhớ (mất khi tải lại trang). */
const mem = new Map<string, string>();
const call = async <T,>(cmd: string, args: Record<string, unknown>): Promise<T> => {
  if (isTauri) return invoke<T>(cmd, args);
  const id = args.id as string;
  switch (cmd) {
    case "account_set_password": mem.set(id, args.password as string); return undefined as T;
    case "account_delete_password": mem.delete(id); return undefined as T;
    case "account_reveal_password": return (mem.get(id) ?? "") as T;
    case "riot_client_running": return false as T;
    case "account_copy_password": await navigator.clipboard?.writeText(mem.get(id) ?? ""); return undefined as T;
    default: throw new Error("Chỉ dùng được trong app trên Windows");
  }
};

/**
 * Tài khoản Riot: tên + tên đăng nhập lưu trong library.json; mật khẩu lưu trong Windows Credential
 * Manager (bên Rust). Giao diện chỉ thấy mật khẩu khi bấm nút hiện.
 */
export function useAccounts() {
  const list = usePersistedList<RiotAccount>("accounts", "cockpit.accounts", []);

  const save = useCallback(
    async (data: { id?: string; label: string; username: string; password?: string }) => {
      const id = data.id ?? `riot-${newId()}`;
      if (data.password) await call("account_set_password", { id, password: data.password });
      if (data.id) await list.update(id, { label: data.label, username: data.username });
      else await list.add({ id, label: data.label, username: data.username, addedAt: Date.now() });
      return id;
    },
    [list],
  );

  const remove = useCallback(
    async (id: string) => {
      await call("account_delete_password", { id }).catch(() => {});
      await list.remove(id);
    },
    [list],
  );

  const reveal = useCallback((id: string) => call<string>("account_reveal_password", { id }), []);
  const copyPassword = useCallback((id: string) => call("account_copy_password", { id }), []);
  const signIn = useCallback(
    async (acc: RiotAccount, opts?: { launch?: boolean }) => {
      await call("riot_sign_in", { id: acc.id, username: acc.username, launch: opts?.launch ?? true });
      await list.update(acc.id, { lastUsed: Date.now() });
    },
    [list],
  );
  const openClient = useCallback(() => call("riot_open_client", {}), []);
  const clientRunning = useCallback(() => call<boolean>("riot_client_running", {}), []);

  return { accounts: list.items, save, remove, reveal, copyPassword, signIn, openClient, clientRunning };
}
