import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TitleBar } from "./components/TitleBar";
import { Cluster } from "./components/Cluster";
import { Console } from "./components/Console";
import { CockpitProvider, type CockpitState } from "./lib/cockpit";
import { useUpdater } from "./lib/useUpdater";
import { useAutostart } from "./lib/useAutostart";
import { useSystemStats } from "./lib/useSystemStats";
import { load, save } from "./lib/storage";
import { modeById, type ModeId } from "./modes";
import type { AppId } from "./apps/registry";

export default function App() {
  const updater = useUpdater();
  const autostart = useAutostart();
  const stats = useSystemStats();

  const [modeId, setModeId] = useState<ModeId>(() => load<ModeId>("cockpit.mode", "comfort"));
  const mode = modeById(modeId);
  const [activeApp, setActiveApp] = useState<AppId>(() => mode.defaultApp);
  const [liveSince, setLiveSince] = useState<number | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const notify = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  // Đổi chế độ lái → nhớ lại lần sau và mở ứng dụng mặc định của chế độ đó
  const setMode = useCallback((id: ModeId) => {
    setModeId(id);
    save("cockpit.mode", id);
    setActiveApp(modeById(id).defaultApp);
  }, []);

  const toggleLive = useCallback(() => setLiveSince((v) => (v ? null : Date.now())), []);

  const value = useMemo<CockpitState>(
    () => ({ notify, stats, mode, setMode, liveSince, toggleLive, autostart, updater }),
    [notify, stats, mode, setMode, liveSince, toggleLive, autostart, updater],
  );

  return (
    <CockpitProvider value={value}>
      <div className="app" data-mode={mode.id} data-live={liveSince ? "on" : "off"}>
        <TitleBar update={updater.state} onInstall={updater.install} />
        <main className="main">
          <Cluster />
          <Console active={activeApp} onSelect={setActiveApp} />
        </main>
        <div className={`toast ${toast ? "is-show" : ""}`} role="status">{toast}</div>
      </div>
    </CockpitProvider>
  );
}
