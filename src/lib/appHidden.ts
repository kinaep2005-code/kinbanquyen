/**
 * Cửa sổ đã bị ẩn xuống khay (bấm X) hay chưa. Khi ẩn: ngừng vẽ 3D và tắt hẳn mọi tiếng hiệu ứng,
 * tiếng ngoài vườn (mưa, chim, dế…). Rust báo qua sự kiện "window-hidden" / "window-shown"; nút X cũng
 * báo ngay lúc bấm để không phải chờ.
 */
import { listen } from "@tauri-apps/api/event";
import { isTauri } from "./env";

let hidden = false;
const subs = new Set<(h: boolean) => void>();

export const isAppHidden = () => hidden;
export function setAppHidden(h: boolean) {
  if (h === hidden) return;
  hidden = h;
  for (const f of subs) f(h);
}
export function onAppHidden(f: (h: boolean) => void) {
  subs.add(f);
  return () => void subs.delete(f);
}

if (isTauri) {
  listen("window-hidden", () => setAppHidden(true)).catch(() => {});
  listen("window-shown", () => setAppHidden(false)).catch(() => {});
}
// khôi phục từ khay bằng cách khác (Alt+Tab, mở lại app): cửa sổ được focus lại thì coi như đã hiện
if (typeof window !== "undefined") {
  window.addEventListener("focus", () => setAppHidden(false));
  document.addEventListener("visibilitychange", () => setAppHidden(document.visibilityState === "hidden"));
}
