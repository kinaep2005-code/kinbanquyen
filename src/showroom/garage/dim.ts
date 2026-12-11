import { useEffect, useMemo } from "react";
import * as THREE from "three";

/**
 * Độ sáng đèn trong phòng 0..1 (intro: tối hẳn rồi bật từng dãy; bấm CHƠI: tối bớt cho đèn xe nổi lên).
 * Mỗi đèn / vật liệu phát sáng đăng ký một hàm nhận độ sáng, cảnh gọi tất cả mỗi khung hình.
 */
export const room = { k: 1 };
/** độ sáng riêng của dàn đèn rọi trong màn mở đầu (< 0 = theo đèn phòng như thường) */
export const spotIntro = { k: -1 };
const dimmers = new Set<(k: number) => void>();
let lastK = -1;

export function applyDim(force = false) {
  if (!force && Math.abs(room.k - lastK) < 1e-4) return;
  lastK = room.k;
  for (const f of dimmers) f(room.k);
}

export function useDim(fn: (k: number) => void, deps: unknown[] = []) {
  useEffect(() => {
    dimmers.add(fn);
    fn(room.k);
    return () => void dimmers.delete(fn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** Vật liệu đèn (sáng hơn 1 để có quầng bloom), tự tối theo đèn phòng. */
export function useLamp(rgb: [number, number, number], opts: THREE.MeshBasicMaterialParameters = {}) {
  const m = useMemo(
    () => new THREE.MeshBasicMaterial({ color: new THREE.Color(...rgb), toneMapped: false, ...opts }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useDim((k) => m.color.setRGB(rgb[0] * k, rgb[1] * k, rgb[2] * k), [m]);
  useEffect(() => () => m.dispose(), [m]);
  return m;
}
