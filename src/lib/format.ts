export const GB = 1024 ** 3;

/** byte/giây → Mbps */
export const toMbps = (bytesPerSec: number) => (bytesPerSec * 8) / 1e6;

export function formatDuration(totalSec: number) {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(m)}:${pad(sec)}`;
}

export function formatMbps(bytesPerSec: number) {
  const v = toMbps(bytesPerSec);
  return v >= 10 ? v.toFixed(0) : v.toFixed(1);
}
