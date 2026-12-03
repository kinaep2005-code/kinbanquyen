import { C, DialFace, DialGlass, Hub, polar } from "./dial";

/** Đồng hồ giờ kim cổ điển. */
export function ClockGauge({ id, now, size }: { id: string; now: Date; size: string }) {
  const h = now.getHours() % 12;
  const m = now.getMinutes();
  const s = now.getSeconds();
  const hourA = (h + m / 60) * 30 - 90;
  const minA = (m + s / 60) * 6 - 90;
  const secA = s * 6 - 90;

  const ticks = Array.from({ length: 60 }, (_, i) => i);

  return (
    <div className="gauge" style={{ width: size, height: size }}>
      <svg viewBox="0 0 200 200" width="100%" height="100%" role="img"
        aria-label={`Bây giờ là ${now.toLocaleTimeString("vi-VN")}`}>
        <DialFace id={id} />
        {ticks.map((i) => {
          const a = i * 6 - 90;
          const major = i % 5 === 0;
          const p0 = polar(87, a);
          const p1 = polar(major ? 76 : 82, a);
          return (
            <line key={i} x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y}
              stroke={major ? "#f2f1ec" : "#8f8e8a"} strokeWidth={major ? 2.4 : 0.9} />
          );
        })}
        {[12, 3, 6, 9].map((n) => {
          const t = polar(64, n * 30 - 90);
          return <text key={n} x={t.x} y={t.y} className="gauge-num gauge-num-lg">{n}</text>;
        })}
        <text x={C} y={60} className="gauge-label">TIME</text>

        <g style={{ transform: `rotate(${hourA}deg)` }} className="hand">
          <path d="M 92 97 L 148 98.6 L 148 101.4 L 92 103 Z" fill="#f2f1ec" />
        </g>
        <g style={{ transform: `rotate(${minA}deg)` }} className="hand">
          <path d="M 88 98 L 172 99.3 L 172 100.7 L 88 102 Z" fill="#f2f1ec" />
        </g>
        <g style={{ transform: `rotate(${secA}deg)` }} className="hand">
          <path d="M 80 99.4 L 178 99.7 L 178 100.3 L 80 100.6 Z" fill="var(--needle)" />
        </g>
        <Hub />
        <DialGlass id={id} />
      </svg>
    </div>
  );
}
