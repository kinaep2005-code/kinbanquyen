import { useSyncExternalStore } from "react";
import { load, save } from "./storage";

/*
 * Tốc độ khung hình & chất lượng đồ hoạ của gara.
 * - fps: số khung hình tối đa mỗi giây (0 = không giới hạn). Mặc định 120.
 * - quality: "auto" tự hạ / nâng chất lượng để giữ đủ khung hình; hoặc cố định một mức.
 * - showFps: hiện số khung hình thật trên thanh trên cùng.
 */
export type Quality = "auto" | "high" | "medium" | "low";
export type PerfSettings = { fps: number; quality: Quality; showFps: boolean };

export const FPS_OPTIONS = [
  { id: 60, label: "60 khung hình/giây" },
  { id: 120, label: "120 khung hình/giây (mặc định)" },
  { id: 144, label: "144 khung hình/giây" },
  { id: 165, label: "165 khung hình/giây" },
  { id: 240, label: "240 khung hình/giây" },
  { id: 0, label: "Không giới hạn" },
];
export const QUALITY_OPTIONS: { id: Quality; label: string }[] = [
  { id: "auto", label: "Tự động (giữ đủ khung hình)" },
  { id: "high", label: "Cao" },
  { id: "medium", label: "Trung bình" },
  { id: "low", label: "Thấp (nhanh nhất)" },
];

const KEY = "cockpit.perf";
let settings: PerfSettings = { fps: 120, quality: "auto", showFps: false, ...load<Partial<PerfSettings>>(KEY, {}) };
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export const getPerf = () => settings;
export function setPerf(p: Partial<PerfSettings>) {
  settings = { ...settings, ...p };
  save(KEY, settings);
  emit();
}
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));
export const usePerf = () => useSyncExternalStore(subscribe, getPerf);

/* ---- số khung hình đo được (cập nhật mỗi giây) ---- */
let measured = 0;
const fpsSubs = new Set<() => void>();
export function reportFps(v: number) {
  if (v === measured) return;
  measured = v;
  fpsSubs.forEach((f) => f());
}
const subscribeFps = (f: () => void) => (fpsSubs.add(f), () => void fpsSubs.delete(f));
export const useMeasuredFps = () => useSyncExternalStore(subscribeFps, () => measured);
