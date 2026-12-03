/** Hình học dùng chung cho các mặt đồng hồ. Tọa độ theo viewBox 200×200, tâm (100,100). */
export const C = 100;

export function polar(r: number, deg: number) {
  const a = (deg * Math.PI) / 180;
  return { x: C + r * Math.cos(a), y: C + r * Math.sin(a) };
}

export function arcPath(r: number, a0: number, a1: number) {
  const p0 = polar(r, a0);
  const p1 = polar(r, a1);
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M ${p0.x} ${p0.y} A ${r} ${r} 0 ${large} 1 ${p1.x} ${p1.y}`;
}

/** Viền kim loại + mặt số đen. */
export function DialFace({ id }: { id: string }) {
  return (
    <>
      <defs>
        <linearGradient id={`${id}-bezel`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6a6a70" />
          <stop offset="0.48" stopColor="#1b1b1e" />
          <stop offset="1" stopColor="#47474d" />
        </linearGradient>
        <radialGradient id={`${id}-face`} cx="0.5" cy="0.36" r="0.72">
          <stop offset="0" stopColor="#1c1c20" />
          <stop offset="1" stopColor="#060607" />
        </radialGradient>
        <linearGradient id={`${id}-glass`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.09" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <circle cx={C} cy={C} r={99} fill="#000" />
      <circle cx={C} cy={C} r={97} fill={`url(#${id}-bezel)`} />
      <circle cx={C} cy={C} r={92} fill={`url(#${id}-face)`} />
    </>
  );
}

/** Lớp phản chiếu kính, vẽ sau cùng. */
export function DialGlass({ id }: { id: string }) {
  return <ellipse cx={C} cy={62} rx={78} ry={52} fill={`url(#${id}-glass)`} pointerEvents="none" />;
}

export function Hub() {
  return (
    <>
      <circle cx={C} cy={C} r={10} fill="#0c0c0e" stroke="#3a3a40" strokeWidth={2} />
      <circle cx={C} cy={C} r={3} fill="#2a2a2e" />
    </>
  );
}
