import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { V, at, placed, rbox, tube, worldUV, slabGeo } from "./core";
import type { Kit } from "./kit";

/*
 * Nội thất ngoài trời làm từng chi tiết: khung gỗ teak có nan, nệm phồng có đường viền chỉ,
 * gối mềm bóp góc, ghế nằm đúc nguyên khối đặt trong hồ cạn, bàn lửa có kính chắn gió và hạt đá.
 */

/** làm mượt pháp tuyến sau khi biến dạng (gộp đỉnh theo vị trí) */
function smooth(g: THREE.BufferGeometry) {
  g.deleteAttribute("normal");
  g.deleteAttribute("uv");
  const m = mergeVertices(g, 1e-4);
  m.computeVertexNormals();
  return m;
}

/** nệm: khối bo tròn, mặt trên phồng giữa, kèm đường viền chỉ quanh mép trên và dưới */
export function cushion(w: number, h: number, d: number, bulge = 0.025, rad = 0.035) {
  const g = rbox(w, h, d, rad, 4);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const nx = Math.min(1, Math.abs(x) / (w / 2)), nz = Math.min(1, Math.abs(z) / (d / 2));
    const f = (1 - nx * nx) * (1 - nz * nz);
    p.setY(i, y + (y > 0 ? bulge * f : -bulge * 0.35 * f));
    // hông nệm hơi phình ra
    const fy = 1 - Math.pow(y / (h / 2), 2);
    p.setX(i, x * (1 + 0.012 * fy));
    p.setZ(i, z * (1 + 0.012 * fy));
  }
  const body = smooth(g);
  const pipes: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const y = s * (h / 2 - rad * 0.35);
    const ins = rad * 0.32, rc = rad * 0.7;
    const a = w / 2 - ins, b = d / 2 - ins;
    const pts: THREE.Vector3[] = [];
    const corner = (cx: number, cz: number, a0: number) => {
      for (let k = 0; k <= 3; k++) {
        const t = a0 + (k / 3) * (Math.PI / 2);
        pts.push(V(cx + Math.cos(t) * rc, y, cz + Math.sin(t) * rc));
      }
    };
    corner(a - rc, b - rc, 0);
    corner(-a + rc, b - rc, Math.PI / 2);
    corner(-a + rc, -b + rc, Math.PI);
    corner(a - rc, -b + rc, Math.PI * 1.5);
    pipes.push(tube(pts, 0.0065, 0.0065, 5, 0.1, { closed: true, segLen: 0.06 }));
  }
  return { body, pipes };
}

/** gối ôm: hai mặt phồng, bốn góc bóp nhọn */
export function pillow(w: number, h: number, t: number) {
  const g = rbox(w, h, t, t * 0.45, 5);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const nx = Math.min(1, Math.abs(x) / (w / 2)), ny = Math.min(1, Math.abs(y) / (h / 2));
    const f = (1 - nx * nx) * (1 - ny * ny);
    p.setZ(i, z * (0.35 + 1.25 * f));
    const pinch = 1 - 0.07 * (1 - f);
    p.setX(i, x * pinch);
    p.setY(i, y * pinch);
  }
  return smooth(g);
}

function addCushion(k: Kit, m: THREE.Matrix4, c: { body: THREE.BufferGeometry; pipes: THREE.BufferGeometry[] }, color: string, pipe?: string) {
  k.B.fabric.add(placed(c.body, m), color, { dirK: 0.6, vary: 0.02, seed: Math.floor(k.r() * 1e5) });
  for (const p of c.pipes) k.B.fabric.add(placed(p, m), pipe ?? color, { dirK: 0.5 });
}

const M = (m: THREE.Matrix4, local: THREE.Matrix4) => m.clone().multiply(local);
const T = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);
const RZ = (a: number) => new THREE.Matrix4().makeRotationZ(a);
const RX = (a: number) => new THREE.Matrix4().makeRotationX(a);
const RY = (a: number) => new THREE.Matrix4().makeRotationY(a);

/** ghế nằm khung teak: hai thanh dọc, nan ngang, lưng ngả có nan, bánh xe đầu ghế, nệm có viền và gối */
export function teakLounger(k: Kit, m: THREE.Matrix4, cushionCol = "#efece5", pillowCol?: string) {
  const W = k.B.teak;
  const wood = "#c9a47f";
  const o = { vary: 0.06, seed: Math.floor(k.r() * 1e5) };
  for (const s of [-1, 1]) {
    W.add(placed(rbox(2.0, 0.06, 0.045, 0.012), M(m, T(0, 0.27, s * 0.335))), wood, o);
    for (const x of [-0.92, 0.55]) W.add(placed(rbox(0.05, 0.26, 0.05, 0.01), M(m, T(x, 0.13, s * 0.335))), wood, o);
    // bánh xe ở đầu ghế
    const wheel = new THREE.CylinderGeometry(0.085, 0.085, 0.03, 18).rotateX(Math.PI / 2);
    k.B.dark.add(placed(wheel, M(m, T(0.88, 0.085, s * 0.38))), "#2a2a2c");
    k.B.metal.add(placed(new THREE.CylinderGeometry(0.02, 0.02, 0.034, 10).rotateX(Math.PI / 2), M(m, T(0.88, 0.085, s * 0.38))), "#c8ccd0");
  }
  // nan phần ngồi
  for (let i = 0; i < 15; i++) {
    const x = -0.95 + i * 0.087;
    W.add(placed(rbox(0.065, 0.022, 0.64, 0.006), M(m, T(x, 0.305, 0))), wood, { ...o, seed: o.seed + i });
  }
  // lưng ngả 48°: khung + nan
  const back = M(m, T(0.36, 0.3, 0).multiply(RZ(0.84)));
  for (const s of [-1, 1]) W.add(placed(rbox(0.75, 0.04, 0.04, 0.01).translate(0.37, 0, s * 0.3), back), wood, o);
  for (let i = 0; i < 9; i++) W.add(placed(rbox(0.06, 0.02, 0.6, 0.006).translate(0.04 + i * 0.085, 0.025, 0), back), wood, { ...o, seed: o.seed + 50 + i });
  // chân chống lưng
  W.add(placed(rbox(0.04, 0.3, 0.5, 0.008), M(m, T(0.62, 0.42, 0).multiply(RZ(-0.5)))), wood, o);
  // nệm
  addCushion(k, M(m, T(-0.36, 0.355, 0)), cushion(1.22, 0.075, 0.63, 0.018, 0.03), cushionCol, "#d9d5cc");
  addCushion(k, M(back, T(0.4, 0.06, 0)), cushion(0.78, 0.07, 0.63, 0.018, 0.03), cushionCol, "#d9d5cc");
  if (pillowCol) k.B.fabric.add(placed(pillow(0.42, 0.28, 0.13), M(back, T(0.55, 0.16, 0).multiply(RX(0)).multiply(RY(Math.PI / 2)).multiply(RX(-0.25)))), pillowCol, { dirK: 0.5 });
}

/** ghế nằm đúc nguyên khối màu trắng (đặt trong hồ cạn) */
export function ledgeLounger(k: Kit, m: THREE.Matrix4) {
  const s = new THREE.Shape();
  s.moveTo(-0.92, 0);
  s.lineTo(0.78, 0);
  s.quadraticCurveTo(0.9, 0.02, 0.92, 0.12);
  s.lineTo(0.95, 0.6);
  s.quadraticCurveTo(0.95, 0.68, 0.87, 0.66);
  s.bezierCurveTo(0.62, 0.55, 0.42, 0.33, 0.18, 0.3);
  s.lineTo(-0.82, 0.27);
  s.quadraticCurveTo(-0.92, 0.27, -0.92, 0.18);
  s.lineTo(-0.92, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.62, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.035, bevelSegments: 4, curveSegments: 16 });
  g.translate(0, 0, -0.31);
  k.B.gloss.add(placed(g, m), "#f1f0ec", { vary: 0.01 });
}

/** sofa ngoài trời: khung teak tay vịn nan đứng, nệm ngồi + nệm tựa phồng có viền, gối ôm */
export function sofa(k: Kit, m: THREE.Matrix4, len: number, pillows: string[] = ["#2f5f93", "#e0d8c8"]) {
  const W = k.B.teak, wood = "#c4a07c";
  const o = { vary: 0.05, seed: Math.floor(k.r() * 1e5) };
  // đế và khung
  W.add(placed(rbox(len + 0.24, 0.07, 0.9, 0.015), M(m, T(0, 0.12, 0))), wood, o);
  for (const x of [-(len / 2 + 0.06), len / 2 + 0.06])
    for (const z of [-0.4, 0.4]) W.add(placed(rbox(0.07, 0.09, 0.07, 0.01), M(m, T(x, 0.045, z))), wood, o);
  W.add(placed(rbox(len, 0.62, 0.09, 0.015), M(m, T(0, 0.43, -0.4))), wood, o);
  for (const s of [-1, 1]) {
    const x = s * (len / 2 + 0.06);
    W.add(placed(rbox(0.12, 0.05, 0.92, 0.015), M(m, T(x, 0.62, 0))), wood, o);
    for (const z of [-0.42, 0.42]) W.add(placed(rbox(0.12, 0.5, 0.06, 0.012), M(m, T(x, 0.36, z))), wood, o);
    for (let i = 0; i < 7; i++) W.add(placed(rbox(0.03, 0.42, 0.055, 0.006), M(m, T(x, 0.38, -0.33 + i * 0.11))), wood, { ...o, seed: o.seed + i });
  }
  const n = Math.max(1, Math.round(len / 0.78)), w = len / n;
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + w * (i + 0.5);
    addCushion(k, M(m, T(x, 0.25, 0.04)), cushion(w - 0.015, 0.17, 0.8, 0.03, 0.05), "#ece8df", "#ddd8cd");
    addCushion(k, M(m, T(x, 0.6, -0.27).multiply(RX(-0.2)).multiply(RX(Math.PI / 2))), cushion(w - 0.02, 0.16, 0.5, 0.035, 0.06), "#e8e4da", "#d8d2c6");
  }
  pillows.forEach((c, i) => {
    const s = i % 2 ? 1 : -1;
    const px = s * (len / 2 - 0.28 - Math.floor(i / 2) * 0.32);
    k.B.fabric.add(placed(pillow(0.45, 0.45, 0.15), M(m, T(px, 0.58, -0.12).multiply(RY(s * 0.25)).multiply(RX(-0.3)))), c, { dirK: 0.5 });
  });
}

/** bàn ăn teak mặt ván + ghế có nan tựa và nệm ngồi */
export function dining(k: Kit, x: number, z: number, yaw = 0) {
  const m = at(x, 0, z, yaw);
  const W = k.B.teak, wood = "#c4a07c";
  const o = { vary: 0.06, seed: Math.floor(k.r() * 1e5) };
  for (let i = 0; i < 7; i++) W.add(placed(rbox(2.4, 0.04, 0.135, 0.008), M(m, T(0, 0.74, -0.45 + i * 0.15))), wood, { ...o, seed: o.seed + i });
  W.add(placed(rbox(2.2, 0.08, 0.06, 0.01), M(m, T(0, 0.68, -0.38))), wood, o);
  W.add(placed(rbox(2.2, 0.08, 0.06, 0.01), M(m, T(0, 0.68, 0.38))), wood, o);
  for (const [lx, lz] of [[-1.05, -0.4], [-1.05, 0.4], [1.05, -0.4], [1.05, 0.4]]) W.add(placed(rbox(0.08, 0.72, 0.08, 0.012), M(m, T(lx, 0.36, lz))), wood, o);
  for (const s of [-1, 1])
    for (const kx of [-0.75, 0, 0.75]) {
      const c = M(m, T(kx, 0, s * 0.82).multiply(RY(s > 0 ? Math.PI : 0)));
      for (const [lx, lz] of [[-0.21, -0.2], [0.21, -0.2], [-0.21, 0.2], [0.21, 0.2]]) W.add(placed(rbox(0.045, 0.44, 0.045, 0.008), M(c, T(lx, 0.22, lz))), wood, o);
      for (let i = 0; i < 6; i++) W.add(placed(rbox(0.46, 0.022, 0.06, 0.006), M(c, T(0, 0.44, -0.19 + i * 0.076))), wood, o);
      for (const lx of [-0.21, 0.21]) W.add(placed(rbox(0.045, 0.46, 0.045, 0.008), M(c, T(lx, 0.66, -0.22).multiply(RX(-0.12)))), wood, o);
      for (let i = 0; i < 4; i++) W.add(placed(rbox(0.42, 0.06, 0.02, 0.006), M(c, T(0, 0.58 + i * 0.09, -0.235).multiply(RX(-0.12)))), wood, o);
      addCushion(k, M(c, T(0, 0.485, 0.01)), cushion(0.44, 0.05, 0.42, 0.012, 0.022), "#ebe7de");
    }
}

/** bàn lửa: khối đá sẫm, máng đốt, kính chắn gió, hạt thuỷ tinh */
export function fireTable(k: Kit, x: number, y: number, z: number) {
  k.B.granite.add(worldUV(slabGeo(1.25, 0.65, 0.32, 0.02).translate(x, y + 0.32, z)), "#ffffff", { vary: 0.03 });
  k.B.dark.add(worldUV(new THREE.BoxGeometry(1.0, 0.02, 0.42).translate(x, y + 0.31, z)), "#121214");
  // hạt thuỷ tinh đen ánh xanh
  const beads: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 220; i++) {
    const g = new THREE.IcosahedronGeometry(0.012 + k.r() * 0.01, 0);
    g.translate(x + (k.r() - 0.5) * 0.95, y + 0.325 + k.r() * 0.01, z + (k.r() - 0.5) * 0.38);
    beads.push(g);
  }
  for (const b of beads) k.B.gloss.add(b, "#1b2a33", { jitter: 0.3 });
  for (const s of [-1, 1]) {
    k.glass.push(worldUV(new THREE.BoxGeometry(1.08, 0.2, 0.008).translate(x, y + 0.42, z + s * 0.24)));
  }
  for (const s of [-1, 1]) k.glass.push(worldUV(new THREE.BoxGeometry(0.008, 0.2, 0.48).translate(x + s * 0.54, y + 0.42, z)));
}

/** thảm ngoài trời dệt sợi, viền đậm */
export function rug(k: Kit, x0: number, z0: number, x1: number, z1: number, y: number) {
  k.B.fabric.add(worldUV(rbox(x1 - x0, 0.012, z1 - z0, 0.005).translate((x0 + x1) / 2, y + 0.006, (z0 + z1) / 2)), "#b7ab95", { dirK: 0.4 });
  const b = 0.12;
  for (const [a, d, c, e] of [[x0, z0, x1, z0 + b], [x0, z1 - b, x1, z1], [x0, z0 + b, x0 + b, z1 - b], [x1 - b, z0 + b, x1, z1 - b]])
    k.B.fabric.add(worldUV(new THREE.BoxGeometry(c - a, 0.002, e - d).translate((a + c) / 2, y + 0.013, (d + e) / 2)), "#4a4237", { dirK: 0.4 });
}

/** đèn lồng teak có nến sáng */
export function lantern(k: Kit, x: number, y: number, z: number, h = 0.55) {
  const wood = "#7d5b3e";
  k.B.teakDark.add(worldUV(rbox(0.3, 0.03, 0.3, 0.008).translate(x, y + 0.015, z)), wood);
  k.B.teakDark.add(worldUV(rbox(0.32, 0.04, 0.32, 0.008).translate(x, y + h, z)), wood);
  for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) k.B.teakDark.add(worldUV(rbox(0.025, h, 0.025, 0.005).translate(x + a * 0.135, y + h / 2, z + b * 0.135)), wood);
  k.glass.push(worldUV(new THREE.BoxGeometry(0.26, h - 0.05, 0.26).translate(x, y + h / 2, z)));
  k.B.glow.add(new THREE.CylinderGeometry(0.04, 0.04, 0.12, 12).translate(x, y + 0.09, z), new THREE.Color(1.6, 1.15, 0.7), { flat: true });
  k.B.glow.add(new THREE.SphereGeometry(0.018, 8, 6).scale(1, 1.6, 1).translate(x, y + 0.175, z), new THREE.Color(6, 3.6, 1.4), { flat: true });
}

/** đôn tròn bê tông (bàn phụ) */
export function stool(k: Kit, x: number, y: number, z: number) {
  const pts: THREE.Vector2[] = [];
  const prof: [number, number][] = [[0, 0], [0.2, 0], [0.215, 0.01], [0.18, 0.2], [0.215, 0.405], [0.2, 0.42], [0, 0.42]];
  for (const [a, b] of prof) pts.push(new THREE.Vector2(a, b));
  k.B.concrete.add(worldUV(new THREE.LatheGeometry(pts, 28).translate(x, y, z)), "#d8d2c6", { vary: 0.03 });
}
