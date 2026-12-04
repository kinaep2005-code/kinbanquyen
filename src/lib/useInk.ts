import { useLayoutEffect, useRef, useState } from "react";

/**
 * Vạch chân trượt theo tab đang chọn: đo vị trí tab có class .is-active trong khung rồi trả về style
 * cho thanh vạch (dịch chuyển bằng transform nên mượt). Đo lại khi đổi tab, đổi kích thước, font tải xong.
 */
export function useInk<T extends HTMLElement>(dep: unknown) {
  const ref = useRef<T>(null);
  const [ink, setInk] = useState({ x: 0, w: 0, ready: false });
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const measure = () => {
      const el = box.querySelector<HTMLElement>(".is-active");
      if (!el) return;
      const pad = 14;
      setInk({ x: el.offsetLeft + pad, w: Math.max(0, el.offsetWidth - pad * 2), ready: true });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    box.querySelectorAll("*").forEach((c) => c instanceof HTMLElement && c.matches(".tab") && ro.observe(c));
    document.fonts?.ready.then(measure).catch(() => {});
    return () => ro.disconnect();
  }, [dep]);
  const style = { transform: `translateX(${ink.x}px)`, width: ink.w, opacity: ink.w ? 1 : 0 } as const;
  return { ref, style };
}
