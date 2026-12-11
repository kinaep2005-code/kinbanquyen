import * as THREE from "three";

/*
 * Va chạm khi đi dạo / bay. Hộp thẳng trục [x0, y0, z0, x1, y1, z1] liên tiếp:
 *  - boxes: tường, kính, mái, bậc thang, đồ nội thất… — chặn ngang, và mặt trên là chỗ đứng được (bậc, sàn tầng trên)
 *  - walls: mặt nước hồ bơi — chỉ chặn ngang, không đứng lên được
 */
export const walkSolids: { boxes: Float32Array<ArrayBufferLike>; walls: Float32Array<ArrayBufferLike> } = {
  boxes: new Float32Array(0),
  walls: new Float32Array(0),
};

const R = 0.26; // bán kính "thân người" quanh camera
export const STEP = 0.3; // bước lên được bậc / gờ thấp hơn mức này
export const BODY = 1.75; // chiều cao thân (chân → đỉnh đầu)

function hitList(b: Float32Array<ArrayBufferLike>, x: number, z: number, feet: number, head: number, fx: number, fz: number) {
  for (let i = 0; i < b.length; i += 6) {
    if (b[i + 4] <= feet + STEP || b[i + 1] >= head) continue;
    const x0 = b[i] - R, z0 = b[i + 2] - R, x1 = b[i + 3] + R, z1 = b[i + 5] + R;
    if (x <= x0 || x >= x1 || z <= z0 || z >= z1) continue;
    // đang kẹt sẵn trong hộp này (vd. vừa hạ xuống sát tường) → cho đi ra
    if (fx > x0 && fx < x1 && fz > z0 && fz < z1) continue;
    return true;
  }
  return false;
}
const hits = (x: number, z: number, feet: number, head: number, fx: number, fz: number) =>
  hitList(walkSolids.boxes, x, z, feet, head, fx, fz) || hitList(walkSolids.walls, x, z, feet, head, fx, fz);

/** dời theo mv (ngang), chặn từng trục để trượt dọc tường; ghi bước dời thật vào mv */
export function slideMove(from: THREE.Vector3, mv: THREE.Vector3, feet: number) {
  const head = feet + BODY;
  const x = from.x, z = from.z;
  if (hits(x + mv.x, z, feet, head, x, z)) mv.x = 0;
  if (hits(x + mv.x, z + mv.z, feet, head, x + mv.x, z)) mv.z = 0;
  return mv;
}

/** mặt sàn cao nhất dưới chân (bước lên được), mặc định mặt đất 0 */
export function floorAt(x: number, z: number, feet: number) {
  const b = walkSolids.boxes;
  let f = 0;
  const r = 0.12;
  for (let i = 0; i < b.length; i += 6) {
    const top = b[i + 4];
    if (top <= f || top > feet + STEP) continue;
    if (x < b[i] - r || x > b[i + 3] + r || z < b[i + 2] - r || z > b[i + 5] + r) continue;
    f = top;
  }
  return f;
}

/** trần gần nhất phía trên đầu (để bay lên không chui qua sàn / mái) */
export function ceilAt(x: number, z: number, head: number) {
  const b = walkSolids.boxes;
  let c = Infinity;
  for (let i = 0; i < b.length; i += 6) {
    const bot = b[i + 1];
    if (bot < head - 0.05 || bot >= c) continue;
    if (x < b[i] - 0.1 || x > b[i + 3] + 0.1 || z < b[i + 2] - 0.1 || z > b[i + 5] + 0.1) continue;
    c = bot;
  }
  return c;
}
