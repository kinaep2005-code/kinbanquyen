import { useCallback, useEffect, useRef, useState } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { isTauri } from "./env";

export type UpdaterState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "uptodate" }
  | { status: "available"; version: string; notes?: string }
  | { status: "downloading"; version: string; progress: number }
  | { status: "error"; message: string };

/**
 * Tự kiểm tra bản mới khi mở app (chỉ ở bản đã build, không chạy lúc `tauri dev`).
 * Người dùng bấm "Cập nhật" → tải về → cài → khởi động lại. Dữ liệu trong AppData giữ nguyên.
 */
export function useUpdater() {
  const [state, setState] = useState<UpdaterState>({ status: "idle" });
  const updateRef = useRef<Update | null>(null);

  const checkNow = useCallback(async () => {
    if (!isTauri) {
      setState({ status: "error", message: "Chỉ kiểm tra được trong app Tauri" });
      return;
    }
    setState({ status: "checking" });
    try {
      const update = await check();
      updateRef.current = update;
      if (update) {
        setState({ status: "available", version: update.version, notes: update.body });
      } else {
        setState({ status: "uptodate" });
      }
    } catch (e) {
      setState({ status: "error", message: String(e) });
    }
  }, []);

  const install = useCallback(async () => {
    const update = updateRef.current;
    if (!update) return;
    let total = 0;
    let downloaded = 0;
    setState({ status: "downloading", version: update.version, progress: 0 });
    try {
      await update.downloadAndInstall((ev) => {
        if (ev.event === "Started") total = ev.data.contentLength ?? 0;
        if (ev.event === "Progress") {
          downloaded += ev.data.chunkLength;
          const progress = total ? downloaded / total : 0;
          setState({ status: "downloading", version: update.version, progress });
        }
      });
      // Trên Windows trình cài tự đóng app; macOS/Linux cần khởi động lại thủ công.
      await relaunch();
    } catch (e) {
      setState({ status: "error", message: String(e) });
    }
  }, []);

  useEffect(() => {
    if (!isTauri || import.meta.env.DEV) return;
    const t = setTimeout(checkNow, 3000);
    const every6h = setInterval(checkNow, 6 * 60 * 60 * 1000);
    return () => {
      clearTimeout(t);
      clearInterval(every6h);
    };
  }, [checkNow]);

  return { state, checkNow, install };
}
