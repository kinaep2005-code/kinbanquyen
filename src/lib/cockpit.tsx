import { createContext, useContext } from "react";
import type { SystemStats } from "./useSystemStats";
import type { Mode, ModeId } from "../modes";
import type { useUpdater } from "./useUpdater";
import type { useAutostart } from "./useAutostart";

/** Trạng thái dùng chung cho cả taplo và các ứng dụng trên màn hình trung tâm. */
export type CockpitState = {
  notify: (message: string) => void;
  stats: SystemStats;
  mode: Mode;
  setMode: (id: ModeId) => void;
  liveSince: number | null;
  toggleLive: () => void;
  autostart: ReturnType<typeof useAutostart>;
  updater: ReturnType<typeof useUpdater>;
};

const Ctx = createContext<CockpitState | null>(null);
export const CockpitProvider = Ctx.Provider;

export function useCockpit() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCockpit phải nằm trong CockpitProvider");
  return c;
}
