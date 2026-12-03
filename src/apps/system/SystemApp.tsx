import { useEffect, useState } from "react";
import { useCockpit } from "../../lib/cockpit";
import { useSystemInfo } from "../../lib/useSystemStats";
import { GB, formatDuration, formatMbps } from "../../lib/format";

function Bar({ pct }: { pct: number }) {
  const p = Math.max(0, Math.min(100, pct));
  return (
    <div className="bar"><span style={{ width: `${p}%` }} className={p >= 85 ? "is-hot" : ""} /></div>
  );
}

/** Thông số máy theo thời gian thực. */
export function SystemApp() {
  const { stats } = useCockpit();
  const info = useSystemInfo();
  const [openedAt] = useState(() => Date.now());
  const [, force] = useState(0);
  useEffect(() => {
    const t = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const memPct = (stats.memUsed / stats.memTotal) * 100;
  const uptime = info ? info.uptime + (Date.now() - openedAt) / 1000 : 0;

  return (
    <div className="sys">
      <div className="sys-card">
        <div className="eyebrow">CPU</div>
        <div className="sys-big">{Math.round(stats.cpu)}<small>%</small></div>
        <Bar pct={stats.cpu} />
        <div className="sys-sub">{info ? `${info.cpuBrand} · ${info.cores} nhân / ${info.threads} luồng` : "…"}</div>
      </div>
      <div className="sys-card">
        <div className="eyebrow">Bộ nhớ</div>
        <div className="sys-big">{(stats.memUsed / GB).toFixed(1)}<small> / {(stats.memTotal / GB).toFixed(0)} GB</small></div>
        <Bar pct={memPct} />
        <div className="sys-sub">Đang dùng {Math.round(memPct)}%</div>
      </div>
      <div className="sys-card">
        <div className="eyebrow">Mạng</div>
        <div className="sys-net">
          <div><span className="arrow">↓</span>{formatMbps(stats.netDown)}<small> Mbps</small></div>
          <div><span className="arrow">↑</span>{formatMbps(stats.netUp)}<small> Mbps</small></div>
        </div>
        <div className="sys-sub">Tổng mọi card mạng</div>
      </div>
      <div className="sys-card">
        <div className="eyebrow">Máy</div>
        <div className="sys-big sys-mono">{info ? formatDuration(uptime) : "…"}</div>
        <div className="sys-sub">Đã bật máy được</div>
        <div className="sys-sub">{info ? `${info.host} · ${info.os}` : ""}</div>
      </div>
    </div>
  );
}
