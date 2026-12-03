import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "./env";

export type SystemStats = {
  cpu: number; // %
  memUsed: number; // byte
  memTotal: number; // byte
  netDown: number; // byte/giây
  netUp: number; // byte/giây
};

export type SystemInfo = {
  os: string;
  host: string;
  cpuBrand: string;
  cores: number;
  threads: number;
  uptime: number; // giây, tính tới lúc gọi
};

const GB = 1024 ** 3;

/** Đọc CPU/RAM/mạng từ Rust mỗi giây. Ngoài Tauri thì sinh số giả để xem giao diện. */
export function useSystemStats(intervalMs = 1000) {
  const [stats, setStats] = useState<SystemStats>({ cpu: 0, memUsed: 0, memTotal: 1, netDown: 0, netUp: 0 });

  useEffect(() => {
    let alive = true;
    let cpu = 18;
    let down = 2.5e6;
    let up = 0.4e6;

    const tick = async () => {
      if (isTauri) {
        try {
          const s = await invoke<SystemStats>("system_stats");
          if (alive) setStats(s);
        } catch (e) {
          console.error("system_stats:", e);
        }
      } else {
        const walk = (v: number, lo: number, hi: number, step: number) =>
          Math.min(hi, Math.max(lo, v + (Math.random() - 0.48) * step));
        cpu = walk(cpu, 4, 96, 14);
        down = walk(down, 0.1e6, 11e6, 1.6e6);
        up = walk(up, 0.05e6, 2.2e6, 0.3e6);
        setStats({ cpu, memUsed: 9.4 * GB + Math.random() * 0.3 * GB, memTotal: 16 * GB, netDown: down, netUp: up });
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

/** Thông tin máy, đọc một lần khi mở. */
export function useSystemInfo() {
  const [info, setInfo] = useState<SystemInfo | null>(null);
  useEffect(() => {
    if (isTauri) {
      invoke<SystemInfo>("system_info").then(setInfo).catch(console.error);
    } else {
      setInfo({ os: "Windows 11 Pro (xem trước)", host: "MY-PC", cpuBrand: "CPU mẫu 8 nhân", cores: 8, threads: 16, uptime: 3 * 3600 + 1240 });
    }
  }, []);
  return info;
}
