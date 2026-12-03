import type { ReactNode } from "react";
import { C, DialFace, DialGlass, Hub, arcPath, polar } from "./dial";

const START = 135; // góc 0 nằm ở phía dưới bên trái
const SWEEP = 270; // quét 270° theo chiều kim đồng hồ

type Props = {
  id: string;
  value: number;
  max: number;
  majorStep: number;
  minorPerMajor?: number;
  redlineFrom?: number;
  label: string;
  sublabel?: string;
  tickLabel?: (v: number) => string;
  size: string; // giá trị CSS, ví dụ "var(--dial-center)"
  children?: ReactNode; // ô hiển thị số bên trong mặt đồng hồ
};

/** Đồng hồ kim kiểu xe thể thao. */
export function Gauge({
  id,
  value,
  max,
  majorStep,
  minorPerMajor = 5,
  redlineFrom,
  label,
  sublabel,
  tickLabel = (v) => String(v),
  size,
  children,
}: Props) {
  const toAngle = (v: number) => START + (v / max) * SWEEP;
  const clamped = Math.max(0, Math.min(max, value));
  const needle = toAngle(clamped);

  const majors: number[] = [];
  for (let v = 0; v <= max + 1e-9; v += majorStep) majors.push(v);
  const minorStep = majorStep / minorPerMajor;
  const minors: number[] = [];
  for (let v = 0; v <= max + 1e-9; v += minorStep) minors.push(v);

  const isRed = (v: number) => redlineFrom != null && v >= redlineFrom - 1e-9;

  return (
    <div className="gauge" style={{ width: size, height: size }}>
      <svg viewBox="0 0 200 200" width="100%" height="100%" role="img" aria-label={`${label} ${Math.round(value)}`}>
        <DialFace id={id} />

        {redlineFrom != null && (
          <path d={arcPath(83, toAngle(redlineFrom), toAngle(max))} stroke="var(--red)" strokeWidth={5} fill="none" />
        )}

        {minors.map((v) => {
          const a = toAngle(v);
          const p0 = polar(86, a);
          const p1 = polar(80.5, a);
          return (
            <line key={`m${v}`} x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y}
              stroke={isRed(v) ? "var(--red)" : "#b9b8b3"} strokeWidth={0.9} />
          );
        })}

        {majors.map((v) => {
          const a = toAngle(v);
          const p0 = polar(87, a);
          const p1 = polar(75, a);
          const t = polar(63, a);
          return (
            <g key={`M${v}`}>
              <line x1={p0.x} y1={p0.y} x2={p1.x} y2={p1.y}
                stroke={isRed(v) ? "var(--red)" : "#f2f1ec"} strokeWidth={2.4} />
              <text x={t.x} y={t.y} className="gauge-num" fill={isRed(v) ? "var(--red)" : "#f2f1ec"}>
                {tickLabel(v)}
              </text>
            </g>
          );
        })}

        <text x={C} y={58} className="gauge-label">{label}</text>
        {sublabel && <text x={C} y={69} className="gauge-sublabel">{sublabel}</text>}

        <g className="needle" style={{ transform: `rotate(${needle}deg)` }}>
          <path d="M 76 98.6 L 100 97.4 L 182 99.4 L 182 100.6 L 100 102.6 L 76 101.4 Z" fill="var(--needle)" />
        </g>
        <Hub />
        <DialGlass id={id} />
      </svg>
      {children && <div className="gauge-readout">{children}</div>}
    </div>
  );
}
