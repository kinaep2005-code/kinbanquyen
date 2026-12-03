import { useEffect, useState } from "react";
import { Gauge } from "./Gauge";
import { ClockGauge } from "./ClockGauge";
import { useNow } from "../lib/useNow";
import { useCockpit } from "../lib/cockpit";
import { metrics, type Metric, type MetricCtx } from "../metrics";
import type { DialSpec } from "../modes";

type Pos = "left" | "center" | "right";
type Phase = "zero" | "max" | "live";

const DAYS = ["CN", "TH 2", "TH 3", "TH 4", "TH 5", "TH 6", "TH 7"];

/** Kim quét lên hết rồi về giá trị thật — như lúc bật chìa khóa. Chạy lại mỗi khi đổi chế độ. */
function useSweep(key: string) {
  const [phase, setPhase] = useState<Phase>("zero");
  useEffect(() => {
    const a = setTimeout(() => setPhase("max"), 80);
    const b = setTimeout(() => setPhase("live"), 950);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [key]);
  return phase;
}

/** Taplo: 3 mặt đồng hồ theo chế độ lái + hàng đèn báo. */
export function Cluster() {
  const { stats, mode, autostart, updater, liveSince } = useCockpit();
  const now = useNow();
  const phase = useSweep(mode.id);
  const ctx: MetricCtx = { stats, now, liveSince };

  const dial = (spec: DialSpec, pos: Pos) => {
    const size = pos === "center" ? "var(--dial-center)" : "var(--dial-side)";
    if (spec.kind === "clock") return <ClockGauge id={pos} now={now} size={size} />;
    const m: Metric = metrics[spec.id];
    const value = phase === "zero" ? 0 : phase === "max" ? m.max : m.value(ctx);
    const r = m.readout(ctx);
    return (
      <Gauge id={pos} value={value} max={m.max} majorStep={m.majorStep} minorPerMajor={m.minorPerMajor}
        redlineFrom={m.redlineFrom} label={m.label} sublabel={m.sublabel} tickLabel={m.tickLabel} size={size}>
        <span className={`readout-value ${pos === "center" ? "readout-xl" : ""}`}>{r.value}</span>
        {r.unit && <span className="readout-unit">{r.unit}</span>}
      </Gauge>
    );
  };

  const s = updater.state.status;
  const telltales = [
    { id: "auto", label: "AUTO", state: autostart.enabled ? "on" : "off" },
    { id: "upd", label: "UPDATE", state: s === "available" || s === "downloading" ? "warn" : "off" },
    { id: "obs", label: "OBS", state: "off" },
    { id: "live", label: "LIVE", state: liveSince ? "alert" : "off" },
  ];
  const date = `${DAYS[now.getDay()]} · ${String(now.getDate()).padStart(2, "0")}.${String(now.getMonth() + 1).padStart(2, "0")}`;

  return (
    <section className="cluster" aria-label="Taplo">
      <div className="cluster-dials">
        <div className="dial-side dial-left">{dial(mode.dials.left, "left")}</div>
        <div className="dial-center">{dial(mode.dials.center, "center")}</div>
        <div className="dial-side dial-right">{dial(mode.dials.right, "right")}</div>
      </div>

      <div className="telltales">
        <span className="tt-date">{date}</span>
        {telltales.slice(0, 2).map((t) => (
          <span key={t.id} className={`telltale tt-${t.state}`}>{t.label}</span>
        ))}
        <span className="tt-mode" key={mode.id}>{mode.name}</span>
        {telltales.slice(2).map((t) => (
          <span key={t.id} className={`telltale tt-${t.state}`}>{t.label}</span>
        ))}
        <span className="tt-time">
          {now.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
        </span>
      </div>
    </section>
  );
}
