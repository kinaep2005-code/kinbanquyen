import { useCallback, useEffect, useState } from "react";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { isTauri } from "./env";

/** Bật/tắt tự chạy cùng máy tính (app sẽ nằm sẵn dưới khay hệ thống). */
export function useAutostart() {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (isTauri) isEnabled().then(setEnabled).catch(console.error);
  }, []);

  const toggle = useCallback(async () => {
    if (!isTauri) {
      setEnabled((v) => !v);
      return;
    }
    try {
      if (await isEnabled()) await disable();
      else await enable();
      setEnabled(await isEnabled());
    } catch (e) {
      console.error("autostart:", e);
    }
  }, []);

  return { enabled, toggle };
}
