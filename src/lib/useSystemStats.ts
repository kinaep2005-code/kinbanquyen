import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "./env";

export type SystemStats = {
  cpu: number; // %
  memUsed: number; // byte
  memTotal: number; // byte
};

/** Đọc CPU/RAM từ Rust mỗi giây. Ngoài Tauri thì sinh số giả để xem giao diện. */
export function useSystemStats(intervalMs = 1000) {
  const [stats, setStats] = useState<SystemStats>({ cpu: 0, memUsed: 0, memTotal: 1 });

  useEffect(() => {
    let alive = true;
    let demoCpu = 18;
    const GB = 1024 ** 3;

    const tick = async () => {
      if (isTauri) {
        try {
          const s = await invoke<SystemStats>("system_stats");
          if (alive) setStats(s);
        } catch (e) {
          console.error("system_stats:", e);
        }
      } else {
        demoCpu = Math.min(96, Math.max(4, demoCpu + (Math.random() - 0.45) * 14));
        setStats({ cpu: demoCpu, memUsed: 9.4 * GB + Math.random() * 0.3 * GB, memTotal: 16 * GB });
      }
    };

    tick();
    const t = setInterval(tick, intervalMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [intervalMs]);

  return stats;
}
