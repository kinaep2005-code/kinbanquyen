import { CATEGORIES, type Category } from "../library/types";
import type { SystemStats } from "../lib/useSystemStats";
import { useMeasuredFps, usePerf } from "../lib/perf";
import { GB } from "../lib/format";
import { useInk } from "../lib/useInk";

type Props = {
  category: Category;
  counts: Record<Category, number>;
  onCategory: (c: Category) => void;
  query: string;
  onQuery: (q: string) => void;
  stats: SystemStats;
  onAdd: () => void;
  onSettings: () => void;
};

export function TopBar({ category, counts, onCategory, query, onQuery, stats, onAdd, onSettings }: Props) {
  const ink = useInk<HTMLElement>(`${category}|${counts.all}|${counts.game}|${counts.app}|${counts.tool}`);
  return (
    <div className="topbar">
      <nav className="tabs has-ink" aria-label="Danh mục" ref={ink.ref}>
        <span className="tab-ink" style={ink.style} aria-hidden />
        {CATEGORIES.map((c) => (
          <button key={c.id} className={`tab ${c.id === category ? "is-active" : ""}`}
            onClick={() => onCategory(c.id)} aria-pressed={c.id === category}>
            {c.label}
            <span className="tab-count">{counts[c.id]}</span>
          </button>
        ))}
      </nav>

      <div className="topbar-right">
        <label className="search">
          <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" />
          </svg>
          <input value={query} onChange={(e) => onQuery(e.target.value)} placeholder="Tìm game, app…"
            aria-label="Tìm kiếm" onKeyDown={(e) => e.key === "Escape" && onQuery("")} />
        </label>
        <div className="telemetry" title="Tài nguyên máy">
          <span>CPU <b>{Math.round(stats.cpu)}%</b></span>
          <span>RAM <b>{(stats.memUsed / GB).toFixed(1)}</b>/{(stats.memTotal / GB).toFixed(0)} GB</span>
          <FpsStat />
        </div>
        <button className="btn btn-primary" onClick={onAdd}>+ Thêm</button>
        <button className="icon-btn" onClick={onSettings} aria-label="Cài đặt" title="Cài đặt">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <circle cx="12" cy="12" r="3.2" />
            <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />
          </svg>
        </button>
      </div>
    </div>
  );
}

/** số khung hình thật mỗi giây của gara (bật trong Cài đặt) */
function FpsStat() {
  const { showFps } = usePerf();
  const fps = useMeasuredFps();
  return showFps ? <span>FPS <b>{fps}</b></span> : null;
}
