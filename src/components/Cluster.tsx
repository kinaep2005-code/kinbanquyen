import { Gauge } from "./Gauge";
import { ClockGauge } from "./ClockGauge";
import { useSystemStats } from "../lib/useSystemStats";
import { useNow } from "../lib/useNow";

type Telltale = { id: string; label: string; state: "off" | "on" | "warn" };

const GB = 1024 ** 3;
const DAYS = ["CN", "TH 2", "TH 3", "TH 4", "TH 5", "TH 6", "TH 7"];

/** Cụm đồng hồ: RAM – CPU (vòng tua) – giờ, kèm hàng đèn báo bên dưới. */
export function Cluster({ telltales }: { telltales: Telltale[] }) {
  const stats = useSystemStats();
  const now = useNow();
  const memPct = (stats.memUsed / stats.memTotal) * 100;
  const date = `${DAYS[now.getDay()]} · ${String(now.getDate()).padStart(2, "0")}.${String(now.getMonth() + 1).padStart(2, "0")}`;

  return (
    <section className="cluster" aria-label="Cụm đồng hồ">
      <div className="cluster-dials">
        <div className="dial-side dial-left">
          <Gauge id="ram" value={memPct} max={100} majorStep={25} minorPerMajor={5} redlineFrom={90}
            label="RAM" sublabel="%" size={236}
            tickLabel={(v) => (v === 0 ? "0" : v === 50 ? "½" : v === 100 ? "1" : v === 25 ? "¼" : "¾")}>
            <span className="readout-value">{(stats.memUsed / GB).toFixed(1)}</span>
            <span className="readout-unit">/ {(stats.memTotal / GB).toFixed(0)} GB</span>
          </Gauge>
        </div>

        <div className="dial-center">
          <Gauge id="cpu" value={stats.cpu} max={100} majorStep={10} minorPerMajor={4} redlineFrom={80}
            label="CPU" sublabel="×10 %" size={340} tickLabel={(v) => String(v / 10)}>
            <span className="readout-value readout-xl">{Math.round(stats.cpu)}</span>
            <span className="readout-unit">%</span>
          </Gauge>
        </div>

        <div className="dial-side dial-right">
          <ClockGauge now={now} size={236} />
        </div>
      </div>

      <div className="telltales">
        <span className="tt-date">{date}</span>
        {telltales.map((t) => (
          <span key={t.id} className={`telltale tt-${t.state}`}>{t.label}</span>
        ))}
        <span className="tt-time">
          {now.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
        </span>
      </div>
    </section>
  );
}
