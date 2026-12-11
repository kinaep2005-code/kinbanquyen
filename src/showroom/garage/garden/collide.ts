import * as THREE from "three";

/*
 * Va chạm khi đi dạo / bay: các khối đặc của biệt thự và khu vườn (tường, bậc tam cấp cao, bồn cây, đồ nội
 * thất…) dưới dạng hộp thẳng trục [x0, y0, z0, x1, y1, z1]. Kính không tính (đi xuyên kính được như trước),
 * chỉ không cho chui vào trong tường — chui vào trong khối tường thì màn hình tối đen, đi tiếp cũng không ra.
 */
export const walkSolids: { boxes: Float32Array<ArrayBufferLike> } = { boxes: new Float32Array(0) };

const R = 0.3; // bán kính "thân người" quanh camera
const STEP = 0.9; // bước qua được bậc / gờ thấp hơn mức này

/** có chạm hộp nào không (bỏ qua hộp đang đứng sẵn bên trong — để ra được nếu lỡ kẹt) */
function hits(x: number, z: number, feet: number, head: number, fx: number, fz: number) {
  const b = walkSolids.boxes;
  for (let i = 0; i < b.length; i += 6) {
    if (b[i + 4] < feet + STEP || b[i + 1] > head) continue;
    const x0 = b[i] - R, z0 = b[i + 2] - R, x1 = b[i + 3] + R, z1 = b[i + 5] + R;
    if (x < x0 || x > x1 || z < z0 || z > z1) continue;
    if (fx >= x0 && fx <= x1 && fz >= z0 && fz <= z1) continue;
    return true;
  }
  return false;
}

/**
 * Dời `from` theo `mv` (mặt phẳng ngang), chặn theo từng trục để trượt dọc tường thay vì dính cứng.
 * eye: độ cao mắt (đang bay thì cao), trả về bước dời thật sự (ghi vào mv).
 */
export function slideMove(from: THREE.Vector3, mv: THREE.Vector3, eye: number) {
  if (!walkSolids.boxes.length) return mv;
  const feet = eye - 1.6, head = eye + 0.25;
  const x = from.x, z = from.z;
  if (hits(x + mv.x, z, feet, head, x, z)) mv.x = 0;
  if (hits(x + mv.x, z + mv.z, feet, head, x + mv.x, z)) mv.z = 0;
  return mv;
}
