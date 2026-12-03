import type { MetricId } from "./metrics";
import type { AppId } from "./apps/registry";

export type DialSpec = { kind: "clock" } | { kind: "metric"; id: MetricId };

export type ModeId = "comfort" | "sport" | "live";

export type Mode = {
  id: ModeId;
  name: string;
  tagline: string;
  defaultApp: AppId;
  dials: { left: DialSpec; center: DialSpec; right: DialSpec };
};

/**
 * Chế độ lái: mỗi chế độ quyết định đồng hồ hiển thị gì, mở ứng dụng nào và màu nhấn
 * (màu đặt trong styles.css theo [data-mode="..."]).
 */
export const modes: Mode[] = [
  {
    id: "comfort",
    name: "COMFORT",
    tagline: "Làm việc, nghe nhạc, ghi chú",
    defaultApp: "media",
    dials: {
      left: { kind: "metric", id: "cpu" },
      center: { kind: "clock" },
      right: { kind: "metric", id: "ram" },
    },
  },
  {
    id: "sport",
    name: "SPORT",
    tagline: "Chơi game, theo dõi hiệu năng máy",
    defaultApp: "system",
    dials: {
      left: { kind: "metric", id: "ram" },
      center: { kind: "metric", id: "cpu" },
      right: { kind: "metric", id: "down" },
    },
  },
  {
    id: "live",
    name: "LIVE",
    tagline: "Livestream một chạm",
    defaultApp: "live",
    dials: {
      left: { kind: "metric", id: "up" },
      center: { kind: "metric", id: "cpu" },
      right: { kind: "metric", id: "live" },
    },
  },
];

export const modeById = (id: ModeId) => modes.find((m) => m.id === id) ?? modes[0];
