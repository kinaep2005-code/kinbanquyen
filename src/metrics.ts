import type { SystemStats } from "./lib/useSystemStats";
import { GB, formatDuration, formatMbps, toMbps } from "./lib/format";

export type MetricCtx = {
  stats: SystemStats;
  now: Date;
  liveSince: number | null; // thời điểm bắt đầu live (ms), null = chưa live
};

export type Metric = {
  label: string;
  sublabel?: string;
  max: number;
  majorStep: number;
  minorPerMajor?: number;
  redlineFrom?: number;
  tickLabel?: (v: number) => string;
  value: (c: MetricCtx) => number;
  readout: (c: MetricCtx) => { value: string; unit?: string };
};

/**
 * Các nguồn số liệu có thể gắn vào một mặt đồng hồ.
 * Thêm số liệu mới: thêm một mục ở đây rồi dùng trong modes.ts.
 */
export const metrics = {
  cpu: {
    label: "CPU",
    sublabel: "×10 %",
    max: 100,
    majorStep: 10,
    minorPerMajor: 4,
    redlineFrom: 80,
    tickLabel: (v) => String(v / 10),
    value: (c) => c.stats.cpu,
    readout: (c) => ({ value: String(Math.round(c.stats.cpu)), unit: "%" }),
  },
  ram: {
    label: "RAM",
    max: 100,
    majorStep: 25,
    minorPerMajor: 5,
    redlineFrom: 90,
    tickLabel: (v) => ({ 0: "0", 25: "¼", 50: "½", 75: "¾", 100: "1" })[v] ?? "",
    value: (c) => (c.stats.memUsed / c.stats.memTotal) * 100,
    readout: (c) => ({
      value: (c.stats.memUsed / GB).toFixed(1),
      unit: `/ ${(c.stats.memTotal / GB).toFixed(0)} GB`,
    }),
  },
  down: {
    label: "DOWN",
    sublabel: "Mbps",
    max: 100,
    majorStep: 20,
    minorPerMajor: 4,
    value: (c) => toMbps(c.stats.netDown),
    readout: (c) => ({ value: formatMbps(c.stats.netDown), unit: "Mbps" }),
  },
  up: {
    label: "UPLOAD",
    sublabel: "Mbps",
    max: 20,
    majorStep: 5,
    minorPerMajor: 5,
    value: (c) => toMbps(c.stats.netUp),
    readout: (c) => ({ value: formatMbps(c.stats.netUp), unit: "Mbps" }),
  },
  live: {
    label: "ON AIR",
    sublabel: "phút",
    max: 120,
    majorStep: 20,
    minorPerMajor: 4,
    value: (c) => (c.liveSince ? (c.now.getTime() - c.liveSince) / 60000 : 0),
    readout: (c) =>
      c.liveSince
        ? { value: formatDuration((c.now.getTime() - c.liveSince) / 1000) }
        : { value: "OFF", unit: "AIR" },
  },
} satisfies Record<string, Metric>;

export type MetricId = keyof typeof metrics;
