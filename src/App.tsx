import { useCallback, useEffect, useRef, useState } from "react";
import { TitleBar } from "./components/TitleBar";
import { Cluster } from "./components/Cluster";
import { WidgetCard } from "./components/WidgetCard";
import { SettingsDrawer } from "./components/SettingsDrawer";
import { widgets } from "./widgets/registry";
import { useUpdater } from "./lib/useUpdater";
import { useAutostart } from "./lib/useAutostart";

export default function App() {
  const updater = useUpdater();
  const autostart = useAutostart();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const s = updater.state.status;
  const telltales = [
    { id: "auto", label: "AUTO", state: autostart.enabled ? "on" : "off" },
    { id: "upd", label: "UPDATE", state: s === "available" || s === "downloading" ? "warn" : "off" },
    { id: "obs", label: "OBS", state: "off" },
    { id: "live", label: "LIVE", state: "off" },
  ] as const;

  return (
    <div className="app">
      <TitleBar update={updater.state} onInstall={updater.install} onOpenSettings={() => setSettingsOpen(true)} />

      <main className="main">
        <Cluster telltales={[...telltales]} />
        <div className="bays">
          {widgets.map((w, i) => (
            <WidgetCard key={w.id} index={i + 1} title={w.title} phase={w.phase}>
              <w.Component notify={notify} />
            </WidgetCard>
          ))}
        </div>
      </main>

      <SettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)}
        autostart={autostart} updater={updater} />

      <div className={`toast ${toast ? "is-show" : ""}`} role="status">{toast}</div>
    </div>
  );
}
