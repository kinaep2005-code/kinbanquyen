import type { KeyboardEvent, WheelEvent } from "react";
import { modes } from "../modes";
import { useCockpit } from "../lib/cockpit";

const SPREAD = 50; // góc giữa các nấc (độ)

/** Núm xoay chọn chế độ lái. Bấm vào núm, lăn chuột hoặc phím ← → để đổi; bấm tên để chọn thẳng. */
export function ModeKnob() {
  const { mode, setMode } = useCockpit();
  const idx = modes.findIndex((m) => m.id === mode.id);
  const angleOf = (i: number) => (i - (modes.length - 1) / 2) * SPREAD;

  const step = (d: number) => {
    const next = Math.min(modes.length - 1, Math.max(0, idx + d));
    if (next !== idx) setMode(modes[next].id);
  };
  const onWheel = (e: WheelEvent) => step(e.deltaY > 0 ? 1 : -1);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); step(1); }
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); step(-1); }
  };

  return (
    <div className="knob-area">
      <div className="eyebrow">Drive mode</div>
      <div className="knob-wrap" onWheel={onWheel}>
        {modes.map((m, i) => {
          const a = angleOf(i);
          return (
            <span key={m.id}>
              <span className={`knob-tick ${i === idx ? "is-active" : ""}`}
                style={{ transform: `translate(-50%, -50%) rotate(${a}deg) translateY(calc(var(--knob) * -0.66))` }} />
              <button className={`knob-label ${i === idx ? "is-active" : ""}`} onClick={() => setMode(m.id)}
                style={{ transform: `translate(-50%, -50%) rotate(${a}deg) translateY(calc(var(--knob) * -0.86)) rotate(${-a}deg)` }}>
                {m.name}
              </button>
            </span>
          );
        })}
        <button className="knob" role="slider" aria-label="Chế độ lái" aria-valuemin={0}
          aria-valuemax={modes.length - 1} aria-valuenow={idx} aria-valuetext={mode.name}
          onClick={() => setMode(modes[(idx + 1) % modes.length].id)} onKeyDown={onKey}>
          <span className="knob-body" style={{ transform: `rotate(${angleOf(idx)}deg)` }}>
            <span className="knob-indicator" />
          </span>
        </button>
      </div>
      <div className="knob-tagline">{mode.tagline}</div>
    </div>
  );
}
