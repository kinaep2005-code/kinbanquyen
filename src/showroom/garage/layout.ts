import * as THREE from "three";

/* Kích thước phòng trưng bày (đơn vị ~ mét). Bục trung tâm đặt ở gốc toạ độ. */
export const CEIL = 4.2;
export const POD_R = 3.1;
export const POD_H = 0.16;
export const PLINTH_R = 2.75;
export const PLINTH_H = 0.05;
export const RED = new THREE.Color("#ff4655");
/** tâm cửa kính trượt trên mặt tiền (lối ra sân vườn) */
export const DOOR_X = 3.2;
/** lớp chi tiết nhỏ của xe (ốc, logo, nội thất vụn): camera chính thấy, ảnh phản chiếu dưới sàn bỏ qua cho nhẹ */
export const DETAIL_LAYER = 2;

export type Room = { x0: number; x1: number; z0: number; z1: number };

/**
 * Một chỗ đỗ xe. yaw: góc xoay xe (đầu xe theo trục +x của mẫu xe), view: hướng camera mặc định
 * nhìn vào xe (góc phương vị quanh xe, 0 = phía +z).
 */
export type Spot = { x: number; z: number; yaw: number; view: number; main: boolean; y: number };

const ROW0 = -2.0; // hàng xe đầu tiên hai bên bục
const GAP = 5.4; // khoảng cách giữa các hàng
const SIDE_X = 7.4;

/** Đầu xe hướng về điểm (tx, tz) */
const yawTo = (x: number, z: number, tx: number, tz: number) => Math.atan2(-(tz - z), tx - x);

/**
 * Bố cục: xe giữa trên bục tròn trước màn hình LED, các xe khác đỗ hai bên thành từng hàng,
 * đầu xe chếch về giữa phòng. Phòng dài thêm khi có nhiều xe.
 */
export function makeLayout(others: number): { spots: Spot[]; room: Room } {
  const main: Spot = { x: 0, z: 0, yaw: -1.2, view: 0.95, main: true, y: POD_H };
  const spots: Spot[] = [main];
  for (let i = 0; i < others; i++) {
    const r = Math.floor(i / 2);
    const s = i % 2 === 0 ? -1 : 1;
    const x = s * SIDE_X;
    const z = ROW0 + r * GAP;
    const yaw = yawTo(x, z, 0, z + 6.5);
    const nose = Math.atan2(Math.cos(yaw), -Math.sin(yaw)); // hướng đầu xe theo góc phương vị
    spots.push({ x, z, yaw, view: nose - s * 0.42, main: false, y: PLINTH_H });
  }
  const rows = Math.max(1, Math.ceil(others / 2));
  const zLast = ROW0 + (rows - 1) * GAP;
  return { spots, room: { x0: -11, x1: 11, z0: -9.2, z1: Math.max(9.6, zLast + 8.6) } };
}

/** Hướng (x, z) từ góc phương vị */
export const dirOf = (az: number) => new THREE.Vector3(Math.sin(az), 0, Math.cos(az));
