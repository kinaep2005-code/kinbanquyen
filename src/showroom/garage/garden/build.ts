import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CEIL as GCEIL, DOOR_X, type Room } from "../layout";
import { Baker, HOME, Occluders, POOL, FIRE, WARM, V, at, box, fbm, rbox, rng, shiftUV, slabGeo, slicer, worldUV, type Up } from "./core";
import { BIN_NAMES, makeBins, type BinName, type Kit } from "./kit";
import { agave, boulder, boxBall, cypress, eucalyptus, fanPalm, grassClump, olive, shrub } from "./plants";
import { cushion, fireTable, lantern, ledgeLounger, pillow, rug, sofa, stool, teakLounger } from "./furniture";
import { loadModels, place } from "./models";
import type { PoolSpec } from "./water";

/*
 * Một góc biệt thự trên sườn đồi lúc chạng vạng, nhìn qua vách kính của gara:
 *  - sân hiên lát từng phiến đá vôi 1.2 × 0.6 m có vát cạnh và mạch ron, hồ bơi chính hình chữ L;
 *  - các tầng nước bậc thang ốp từng tấm đá đen gân sóng: hồ trên tràn thành màn nước xuống hồ chính,
 *    hố ngồi trũng giữa mặt nước có bàn lửa, bể sục sủi bọt, dãy vòi phun vồng xuống hồ,
 *    hồ cạn tầng hai có ghế nằm đúc đặt trong nước;
 *  - bậc đá mũi bậc có LED, lan can kính chân inox, tường chắn bê tông đổ khuôn ván có lỗ ty;
 *  - đồi cây bụi, bạch đàn thân trắng, cau dầu; cánh nhà kính sáng đèn bên kia hồ.
 */

export type GardenData = {
  geos: Record<BinName, THREE.BufferGeometry>;
  glass: THREE.BufferGeometry;
  water: { spec: PoolSpec; geo: THREE.BufferGeometry }[];
  sheets: THREE.BufferGeometry;
  jets: THREE.BufferGeometry;
  flames: THREE.BufferGeometry;
  particles: THREE.BufferGeometry;
  probe: THREE.Vector3;
  bmin: THREE.Vector3;
  bmax: THREE.Vector3;
  center: THREE.Vector3;
  shelters: [number, number, number, number][];
  /** khối đặc để va chạm khi đi dạo: [x0, y0, z0, x1, y1, z1] liên tiếp */
  solids: Float32Array;
  /** chỉ chặn ngang, không đứng lên được (mặt nước hồ bơi) */
  walls: Float32Array;
  /** nội thất mẫu thật: hình đã nướng + vật liệu gốc của mẫu (ảnh màu, pháp tuyến, độ nhám) */
  models: { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial }[];
};

const LIME = "#d3cdc0";
const CONC = "#d0cbc2";

/** bỏ phần hộp nằm trong vùng khoét (chia theo mặt phẳng ngang, giữ nguyên chiều cao) */
function carveBox(b: THREE.Box3, carve: [number, number, number, number, number, number][]): number[] {
  let parts: number[][] = [[b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z]];
  for (const [cx0, cz0, cx1, cz1, cy0, cy1] of carve) {
    const next: number[][] = [];
    for (const p of parts) {
      const [x0, y0, z0, x1, y1, z1] = p;
      const ix0 = Math.max(x0, cx0), ix1 = Math.min(x1, cx1), iz0 = Math.max(z0, cz0), iz1 = Math.min(z1, cz1);
      if (ix0 >= ix1 || iz0 >= iz1 || y0 < cy0 || y1 > cy1) { next.push(p); continue; }
      if (x0 < ix0) next.push([x0, y0, z0, ix0, y1, z1]);
      if (ix1 < x1) next.push([ix1, y0, z0, x1, y1, z1]);
      if (z0 < iz0) next.push([ix0, y0, z0, ix1, y1, iz0]);
      if (iz1 < z1) next.push([ix0, y0, iz1, ix1, y1, z1]);
    }
    parts = next;
  }
  return parts.flat();
}

export async function buildGarden(room: Room): Promise<GardenData> {
  const yieldFn = slicer(12);
  const X = room.x1, XL = room.x0, Z0 = room.z0, Z1 = room.z1;
  HOME.set((XL + X) / 2, 0, (Z0 + Z1) / 2);
  const PX0 = X + 3.2; // mép hồ chính phía nhà
  const PX1 = X + 8.2; // mặt đá đen tầng 1
  const TX2 = X + 13; // mặt đá đen tầng 2
  const WX = X + 19.5; // tường chắn bê tông
  const T1 = 0.85, T2 = 2.0;
  const ZA = Z0 - 12, ZB = Z1 + 19;
  const FZ0 = Z1 + 3.2, FZ1 = Z1 + 8.2, FX0 = XL + 2;
  const Zm = (Z0 + Z1) / 2;
  const zs = Zm - 8;
  const STEPS = 25, RISE = 0.17, RUN = 0.31;
  const zEnd = zs + STEPS * RUN;
  const FW = 3.5;
  const wallTop = (z: number) => Math.max(3.2, Math.min(3.2 + (z - zs) * 0.55, 9.5, FW + (ZB - z) * 0.55));
  const WZ0 = FZ1 + 2.8, WZ1 = ZB - 0.4, WX0 = XL - 6, WX1 = X - 4.5;
  const WY = -0.12; // mặt nước hồ chính

  const k: Kit = { B: makeBins(), ups: [], occ: new Occluders(), glass: [], r: rng(91), models: await loadModels(), modelBins: new Map() };
  const { B, occ } = k;
  const r = k.r;
  const ups: Up[] = k.ups;
  const up = (x: number, y: number, z: number, kk: number, c = WARM, rad = 9, dir?: THREE.Vector3, cone?: number) =>
    ups.push({ p: V(x, y, z), k: kk, c, r: rad, dir: dir?.clone().normalize(), cone });
  const glow = (g: THREE.BufferGeometry, rgb: [number, number, number]) => B.glow.add(g, new THREE.Color(...rgb), { flat: true });
  const LED: [number, number, number] = [3.2, 2.3, 1.4];
  const solid = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => occ.add(x0, y0, z0, x1, y1, z1);
  // va chạm khi đi dạo, không tính vào bóng đổ: kính, bậc cầu thang trong nhà, mặt hồ
  const walkB: number[] = [], wetB: number[] = [];
  const wblock = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => walkB.push(x0, y0, z0, x1, y1, z1);
  const wet = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number) => wetB.push(x0, y0, z0, x1, y1, z1);
  /** vùng khoét khỏi khối đặc khi đi dạo (ô cầu thang xuyên sàn tầng trên): [x0, z0, x1, z1, y0, y1] */
  const carve: [number, number, number, number, number, number][] = [];

  /* ================= ánh sáng ================= */
  for (let z = Z0 + 1; z < Z1; z += 2.5) up(X + 0.3, 1.6, z, 1.25, WARM, 9, V(1, -0.35, 0), -0.1); // ánh đèn gara hắt ra qua kính
  for (let x = XL + 1; x < X; x += 2.5) up(x, 1.6, Z1 + 0.3, 1.25, WARM, 9, V(0, -0.35, 1), -0.1);
  // gara toàn kính: ánh đèn hắt ra cả hai sân trong phía sau và bên trái
  for (let z = Z0 + 1; z < Z1; z += 2.5) up(XL - 0.3, 1.6, z, 1.25, WARM, 7, V(-1, -0.35, 0), -0.1);
  for (let x = XL + 1; x < X; x += 2.5) up(x, 1.6, Z0 - 0.3, 1.25, WARM, 7, V(0, -0.35, -1), -0.1);
  const lampsR: THREE.Vector3[] = [], lampsF: THREE.Vector3[] = [];
  for (let i = 0; i < 8; i++) {
    const z = Z0 - 6 + i * ((FZ0 - 1 - (Z0 - 6)) / 7);
    lampsR.push(V(PX0, -0.55, z));
    up(PX0 + 0.5, -0.1, z, 0.75, POOL, 4.5);
    up(PX1 - 0.4, -0.1, z, 1.1, POOL, 4.5);
  }
  for (let i = 0; i < 6; i++) {
    const x = FX0 + 2 + i * ((PX0 - 1 - FX0 - 2) / 5);
    lampsF.push(V(x, -0.55, FZ0));
    up(x, -0.1, FZ0 + 0.5, 0.75, POOL, 4.5);
  }
  const U = { x0: PX1, x1: TX2, z0: Zm - 7, z1: Zm + 1.4, y: T1 + 0.012 }; // hồ trên tầng 1
  const S = { x0: PX1, x1: TX2 - 0.4, z0: Zm + 1.8, z1: Zm + 5.4, y: T1 + 0.012 }; // bể sục
  const SS = { x0: TX2, x1: X + 16.5, z0: Zm - 6.6, z1: Zm - 3.4, y: T2 + 0.012 }; // hồ cạn tầng 2
  const L = { x0: PX1 + 0.7, x1: TX2 - 0.7, z0: Zm - 2.8, z1: Zm + 0.8 }; // hố ngồi trũng
  const LC = V((L.x0 + L.x1) / 2, 0.38, (L.z0 + L.z1) / 2);
  for (const z of [U.z0 + 1.5, U.z1 - 1.2]) up(TX2 - 0.4, U.y - 0.1, z, 0.9, POOL, 3.5);
  up(S.x1 - 0.4, S.y - 0.1, (S.z0 + S.z1) / 2, 1.1, POOL, 3.5);
  up(LC.x - 0.2, 0.8, LC.z, 2.4, FIRE, 5.5);
  for (let i = 1; i < STEPS; i += 2) up(X + 18.75, T2 + RISE * i + 0.02, zs + i * RUN - 0.06, 0.3, WARM, 2.2);
  const sconcesR: number[] = [];
  for (let z = ZA + 2; z < ZB - 1; z += 4.5) if (z < zs - 0.5 || z > zEnd + 2) sconcesR.push(z);
  for (const z of sconcesR) {
    up(WX - 0.25, T2 + 1.6, z, 1.5, WARM, 4.5, V(-0.25, -1, 0), 0.25);
    up(WX - 0.25, T2 + 1.9, z, 0.35, WARM, 3, V(-0.2, 1, 0), 0.3);
  }
  const sconcesF: number[] = [];
  for (let x = WX1 + 1.5; x < PX1; x += 4.5) sconcesF.push(x);
  for (const x of sconcesF) {
    up(x, 1.6, ZB - 0.25, 1.5, WARM, 4.5, V(0, -1, -0.25), 0.25);
    up(x, 1.9, ZB - 0.25, 0.35, WARM, 3, V(0, 1, -0.2), 0.3);
  }
  for (let x = WX0 + 1.5; x < WX1 - 1.6; x += 2.4) {
    up(x, 3.0, WZ0 + 1.6, 1.3, WARM, 7, V(0, -1, 0), -0.2);
    up(x, 6.3, WZ0 + 2.6, 1.0, WARM, 7, V(0, -1, 0), -0.2);
  }

  /** đèn thả cầu kính (mẫu thật) treo từ trần y0, dây dài len; bóng đèn sáng bên trong, nướng ánh sáng xuống dưới */
  /** sơn tường trong nhà: trắng ngà mịn */
  const PAINT = "#e7e1d7";
  const pendant = (x: number, y0: number, z: number, s = 1) => {
    const h = (k.models.get("modern_ceiling_lamp_01")?.size.y ?? 0.95) * s;
    place(k, "modern_ceiling_lamp_01", x, y0 - h, z, 0, s);
    glow(new THREE.SphereGeometry(0.05, 12, 8).translate(x, y0 - h + 0.16, z), [7, 5.4, 3.4]);
    up(x, y0 - h + 0.05, z, 1.1, WARM, 3.2, V(0, -1, 0), 0.0);
  };
  /** laptop mỏng màu bạc, màn hình sáng dịu */
  const laptopAt = (M: THREE.Matrix4) => {
    B.metal.add(box(-0.16, 0, -0.11, 0.16, 0.012, 0.11, 1).applyMatrix4(M), "#b9b9bd");
    const scr = new THREE.Matrix4().makeTranslation(0, 0.012, -0.11).multiply(new THREE.Matrix4().makeRotationX(-0.28));
    B.metal.add(box(-0.16, 0, -0.006, 0.16, 0.21, 0.0, 1).applyMatrix4(scr).applyMatrix4(M), "#b9b9bd");
    glow(new THREE.PlaneGeometry(0.29, 0.18).translate(0, 0.108, 0.001).applyMatrix4(scr).applyMatrix4(M), [0.55, 0.65, 0.85]);
  };
  /** đèn ngủ: chân gốm, chao vải sáng ấm */
  const bedLamp = (x: number, y: number, z: number) => {
    B.plain.add(new THREE.CylinderGeometry(0.06, 0.08, 0.26, 16).translate(x, y + 0.13, z), "#d9d2c5", { ray: false });
    glow(new THREE.CylinderGeometry(0.12, 0.15, 0.22, 20, 1, true).translate(x, y + 0.37, z), [2.8, 2.0, 1.1]);
    up(x, y + 0.4, z - 0.1, 0.9, WARM, 2.8);
  };

  /* ================= địa hình ================= */
  const rough = (x: number, z: number, d: number) => (fbm(x * 0.07, z * 0.07) - 0.5) * 5 * THREE.MathUtils.smoothstep(d, 0, 8);
  const Hh = (x: number, z: number) => {
    let h = -Infinity;
    if (x >= WX + 0.39) h = Math.max(h, wallTop(Math.min(Math.max(z, ZA), ZB)) - 0.3 + (x - WX - 0.4) * 0.5 + rough(x, z, x - WX - 0.4));
    if (z >= ZB + 0.39) h = Math.max(h, FW - 0.3 + (z - ZB - 0.4) * 0.45 + rough(x, z, z - ZB - 0.4));
    if (z <= ZA + 0.01) h = Math.max(h, 2.2 + (ZA - z) * 0.45 + rough(x, z, ZA - z));
    if (x <= XL - 7.99) h = Math.max(h, 0.6 + (XL - 8 - x) * 0.5 + rough(x, z, XL - 8 - x));
    return h === -Infinity ? 0 : h;
  };
  const patches: [number, number, number, number][] = [
    [WX + 0.4, WX + 75, ZA - 45, ZB + 75],
    [XL - 35, WX + 0.4, ZB + 0.4, ZB + 75],
    [X - 6, WX + 0.4, ZA - 45, ZA],
    [XL - 35, XL - 8, Z1 - 2, ZB + 0.4],
    // sườn đồi sau lưng biệt thự
    [XL - 35, XL - 8, ZA - 45, Z1 - 2],
    [XL - 8, X - 6, ZA - 45, ZA],
  ];
  const soil = new THREE.Color("#8b7c66"), damp = new THREE.Color("#5f6447");
  for (const [x0, x1, z0, z1] of patches) {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, Math.ceil((x1 - x0) / 1.2), Math.ceil((z1 - z0) / 1.2));
    g.rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) p.setY(i, Hh(p.getX(i), p.getZ(i)));
    g.computeVertexNormals();
    worldUV(g);
    B.terrain.add(g, "#a3a885", {
      ray: false, dirK: 0.5,
      tint: (q, c) => {
        const dry = THREE.MathUtils.smoothstep(fbm(q.x * 0.05 + 9, q.z * 0.05), 0.45, 0.75);
        c.lerp(new THREE.Color("#ae9f80"), dry * 0.6);
        // chỗ dốc: cỏ thưa, lộ đất đá; vệt ẩm tối dưới chân dốc
        const sl = Math.hypot(Hh(q.x + 0.6, q.z) - Hh(q.x - 0.6, q.z), Hh(q.x, q.z + 0.6) - Hh(q.x, q.z - 0.6)) / 1.2;
        c.lerp(soil, THREE.MathUtils.smoothstep(sl, 0.55, 1.0) * (0.45 + 0.35 * fbm(q.x * 0.4, q.z * 0.4)));
        c.lerp(damp, THREE.MathUtils.smoothstep(fbm(q.x * 0.18 + 3, q.z * 0.18 - 5), 0.58, 0.8) * 0.4);
      },
    });
  }

  /* ================= đá lát ================= */
  /** lát từng phiến đá (mạch so le), dưới là lớp vữa ron sẫm */
  /** giường đôi cao cấp. M: gốc tại chân tường đầu giường, +z hướng về cuối giường.
   *  vách ốp nan gỗ óc chó có LED hắt, đầu giường bọc nệm chần sọc, khung bọc vải trên chân lùi (giường như lơ lửng),
   *  nệm, chăn phủ rủ hai bên, mép chăn gập, khăn phủ chân giường, gối lớn + gối ngủ + gối trang trí */
  const luxBed = (M: THREE.Matrix4, accent: string) => {
    const P0 = (g: THREE.BufferGeometry) => worldUV(g.applyMatrix4(M));
    const UPH = "#cdc3b4", DUV = "#ece8e1", soft = { ray: false, dirK: 0.35 } as const;
    B.fabric.add(P0(box(-2.1, 0, 0.016, 2.1, 2.7, 0.024, 1)), "#2c2825", { ray: false, dirK: 0.2 });
    for (let x = -2.1; x < 2.09; x += 0.07) B.teakDark.add(P0(box(x + 0.012, 0, 0.024, x + 0.058, 2.7, 0.05, 1)), "#c39672", { ray: false, vary: 0.04 });
    glow(box(-2.1, 2.7, 0.016, 2.1, 2.712, 0.05, 1).applyMatrix4(M), [2.2, 1.7, 1.1]);
    const lp = new THREE.Vector3(0, 2.5, 0.3).applyMatrix4(M);
    up(lp.x, lp.y, lp.z, 0.55, WARM, 2.6, V(0, -1, 0), 0.1);
    for (let i = 0; i < 9; i++) B.fabric.add(P0(rbox(0.226, 0.82, 0.1, 0.045, 3).translate(-1.05 + 0.1167 + i * 0.2333, 0.95, 0.09)), UPH, soft);
    B.dark.add(box(-0.85, 0, 0.25, 0.85, 0.09, 2.1, 1).applyMatrix4(M), "#141210", { ray: false });
    B.fabric.add(P0(rbox(2.0, 0.27, 2.12, 0.05, 3).translate(0, 0.225, 1.2)), UPH, soft);
    B.fabric.add(P0(rbox(1.92, 0.22, 2.02, 0.07, 3).translate(0, 0.46, 1.19)), "#f3f0ea", soft);
    B.fabric.add(P0(rbox(2.0, 0.07, 1.62, 0.03, 3).translate(0, 0.6, 1.43)), DUV, soft);
    for (const sx of [-1, 1]) B.fabric.add(P0(rbox(0.035, 0.3, 1.62, 0.015).translate(sx * 1.0, 0.47, 1.43)), DUV, soft);
    B.fabric.add(P0(rbox(2.04, 0.3, 0.035, 0.015).translate(0, 0.47, 2.25)), DUV, soft);
    B.fabric.add(P0(rbox(2.0, 0.1, 0.34, 0.045, 3).translate(0, 0.64, 0.8)), "#f6f4f0", soft);
    B.fabric.add(P0(rbox(2.06, 0.035, 0.52, 0.014, 2).translate(0, 0.65, 1.88)), accent, soft);
    for (const sx of [-1, 1]) B.fabric.add(P0(rbox(0.03, 0.34, 0.52, 0.012).translate(sx * 1.035, 0.49, 1.88)), accent, soft);
    for (const sx of [-0.47, 0.47]) {
      B.fabric.add(P0(pillow(0.66, 0.62, 0.2).rotateX(-0.22).translate(sx, 0.92, 0.3)), "#e6e0d5", soft);
      B.fabric.add(P0(pillow(0.7, 0.44, 0.17).rotateX(-0.55).translate(sx, 0.76, 0.54)), "#f7f5f1", soft);
    }
    B.fabric.add(P0(pillow(0.5, 0.3, 0.14).rotateX(-0.6).translate(0, 0.74, 0.7)), accent, soft);
  };
  const pave = (x0: number, x1: number, z0: number, z1: number, y = 0, o: { L?: number; W?: number; skip?: (x: number, z: number) => boolean; alongZ?: boolean } = {}) => {
    const SL = o.L ?? 1.2, SW = o.W ?? 0.6, J = 0.006;
    B.dark.add(box(x0, y - 0.3, z0, x1, y - 0.01, z1, 3), "#4a4640", { ray: false });
    const [a0, a1, b0, b1] = o.alongZ ? [z0, z1, x0, x1] : [x0, x1, z0, z1];
    let row = 0;
    for (let b = b0; b < b1 - 0.02; b += SW, row++) {
      const bb = Math.min(b + SW, b1);
      for (let a = a0 - ((row * 0.37) % 1) * SL; a < a1 - 0.02; a += SL) {
        const s0 = Math.max(a, a0), s1 = Math.min(a + SL, a1);
        if (s1 - s0 < 0.08) continue;
        const ca = (s0 + s1) / 2, cb = (b + bb) / 2;
        const [cx, cz] = o.alongZ ? [cb, ca] : [ca, cb];
        if (o.skip?.(cx, cz)) continue;
        const [w, d] = o.alongZ ? [bb - b - J, s1 - s0 - J] : [s1 - s0 - J, bb - b - J];
        const g = slabGeo(w, d, 0.03, 0.006);
        g.rotateX((r() - 0.5) * 0.004).rotateZ((r() - 0.5) * 0.004);
        g.translate(cx, y + (r() - 0.5) * 0.003, cz);
        shiftUV(worldUV(g), r);
        B.limestone.add(g, LIME, { vary: 0.07, seed: Math.floor(r() * 1e6) });
      }
    }
  };

  /** viền đá granite từng khối, cạnh bo, đặt dọc một đoạn */
  const cope = (x0: number, z0: number, x1: number, z1: number, yTop: number, th = 0.16) => {
    const alongX = x1 - x0 >= z1 - z0;
    const len = alongX ? x1 - x0 : z1 - z0, wid = alongX ? z1 - z0 : x1 - x0;
    const n = Math.max(1, Math.round(len / 0.8));
    const bl = len / n;
    for (let i = 0; i < n; i++) {
      const c = (alongX ? x0 : z0) + bl * (i + 0.5);
      const g = alongX ? slabGeo(bl - 0.005, wid, th, 0.014, 1) : slabGeo(wid, bl - 0.005, th, 0.014, 1);
      g.translate(alongX ? c : (x0 + x1) / 2, yTop, alongX ? (z0 + z1) / 2 : c);
      shiftUV(worldUV(g), r);
      B.granite.add(g, "#ffffff", { vary: 0.06, seed: Math.floor(r() * 1e6) });
    }
  };

  /**
   * ốp tấm lên mặt đứng: face "x" (mặt phẳng x = c, hướng ra dir) hoặc "z"; a0..a1 theo trục còn lại,
   * y0..y1 theo chiều cao. Mỗi tấm một khối vát cạnh, mạch so le, sau tấm là nền tối để thấy mạch.
   */
  const clad = (face: "x" | "z", c: number, dir: 1 | -1, a0: number, a1: number, y0: number, y1: number, o: { bin: BinName; color: string; PW: number; PH: number; th: number; bev: number; bond?: boolean; panelUV?: boolean; vary?: number; top?: (a: number) => number }) => {
    const J = 0.007;
    let row = 0;
    const back = face === "x" ? box(Math.min(c - dir * 0.02, c - dir * 0.3), y0, a0, Math.max(c - dir * 0.02, c - dir * 0.3), Math.max(y1, o.top ? o.top(a0) : y1), a1, 2)
      : box(a0, y0, Math.min(c - dir * 0.02, c - dir * 0.3), a1, y1, Math.max(c - dir * 0.02, c - dir * 0.3), 2);
    if (!o.top) B.dark.add(back, "#151517", { ray: false });
    for (let y = y0; y < y1 - 0.02; y += o.PH, row++) {
      const off = o.bond === false ? 0 : (row % 2) * o.PW * 0.5;
      for (let a = a0 - off; a < a1 - 0.02; a += o.PW) {
        const s0 = Math.max(a, a0), s1 = Math.min(a + o.PW, a1);
        const yTop = Math.min(y + o.PH, o.top ? o.top((s0 + s1) / 2) : y1);
        if (s1 - s0 < 0.06 || yTop - y < 0.04) continue;
        const w = s1 - s0 - J, h = yTop - y - J;
        const ca = (s0 + s1) / 2, cy = (y + yTop) / 2;
        let g: THREE.BufferGeometry;
        if (face === "x") {
          g = slabGeo(h, w, o.th, o.bev).rotateZ(dir < 0 ? Math.PI / 2 : -Math.PI / 2).translate(c, cy, ca);
        } else {
          g = slabGeo(w, h, o.th, o.bev).rotateX(dir > 0 ? Math.PI / 2 : -Math.PI / 2).translate(ca, cy, c);
        }
        if (o.panelUV) worldUV(g, [-s0, -y]);
        else shiftUV(worldUV(g), r, 3);
        B[o.bin].add(g, o.color, { vary: o.vary ?? 0.05, seed: Math.floor(r() * 1e6) });
      }
    }
  };
  const ribX = (x: number, dir: 1 | -1, z0: number, z1: number, y0: number, y1: number) => clad("x", x, dir, z0, z1, y0, y1, { bin: "ribbed", color: "#ffffff", PW: 1.2, PH: 0.3, th: 0.035, bev: 0.004, vary: 0.08 });

  /* --- sân hiên quanh gara và quanh hồ --- */
  const wing = (x: number, z: number) => x > WX0 - 0.1 && x < WX1 + 0.1 && z > WZ0 - 0.1;
  const DX0 = DOOR_X - 0.6, DX1 = DOOR_X + 5.6, DZ0 = Z1 + 1.6, DZ1 = Z1 + 6.4;
  const deck = (x: number, z: number) => x > DX0 && x < DX1 && z > DZ0 && z < DZ1;
  {
    // vách kính gara 4 mặt + mái; mặt trước chừa khe cửa trượt đang mở (x = DOOR_X − 2.6 … − 1.37)
    const t = 0.1, H = GCEIL;
    wblock(XL - t, 0, Z0 - t, X + t, H, Z0 + t);
    wblock(XL - t, 0, Z0 - t, XL + t, H, Z1 + t);
    wblock(X - t, 0, Z0 - t, X + t, H, Z1 + t);
    wblock(XL - t, 0, Z1 - t, DOOR_X - 2.6, H, Z1 + t);
    wblock(DOOR_X - 1.37, 0, Z1 - t, X + t, H, Z1 + t);
    wblock(XL - t, H, Z0 - t, X + t, H + 0.6, Z1 + t);
    // mặt nước (chỉ chặn ngang): hồ chính chữ L trừ sàn gỗ giữa hồ và lối đá bước qua hồ, hồ tầng 1, bể sục, hồ tầng 2
    const holes: [number, number, number, number][] = [[DX0, DZ0, DX1, DZ1], [PX0 - 0.4, Zm - 9.1, PX1 + 0.4, Zm - 8.1]];
    const wetMinus = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, hs = holes) => {
      for (let i = 0; i < hs.length; i++) {
        const [hx0, hz0, hx1, hz1] = hs[i];
        const ix0 = Math.max(x0, hx0), ix1 = Math.min(x1, hx1), iz0 = Math.max(z0, hz0), iz1 = Math.min(z1, hz1);
        if (ix0 >= ix1 || iz0 >= iz1) continue;
        const rest = hs.slice(i + 1);
        if (x0 < ix0) wetMinus(x0, z0, ix0, z1, y0, y1, rest);
        if (ix1 < x1) wetMinus(ix1, z0, x1, z1, y0, y1, rest);
        if (z0 < iz0) wetMinus(ix0, z0, ix1, iz0, y0, y1, rest);
        if (iz1 < z1) wetMinus(ix0, iz1, ix1, z1, y0, y1, rest);
        return;
      }
      wet(x0, z0, x1, z1, y0, y1);
    };
    wetMinus(PX0, Z0 - 8, PX1, FZ1, -2, 1.0);
    wetMinus(FX0, FZ0, PX0, FZ1, -2, 1.0);
    for (const q of [U, S, SS]) wet(q.x0 + 0.3, q.z0, q.x1, q.z1, q.y - 1, q.y + 1.0);
  }
  pave(X, PX0 - 0.35, ZA, Z1);
  pave(XL - 8, PX0 - 0.35, Z1, FZ0 - 0.35, 0, { skip: deck });
  pave(PX0 - 0.35, PX1, ZA, Z0 - 8.35);
  pave(XL - 8, FX0 - 0.35, FZ0 - 0.35, FZ1 + 0.35);
  pave(XL - 8, PX1, FZ1 + 0.35, ZB, 0, { skip: (x, z) => wing(x, z) || deck(x, z) });
  B.concrete.add(box(XL - 8.4, -0.3, Z1, XL - 8, 0.8, ZB, 1), CONC, { ao: [0, 0.6] });

  /* --- viền granite quanh hồ chính (bo cạnh) --- */
  cope(PX0 - 0.35, Z0 - 8.35, PX0, FZ0 - 0.35, 0.025);
  cope(FX0 - 0.35, FZ0 - 0.35, PX0, FZ0, 0.025);
  cope(FX0 - 0.35, FZ0, FX0, FZ1 + 0.35, 0.025);
  cope(FX0, FZ1, PX1, FZ1 + 0.35, 0.025);
  cope(PX0, Z0 - 8.35, PX1, Z0 - 8, 0.025);
  // thành hồ chìm dưới nước (để khúc xạ thấy mép tường)
  B.dark.add(box(PX0 - 0.35, -1.6, Z0 - 8, PX0, 0.0, FZ0 - 0.35, 2), "#1c2326", { ray: false });
  solid(PX0 - 0.35, -1.6, Z0 - 8.35, PX0, 0.025, FZ0);

  /* ================= tầng 1 ================= */
  // khối tầng: mặt đứng ốp đá gân phía hồ chính
  B.dark.add(box(PX1 + 0.02, -1.5, ZA, PX1 + 0.3, T1 - 0.03, ZB, 2), "#141416", { ray: false });
  solid(PX1, -1.5, ZA, TX2, T1, ZB);
  ribX(PX1, -1, ZA, ZB, WY - 0.25, T1 - 0.005);
  // mặt trên bờ tràn (dưới màn nước) và các bờ khác
  cope(PX1, ZA, PX1 + 0.3, U.z0, T1 + 0.03, 0.2);
  cope(PX1, S.z1, PX1 + 0.3, ZB, T1 + 0.03, 0.2);
  B.ribbed.add(box(PX1, T1 - 0.2, U.z0, PX1 + 0.3, T1, S.z1, 0.5), "#ffffff", { ray: false });
  const t1Top = (z0: number, z1: number) => pave(PX1 + 0.3, TX2, z0, z1, T1, { alongZ: true });
  t1Top(ZA, U.z0 - 0.4);
  t1Top(S.z1 + 0.4, ZB);
  // gờ granite quanh hồ trên và bể sục
  cope(PX1 + 0.3, U.z0 - 0.4, TX2, U.z0, T1 + 0.03, 0.55);
  cope(PX1 + 0.3, U.z1, TX2, S.z0, T1 + 0.03, 0.55);
  cope(PX1 + 0.3, S.z1, TX2, S.z1 + 0.4, T1 + 0.03, 0.55);
  cope(S.x1, S.z0, TX2, S.z1, T1 + 0.03, 0.55);
  B.dark.add(box(PX1 + 0.3, 0.2, U.z0, TX2, 0.25, S.z1, 2), "#2a3a40", { ray: false }); // đáy hồ trên
  // hố ngồi trũng: thành granite, sàn, băng ghế nệm, gối, bàn lửa
  const lw = 0.22;
  for (const [a, b, c, d] of [[L.x0, L.z0, L.x1, L.z0 + lw], [L.x0, L.z1 - lw, L.x1, L.z1], [L.x0, L.z0 + lw, L.x0 + lw, L.z1 - lw], [L.x1 - lw, L.z0 + lw, L.x1, L.z1 - lw]]) {
    cope(a, b, c, d, 0.92, 0.72);
    solid(a, 0.2, b, c, 0.92, d);
  }
  pave(L.x0 + lw, L.x1 - lw, L.z0 + lw, L.z1 - lw, 0.38, { L: 0.6, W: 0.6 });
  const inX0 = L.x0 + lw, inX1 = L.x1 - lw, inZ0 = L.z0 + lw, inZ1 = L.z1 - lw;
  const bench = (x0: number, z0: number, x1: number, z1: number, back: "x1" | "z0" | "z1") => {
    cope(x0, z0, x1, z1, 0.55, 0.17);
    solid(x0, 0.38, z0, x1, 0.55, z1);
    const along = back !== "x1";
    const len = along ? x1 - x0 : z1 - z0;
    const n = Math.max(1, Math.round(len / 0.7));
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      const cx = along ? x0 + (x1 - x0) * f : (x0 + x1) / 2, cz = along ? (z0 + z1) / 2 : z0 + (z1 - z0) * f;
      const seat = cushion(along ? len / n - 0.01 : x1 - x0 - 0.03, 0.12, along ? z1 - z0 - 0.03 : len / n - 0.01, 0.022, 0.04);
      const m = new THREE.Matrix4().makeTranslation(cx, 0.615, cz);
      B.fabric.add(worldUV(seat.body.applyMatrix4(m)), "#ece8df", { dirK: 0.6, vary: 0.02 });
      for (const p of seat.pipes) B.fabric.add(worldUV(p.applyMatrix4(m)), "#dcd6ca", { dirK: 0.5 });
      // nệm tựa dựng vào thành hố
      const bx = along ? cx : x1 - 0.09, bz = along ? (back === "z0" ? z0 + 0.09 : z1 - 0.09) : cz;
      const bc = cushion(along ? len / n - 0.02 : 0.42, 0.14, along ? 0.42 : len / n - 0.02, 0.03, 0.05);
      const tilt = new THREE.Matrix4();
      if (back === "x1") tilt.makeRotationZ(Math.PI / 2 + 0.18);
      else tilt.makeRotationX(back === "z0" ? Math.PI / 2 - 0.18 : -Math.PI / 2 + 0.18);
      const mb = new THREE.Matrix4().makeTranslation(bx, 0.88, bz).multiply(tilt);
      B.fabric.add(worldUV(bc.body.applyMatrix4(mb)), "#e8e4da", { dirK: 0.6, vary: 0.02 });
      for (const p of bc.pipes) B.fabric.add(worldUV(p.applyMatrix4(mb)), "#d8d2c6", { dirK: 0.5 });
      if (i % 2 === 0) {
        const pm = new THREE.Matrix4().makeTranslation(bx + (along ? 0.15 : -0.12), 0.85, bz + (along ? (back === "z0" ? 0.12 : -0.12) : 0.15)).multiply(new THREE.Matrix4().makeRotationY(along ? (back === "z0" ? 0.15 : Math.PI - 0.15) : -Math.PI / 2 + 0.15)).multiply(new THREE.Matrix4().makeRotationX(-0.25));
        B.fabric.add(worldUV(pillow(0.44, 0.44, 0.15).applyMatrix4(pm)), i % 4 ? "#d9cdb5" : "#2f5f93", { dirK: 0.5 });
      }
    }
  };
  bench(inX0, inZ0, inX1, inZ0 + 0.55, "z0");
  bench(inX0, inZ1 - 0.55, inX1, inZ1, "z1");
  bench(inX1 - 0.55, inZ0 + 0.55, inX1, inZ1 - 0.55, "x1");
  fireTable(k, LC.x - 0.2, 0.38, LC.z);
  glow(box(LC.x - 0.68, 0.705, LC.z - 0.17, LC.x + 0.28, 0.712, LC.z + 0.17), [2.2, 0.8, 0.22]);
  const flames = [0, Math.PI / 3, (2 * Math.PI) / 3].map((a) => new THREE.PlaneGeometry(0.9, 0.42).translate(0, 0.21, 0).applyMatrix4(at(LC.x - 0.2, 0.71, LC.z, a)));
  // vòi phun: miệng phun inox trên mặt đá, tia nước vồng xuống hồ chính
  const jets: THREE.BufferGeometry[] = [];
  const jetPts: [number, number, number][] = [];
  const parts: { o: THREE.Vector3; v: THREE.Vector3; ph: number; life: number; kind: number; size: number }[] = [];
  const jetZ: number[] = [];
  for (let z = S.z1 + 1; z < S.z1 + 6; z += 1) jetZ.push(z);
  for (const z of jetZ) {
    B.metal.add(new THREE.CylinderGeometry(0.035, 0.04, 0.06, 16).rotateZ(Math.PI / 2).translate(PX1 - 0.02, 0.63, z), "#d5d8dc");
    B.dark.add(new THREE.CylinderGeometry(0.012, 0.012, 0.062, 10).rotateZ(Math.PI / 2).translate(PX1 - 0.025, 0.63, z), "#050506", { ray: false });
    const p0 = V(PX1 - 0.05, 0.63, z), pc = V(PX1 - 0.55, 1.0, z), p2 = V(PX1 - 1.1, WY, z);
    const c = new THREE.QuadraticBezierCurve3(p0, pc, p2);
    jets.push(new THREE.TubeGeometry(c, 24, 0.016, 6, false));
    jetPts.push([p2.x, z, 0.8]);
    // giọt nước dọc tia (rời tia ở nửa sau) và bắn tung nơi rơi
    for (let i = 0; i < 26; i++) {
      const t = 0.4 + r() * 0.55;
      const o = c.getPointAt(t);
      const tan = c.getTangentAt(t).multiplyScalar(2.4);
      parts.push({ o, v: tan.add(V((r() - 0.5) * 0.3, (r() - 0.5) * 0.3, (r() - 0.5) * 0.3)), ph: r(), life: 0.18 + r() * 0.12, kind: 0, size: 0.012 + r() * 0.01 });
    }
    for (let i = 0; i < 30; i++) {
      const a = r() * Math.PI * 2, s = 0.3 + r() * 0.9;
      const vy = 0.6 + r() * 1.2;
      parts.push({ o: V(p2.x + (r() - 0.5) * 0.06, WY + 0.01, z + (r() - 0.5) * 0.06), v: V(Math.cos(a) * s * 0.5 - 0.2, vy, Math.sin(a) * s * 0.5), ph: r(), life: (2 * vy) / 9.8, kind: 0, size: 0.01 + r() * 0.012 });
    }
  }

  /* ================= tầng 2 ================= */
  B.dark.add(box(TX2 + 0.02, T1 - 0.3, ZA, TX2 + 0.3, T2 - 0.03, ZB, 2), "#141416", { ray: false });
  solid(TX2, T1 - 0.3, ZA, WX, T2, ZB);
  ribX(TX2, -1, ZA, ZB, T1 - 0.02, T2 - 0.005);
  cope(TX2, ZA, TX2 + 0.3, SS.z0, T2 + 0.03, 0.2);
  cope(TX2, SS.z1, TX2 + 0.3, ZB, T2 + 0.03, 0.2);
  B.ribbed.add(box(TX2, T2 - 0.2, SS.z0, TX2 + 0.3, T2, SS.z1, 0.5), "#ffffff", { ray: false });
  const pebX = WX - 0.5;
  const t2Top = (x0: number, x1: number, z0: number, z1: number) => pave(x0, x1, z0, z1, T2, { alongZ: true, skip: (_x, z) => z > zs - 0.6 && z < zEnd + 1.7 && _x > X + 17.9 });
  t2Top(TX2 + 0.3, pebX, ZA, SS.z0 - 0.4);
  t2Top(TX2 + 0.3, pebX, SS.z1 + 0.4, ZB);
  t2Top(SS.x1 + 0.4, pebX, SS.z0 - 0.4, SS.z1 + 0.4);
  // dải sỏi cuội chân tường chắn, cỏ lau mọc ven
  B.pebbles.add(box(pebX, T2 - 0.25, ZA, WX, T2 - 0.01, ZB, 1), "#ffffff", { ray: true });
  for (let z = ZA + 0.7; z < ZB - 0.5; z += 1.15 + r() * 0.5) {
    if (z > zs - 0.8 && z < zEnd + 1.9) continue;
    if (r() < 0.6) grassClump(k, pebX + 0.25, T2 - 0.01, z, 0.18, 0.75, 34);
    else agave(k, pebX + 0.25, T2 - 0.01, z, 0.55, Math.floor(r() * 1e5));
  }
  cope(TX2 + 0.3, SS.z0 - 0.4, SS.x1 + 0.4, SS.z0, T2 + 0.03, 0.3);
  cope(TX2 + 0.3, SS.z1, SS.x1 + 0.4, SS.z1 + 0.4, T2 + 0.03, 0.3);
  cope(SS.x1, SS.z0, SS.x1 + 0.4, SS.z1, T2 + 0.03, 0.3);
  B.dark.add(box(TX2 + 0.3, T2 - 0.25, SS.z0, SS.x1, T2 - 0.2, SS.z1, 2), "#3a5058", { ray: false });
  for (const z of [SS.z0 + 0.95, SS.z0 + 2.25]) ledgeLounger(k, at(X + 15.2, SS.y - 0.21, z, Math.PI));
  teakLounger(k, at(X + 15.4, T2, Zm - 2.2), "#ebe7de", "#2f5f93");
  teakLounger(k, at(X + 15.4, T2, Zm - 0.9), "#ebe7de", "#d6c9ae");
  stool(k, X + 14.3, T2, Zm - 1.55);
  // khăn tắm gấp trên đôn
  B.fabric.add(worldUV(rbox(0.32, 0.06, 0.22, 0.025, 3).translate(X + 14.3, T2 + 0.45, Zm - 1.55)), "#e9e4d8", { dirK: 0.4 });

  // lan can kính không khung + chân kẹp inox
  const glassRun = (z0: number, z1: number) => {
    for (let z = z0; z < z1 - 0.05; z += 1.5) {
      const ze = Math.min(z + 1.5, z1);
      k.glass.push(box(TX2 + 0.12, T2 + 0.04, z + 0.012, TX2 + 0.134, T2 + 1.05, ze - 0.012, 10));
      for (const zz of [z + 0.3, ze - 0.3]) B.metal.add(rbox(0.07, 0.13, 0.07, 0.01).translate(TX2 + 0.127, T2 + 0.08, zz), "#cfd3d7");
    }
    B.metal.add(rbox(0.035, 0.02, z1 - z0, 0.006).translate(TX2 + 0.127, T2 + 1.06, (z0 + z1) / 2), "#cfd3d7");
  };
  const stairZ0 = Zm - 9.1, stairZ1 = Zm - 8.1;
  glassRun(ZA, stairZ0);
  glassRun(stairZ1, SS.z0 - 0.4);
  glassRun(SS.z1 + 0.4, ZB);

  /* ================= bậc đá ================= */
  // lối đá bước qua hồ chính, LED dưới mép
  for (let x = PX0 + 0.5; x < X + 6.4; x += 0.95) {
    const g = slabGeo(0.75, 1.0, 0.12, 0.012, 1).translate(x + 0.375, 0.05, (stairZ0 + stairZ1) / 2);
    B.granite.add(shiftUV(worldUV(g), r), "#ffffff", { vary: 0.05 });
    B.dark.add(box(x + 0.1, -1.5, stairZ0 + 0.15, x + 0.65, -0.07, stairZ1 - 0.15), "#111214", { ray: false });
    glow(box(x + 0.06, -0.075, stairZ0 - 0.004, x + 0.69, -0.065, stairZ0 + 0.004), LED);
    up(x + 0.375, -0.05, stairZ0 - 0.1, 0.25, WARM, 1.2);
  }
  /** bậc thang: thân granite, mặt bậc đá vôi có mũi nhô, LED hắt xuống cổ bậc */
  const stairs = (xa: number, xb: number, y0: number, y1: number, n: number) => {
    const run = (xb - xa) / n, rise = (y1 - y0) / n;
    for (let i = 0; i < n; i++) {
      const top = y0 + rise * (i + 1), x0 = xa + run * i;
      B.granite.add(box(x0, y0 - 0.4, stairZ0, xb, top - 0.04, stairZ1, 0.5), "#ffffff", { vary: 0.04 });
      solid(x0, y0 - 0.4, stairZ0, xb, top, stairZ1);
      const g = slabGeo(run + 0.03, stairZ1 - stairZ0, 0.04, 0.006).translate(x0 + run / 2 - 0.015, top, (stairZ0 + stairZ1) / 2);
      B.limestone.add(shiftUV(worldUV(g), r), LIME, { vary: 0.05 });
      glow(box(x0 - 0.025, top - 0.05, stairZ0 + 0.06, x0 - 0.018, top - 0.042, stairZ1 - 0.06), LED);
      up(x0 - 0.05, top - 0.1, (stairZ0 + stairZ1) / 2, 0.25, WARM, 1.0);
    }
    for (const z of [stairZ0 + 0.05, stairZ1 - 0.05]) {
      const c = new THREE.LineCurve3(V(xa, y0 + 0.95, z), V(xb, y1 + 0.95, z));
      B.metal.add(new THREE.TubeGeometry(c, 2, 0.022, 12), "#cfd3d7");
      for (const t of [0.1, 0.9]) B.metal.add(new THREE.CylinderGeometry(0.018, 0.018, 0.95, 10).translate(xa + (xb - xa) * t, y0 + (y1 - y0) * t + 0.47, z), "#cfd3d7");
    }
  };
  stairs(X + 6.6, PX1, 0, T1, 4);
  stairs(X + 11.4, TX2, T1, T2, 6);

  /* ================= tường chắn bê tông ================= */
  const colW = 2.4;
  for (let z = ZA; z < ZB + 0.4 - 0.01; z += colW) {
    const z1 = Math.min(z + colW, ZB + 0.4);
    const top = wallTop((z + z1) / 2);
    B.dark.add(box(WX + 0.02, T2 - 0.3, z, WX + 0.4, top, z1, 2), "#3c3a37", { ray: false });
    solid(WX, T2 - 0.3, z, WX + 0.4, top, z1);
    clad("x", WX, -1, z, z1, T2 - 0.02, top, { bin: "concrete", color: CONC, PW: 2.4, PH: 1.2, th: 0.03, bev: 0.004, bond: false, panelUV: true, vary: 0.04 });
    const cap = slabGeo(0.48, z1 - z - 0.008, 0.07, 0.01).translate(WX + 0.2, top + 0.07, (z + z1) / 2);
    B.limestone.add(shiftUV(worldUV(cap), r), "#cdc7ba", { vary: 0.04 });
  }
  for (let x = XL - 8; x < WX + 0.4 - 0.01; x += colW) {
    const x1 = Math.min(x + colW, WX);
    if (x1 - x < 0.05) continue;
    B.dark.add(box(x, -0.3, ZB + 0.02, x1, FW, ZB + 0.4, 2), "#3c3a37", { ray: false });
    solid(x, -0.3, ZB, x1, FW, ZB + 0.4);
    clad("z", ZB, -1, x, x1, -0.02, FW, { bin: "concrete", color: CONC, PW: 2.4, PH: 1.2, th: 0.03, bev: 0.004, bond: false, panelUV: true, vary: 0.04 });
  }
  B.limestone.add(worldUV(box(XL - 8, FW, ZB - 0.04, WX, FW + 0.07, ZB + 0.44, 2)), "#cdc7ba", { vary: 0.03 });
  for (let x = X; x < WX + 0.4 - 0.01; x += colW) {
    const x1 = Math.min(x + colW, WX + 0.4);
    B.dark.add(box(x, -0.3, ZA - 0.4, x1, 2.5, ZA - 0.02, 2), "#3c3a37", { ray: false });
    solid(x, -0.3, ZA - 0.4, x1, 2.5, ZA);
    clad("z", ZA, 1, x, x1, -0.02, 2.5, { bin: "concrete", color: CONC, PW: 2.4, PH: 1.2, th: 0.03, bev: 0.004, bond: false, panelUV: true, vary: 0.04 });
  }
  // hàng rào nan ngang màu đen trên đỉnh tường
  const fence = (ax: number, az: number, bx: number, bz: number, base: number) => {
    const len = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(-(bz - az), bx - ax);
    const m = at((ax + bx) / 2, base, (az + bz) / 2, yaw);
    for (let kk = 0; kk < 8; kk++) B.plain.add(rbox(len - 0.02, 0.12, 0.028, 0.006).translate(0, 0.12 + kk * 0.17, 0).applyMatrix4(m), "#1b1c1e", { vary: 0.03, ray: false });
    B.plain.add(rbox(0.06, 1.45, 0.06, 0.008).translate(-len / 2, 0.72, 0.04).applyMatrix4(m), "#121214", { ray: false });
  };
  for (let z = ZA; z < ZB - 0.5; z += colW) fence(WX + 0.2, z, WX + 0.2, Math.min(z + colW, ZB), wallTop(z + colW / 2) + 0.14);
  for (let x = XL - 8; x < WX - 0.5; x += colW) fence(x, ZB + 0.2, Math.min(x + colW, WX), ZB + 0.2, FW + 0.07);

  // cầu thang dài men tường: bậc đá vôi mũi nhô, LED dưới mũi bậc, lan can kính nghiêng, tay vịn inox
  for (let i = 0; i < STEPS; i++) {
    const zi = zs + i * RUN, top = T2 + RISE * (i + 1);
    B.granite.add(box(X + 18, top - RISE - 0.02, zi, WX, top - 0.04, zEnd + 1.6, 0.6), "#ffffff", { vary: 0.04 });
    solid(X + 18, T2, zi, WX, top, zEnd + 1.6);
    const g = slabGeo(WX - X - 18, RUN + 0.03, 0.04, 0.006).translate((X + 18 + WX) / 2, top, zi + RUN / 2 - 0.015);
    B.limestone.add(shiftUV(worldUV(g), r), LIME, { vary: 0.05 });
    glow(box(X + 18.06, top - 0.052, zi - 0.026, WX - 0.06, top - 0.044, zi - 0.018), LED);
  }
  const yEnd = T2 + RISE * STEPS;
  {
    const a = V(X + 17.98, T2, zs), b = V(X + 17.98, T2 + 1.05, zs);
    const c = V(X + 17.98, yEnd + 1.05, zEnd), d = V(X + 17.98, yEnd, zEnd);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([a, d, c, b].flatMap((v) => [v.x, v.y, v.z]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    k.glass.push(worldUV(g));
    B.metal.add(new THREE.TubeGeometry(new THREE.LineCurve3(V(X + 17.98, T2 + 1.08, zs), V(X + 17.98, yEnd + 1.08, zEnd)), 2, 0.025, 12), "#cfd3d7");
    B.metal.add(new THREE.TubeGeometry(new THREE.LineCurve3(V(WX - 0.08, T2 + 0.9, zs), V(WX - 0.08, yEnd + 0.9, zEnd)), 2, 0.02, 12), "#cfd3d7");
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      B.metal.add(new THREE.CylinderGeometry(0.01, 0.01, 0.08, 8).rotateZ(Math.PI / 2).translate(WX - 0.04, T2 + 0.9 + (yEnd - T2) * t, zs + (zEnd - zs) * t), "#cfd3d7");
    }
  }
  // đèn tường hắt hai đầu
  const sconce = (x: number, z: number, nx: number, nz: number, y: number) => {
    const w = 0.1, h = 0.32, d = 0.1;
    const g = rbox(nx ? d : w, h, nx ? w : d, 0.01).translate(x + nx * d * 0.5, y, z + nz * d * 0.5);
    B.plain.add(g, "#1c1c1e", { ray: false });
    glow(box(x + nx * 0.02 - (nx ? 0.04 : 0.035), y - h / 2 - 0.003, z + nz * 0.02 - (nz ? 0.04 : 0.035), x + nx * 0.02 + (nx ? 0.04 : 0.035), y - h / 2 + 0.002, z + nz * 0.02 + (nz ? 0.04 : 0.035)), [6, 4.2, 2.4]);
    glow(box(x + nx * 0.02 - (nx ? 0.04 : 0.035), y + h / 2 - 0.002, z + nz * 0.02 - (nz ? 0.04 : 0.035), x + nx * 0.02 + (nx ? 0.04 : 0.035), y + h / 2 + 0.003, z + nz * 0.02 + (nz ? 0.04 : 0.035)), [3, 2.1, 1.2]);
  };
  for (const z of sconcesR) sconce(WX - 0.03, z, -1, 0, T2 + 1.75);
  for (const x of sconcesF) sconce(x, ZB - 0.03, 0, -1, 1.75);

  /* ================= bồn cây ================= */
  type Pl = { x: number; z: number; y: number; w: number; d: number; tree: "olive" | "grass" | "shrub" | "agave" | "box" };
  const planters: Pl[] = [
    { x: X + 1.4, z: Z0 + 0.6, y: 0, w: 1.4, d: 1.4, tree: "olive" },
    { x: XL + 3, z: Z1 + 1.5, y: 0, w: 1.4, d: 1.4, tree: "olive" },
    { x: X + 17, z: Zm - 1.5, y: T2, w: 1.3, d: 1.3, tree: "olive" },
    { x: X + 17, z: Zm + 3.5, y: T2, w: 1.3, d: 1.3, tree: "olive" },
    { x: X + 15.2, z: Zm + 8.5, y: T2, w: 3, d: 0.9, tree: "grass" },
    { x: X + 10.6, z: Zm + 12, y: T1, w: 3, d: 0.9, tree: "agave" },
    { x: X + 10.6, z: Zm - 11, y: T1, w: 3, d: 0.9, tree: "box" },
    { x: WX1 + 3, z: ZB - 1.2, y: 0, w: 4, d: 1, tree: "grass" },
    { x: PX1 - 2.5, z: ZB - 1.2, y: 0, w: 4, d: 1, tree: "shrub" },
    { x: X + 1.4, z: Z0 + 5.5, y: 0, w: 1.2, d: 1.2, tree: "agave" },
    { x: X + 1.4, z: Z1 - 1.2, y: 0, w: 1.2, d: 1.2, tree: "box" },
    { x: XL + 8.5, z: Z1 + 1.5, y: 0, w: 2.4, d: 0.8, tree: "grass" },
  ];
  for (const p of planters) {
    const h = p.tree === "olive" ? 0.75 : 0.55;
    const x0 = p.x - p.w / 2, x1 = p.x + p.w / 2, z0 = p.z - p.d / 2, z1 = p.z + p.d / 2;
    // thành bồn: bốn tấm bê tông dày 8 cm, mép trên vát
    for (const [a, b, c, d] of [[x0, z0, x1, z0 + 0.08], [x0, z1 - 0.08, x1, z1], [x0, z0 + 0.08, x0 + 0.08, z1 - 0.08], [x1 - 0.08, z0 + 0.08, x1, z1 - 0.08]]) {
      const g = slabGeo(c - a, d - b, h, 0.008).translate((a + c) / 2, p.y + h, (b + d) / 2);
      B.concrete.add(shiftUV(worldUV(g), r), "#dcd6cb", { vary: 0.03, ao: [p.y, 0.25] });
    }
    solid(x0, p.y, z0, x1, p.y + h, z1);
    const top = p.y + h - 0.05;
    B[p.tree === "agave" || p.tree === "grass" ? "pebbles" : "mulch"].add(box(x0 + 0.08, top - 0.05, z0 + 0.08, x1 - 0.08, top, z1 - 0.08, 0.5), "#ffffff", { ray: true });
    if (p.tree === "olive") {
      olive(k, p.x, top, p.z, 1.1, Math.round(p.x * 13 + p.z * 7));
      up(p.x + 0.45, top + 0.1, p.z + 0.35, 2.2, WARM, 4.5, V(-0.3, 1, -0.25), 0.45);
      B.metal.add(new THREE.CylinderGeometry(0.035, 0.03, 0.08, 12).rotateX(-0.4).translate(p.x + 0.45, top + 0.04, p.z + 0.35), "#2a2b2d");
      glow(new THREE.CircleGeometry(0.026, 12).rotateX(-Math.PI / 2 - 0.4).translate(p.x + 0.45, top + 0.081, p.z + 0.34), [5, 3.6, 2]);
    } else if (p.tree === "grass") for (let kk = 0; kk < Math.round(p.w / 0.5); kk++) grassClump(k, x0 + 0.3 + kk * 0.5, top, p.z, 0.2, 0.8, 40);
    else if (p.tree === "agave") for (let kk = 0; kk < Math.max(1, Math.round(p.w / 0.9)); kk++) agave(k, x0 + (p.w / Math.max(1, Math.round(p.w / 0.9))) * (kk + 0.5), top, p.z, 0.75, Math.floor(r() * 1e5));
    else if (p.tree === "box") for (let kk = 0; kk < Math.max(1, Math.round(p.w / 0.8)); kk++) boxBall(k, x0 + (p.w / Math.max(1, Math.round(p.w / 0.8))) * (kk + 0.5), top, p.z, 0.36);
    else for (let kk = 0; kk < Math.round(p.w / 0.9); kk++) shrub(k, x0 + 0.45 + kk * 0.9, top - 0.1, p.z, 0.45);
  }
  // hàng hoàng dương cắt tròn dọc sân hiên phía hồ
  for (let z = Z0 + 2.5; z < Z1 - 3; z += 3.2) {
    if (Math.abs(z - (Z0 + 5.5)) < 1.2) continue;
    boxBall(k, X + 2.55, 0, z, 0.3);
  }

  /* ================= sàn gỗ trước cửa trượt, sofa, thảm, đèn lồng ================= */
  {
    const bw = 0.14, gap = 0.006;
    B.dark.add(box(DX0, -0.2, DZ0, DX1, 0.06, DZ1, 1), "#1a1511", { ray: false });
    for (let z = DZ0 + 0.003; z < DZ1 - 0.02; z += bw + gap) {
      let x = DX0 + 0.003 - r() * 1.5;
      while (x < DX1 - 0.02) {
        const len = 1.6 + r() * 1.4;
        const a = Math.max(x, DX0 + 0.003), b = Math.min(x + len, DX1 - 0.003);
        if (b - a > 0.1) {
          const g = slabGeo(b - a - 0.004, Math.min(bw, DZ1 - z - 0.003), 0.03, 0.003).translate((a + b) / 2, 0.1, z + bw / 2);
          B.teak.add(shiftUV(worldUV(g), r, 3), "#cdb59a", { vary: 0.07, seed: Math.floor(r() * 1e6) });
        }
        x += len;
      }
    }
    solid(DX0, -0.2, DZ0, DX1, 0.1, DZ1);
    B.dark.add(box(DX0 + 0.1, -0.2, DZ1 - 0.06, DX1 - 0.1, 0.03, DZ1 + 0.01), "#0e0f10", { ray: false });
    glow(box(DX0 + 0.12, 0.03, DZ1 + 0.002, DX1 - 0.12, 0.04, DZ1 + 0.008), LED);
    const cx = (DX0 + DX1) / 2, cz = (DZ0 + DZ1) / 2;
    rug(k, DX0 + 0.5, DZ0 + 0.9, DX1 - 0.5, DZ1 - 0.25, 0.1);
    sofa(k, at(cx, 0.1, DZ1 - 0.62, Math.PI), 3.2, ["#2f5f93", "#d9cdb5", "#e9e3d6", "#2f5f93"]);
    place(k, "modern_arm_chair_01", DX0 + 0.75, 0.1, cz + 0.3, Math.PI / 2 - 0.25);
    place(k, "modern_arm_chair_01", DX1 - 0.75, 0.1, cz + 0.3, -Math.PI / 2 + 0.25);
    place(k, "throw_pillows_01", cx + 1.1, 0.52, DZ1 - 0.75, Math.PI, 0.7);
    place(k, "potted_plant_02", DX1 - 0.4, 0.1, DZ1 - 0.4, 0.6);
    place(k, "potted_plant_02", DX0 + 0.4, 0.1, DZ1 - 0.4, 2.1, 0.9);
    solid(cx - 1.75, 0.1, DZ1 - 1.07, cx + 1.75, 0.75, DZ1 - 0.17);
    // bàn trà: mặt bê tông, chân gỗ (mẫu thật)
    const tb = place(k, "modern_coffee_table_01", cx, 0.1, cz + 0.4, Math.PI / 2);
    lantern(k, cx - 0.3, 0.1 + (tb ? tb.y : 0.39), cz + 0.36, 0.3);
    lantern(k, DX0 + 0.35, 0.1, DZ0 + 0.35, 0.6);
    lantern(k, DX1 - 0.35, 0.1, DZ0 + 0.35, 0.45);
    up(cx - 0.3, 0.75, cz + 0.36, 0.7, WARM, 2.5);
    up(DX0 + 0.35, 0.4, DZ0 + 0.35, 0.8, WARM, 2.5);
    up(DX1 - 0.35, 0.35, DZ0 + 0.35, 0.7, WARM, 2.5);
  }

  /* ================= cánh nhà bên kia hồ ================= */
  {
    const cx = (WX0 + WX1) / 2;
    // sàn gỗ trong nhà
    B.oak.add(box(WX0, 0.03, WZ0, WX1, 0.07, WZ1, 0.5), "#ffffff", { ray: false });
    B.paint.add(box(WX0, 0, WZ1 - 0.25, WX1, 3.2, WZ1, 1), PAINT, { ao: [0, 0.5] });
    B.paint.add(box(WX0, 0, WZ0, WX0 + 0.25, 6.6, WZ1, 1), PAINT);
    solid(WX0, 0, WZ1 - 0.25, WX1, 3.2, WZ1);
    // trần ốp gỗ + đèn âm trần
    for (let x = WX0; x < WX1; x += 0.15) B.teakDark.add(worldUV(box(x + 0.005, 3.08, WZ0 - 1.8, x + 0.145, 3.11, WZ1, 4)), "#8a6446", { vary: 0.06, ray: false });
    B.dark.add(box(WX0, 3.11, WZ0 - 1.8, WX1, 3.2, WZ1, 2), "#16130f", { ray: false });
    for (let x = WX0 + 1.5; x < WX1 - 1.6; x += 2.4) {
      glow(new THREE.CircleGeometry(0.06, 16).rotateX(Math.PI / 2).translate(x, 3.075, WZ0 + 1.6), [6, 4.6, 3.2]);
      glow(new THREE.CircleGeometry(0.06, 16).rotateX(Math.PI / 2).translate(x, 3.075, WZ0 - 0.9), [6, 4.6, 3.2]);
    }
    // tranh trên tường, rèm vải
    for (const [i, x] of [WX0 + 8.3, cx - 0.6].entries()) {
      B.plain.add(box(x - 0.95, 0.95, WZ1 - 0.28, x + 0.95, 2.25, WZ1 - 0.25), "#101010", { ray: false });
      B.plain.add(box(x - 0.9, 1.0, WZ1 - 0.29, x + 0.9, 2.2, WZ1 - 0.28), i ? "#9a5440" : "#46668a", { ray: false, tint: (q, c) => c.multiplyScalar(0.7 + 0.6 * fbm(q.x * 3, q.y * 3)) });
    }
    for (const x0 of [WX0 + 0.3, WX1 - 2.3]) {
      const folds = 14, w = 1.2;
      for (let f = 0; f < folds; f++) {
        const x = x0 + (f / folds) * w;
        B.fabric.add(worldUV(new THREE.CylinderGeometry(0.05, 0.05, 2.9, 8, 1, true).scale(1, 1, 0.6).translate(x, 1.5, WZ0 + 0.25)), "#e8e2d4", { ray: false, dirK: 0.3 });
      }
    }
    sofa(k, at(cx - 1, 0.07, WZ1 - 1.8, 0), 3, ["#46668a", "#d9cdb5"]);
    place(k, "coffee_table_round_01", cx - 1, 0.07, WZ1 - 3.1, 0, 0.95);
    place(k, "potted_plant_02", cx - 3.2, 0.07, WZ1 - 0.7, 1.2);
    rug(k, cx - 3, WZ1 - 4.2, cx + 1, WZ1 - 1.1, 0.07);
    // đèn sàn
    B.metal.add(new THREE.CylinderGeometry(0.012, 0.012, 1.5, 8).translate(cx + 1.2, 0.82, WZ1 - 1.4), "#2b2b2d");
    glow(new THREE.CylinderGeometry(0.17, 0.2, 0.28, 20, 1, true).translate(cx + 1.2, 1.6, WZ1 - 1.4), [2.6, 1.9, 1.1]);
    // sàn tầng trên đua ra, mặt đứng sẫm
    B.plain.add(box(WX0, 3.2, WZ0 - 1.8, WX1, 3.7, WZ1, 1), "#3a3836", { vary: 0.02, ray: false });
    for (let z = WZ0 - 1.8; z < WZ0 + 1.2; z += 0.15) B.teak.add(worldUV(box(WX0, 3.7, z + 0.004, WX1 - 1.6, 3.725, z + 0.146, 2)), "#a48262", { vary: 0.06, ray: false });
    // sàn gỗ sồi trong nhà tầng trên (trước đây chỉ có ban công lát gỗ)
    B.oak.add(box(WX0 + 0.25, 3.7, WZ0 + 1.2, WX1 - 1.6, 3.725, WZ1 - 0.25, 0.5), "#f4f0ea", { ray: false });
    B.paint.add(box(WX0, 3.7, WZ1 - 0.25, WX1, 6.6, WZ1, 1), PAINT);
    B.plain.add(box(WX0, 6.5, WZ0 + 1.2, WX1, 6.6, WZ1, 1), "#b9b0a2", { ray: false });
    for (let x = WX0 + 1.5; x < WX1 - 1.6; x += 2.4) glow(new THREE.CircleGeometry(0.06, 16).rotateX(Math.PI / 2).translate(x, 6.49, WZ0 + 2.6), [6, 4.6, 3.2]);
    B.plain.add(box(WX0, 6.6, WZ0 + 0.2, WX1, 7.0, WZ1, 1), "#3a3836", { vary: 0.02, ray: false });
    // cột ốp ván gỗ đứng
    for (let x = WX1 - 1.6; x < WX1; x += 0.16) B.teakDark.add(shiftUV(worldUV(box(x + 0.004, 0, WZ0 - 0.3, x + 0.156, 6.6, WZ0 - 0.28, 1)), r), "#9c6e4c", { vary: 0.1 });
    B.teakDark.add(box(WX1 - 1.6, 0, WZ0 - 0.28, WX1, 6.6, WZ1, 1), "#8a6446", { vary: 0.05 });
    solid(WX1 - 1.6, 0, WZ0 - 0.3, WX1, 6.6, WZ1);
    // khung kính đen mảnh
    for (let x = WX0 + 0.25; x < WX1 - 1.6; x += 1.2) {
      B.plain.add(box(x - 0.022, 0, WZ0 - 0.03, x + 0.022, 3.2, WZ0 + 0.03), "#1a1a1c", { ray: false });
      B.plain.add(box(x - 0.022, 3.7, WZ0 + 1.17, x + 0.022, 6.5, WZ0 + 1.23), "#1a1a1c", { ray: false });
    }
    B.plain.add(box(WX0 + 0.25, 3.07, WZ0 - 0.03, WX1 - 1.6, 3.12, WZ0 + 0.03), "#1a1a1c", { ray: false });
    k.glass.push(box(WX0 + 0.25, 0, WZ0 - 0.01, WX1 - 1.6, 3.2, WZ0 + 0.01, 20));
    wblock(WX0 + 0.25, 0, WZ0 - 0.06, WX1 - 1.6, 3.2, WZ0 + 0.06);
    k.glass.push(box(WX0 + 0.25, 3.7, WZ0 + 1.19, WX1 - 1.6, 6.5, WZ0 + 1.21, 20));
    k.glass.push(box(WX0, 3.74, WZ0 - 1.8, WX1 - 1.6, 4.75, WZ0 - 1.78, 20));
    /* ---- nội thất: bếp đảo, bàn ăn, lò sưởi + kệ sách, phòng ngủ tầng trên ---- */
    // ánh sáng dội trong phòng (tường, trần sáng ấm lên vì đèn hắt qua lại), không chỉ vũng sáng dưới đèn
    for (let x = WX0 + 2; x < WX1 - 1.6; x += 4) {
      up(x, 1.8, (WZ0 + WZ1) / 2, 0.55, WARM, 6.5);
      up(x, 5.2, (WZ0 + 1.2 + WZ1) / 2, 0.4, WARM, 5.5);
    }
    const cab = "#2b2825", stone = "#e4dfd6";
    // bếp: tủ dưới + mặt đá dọc tường sau, tủ trên có đèn hắt dưới, tủ lạnh âm tủ; đảo bếp + ghế quầy + đèn thả
    const KX0 = WX0 + 0.6, KX1 = WX0 + 6.2, KZ = WZ1 - 0.25;
    B.plain.add(box(KX0, 0.03, KZ - 0.62, KX1, 0.86, KZ, 1), cab, { vary: 0.02 });
    for (let x = KX0 + 0.6; x < KX1; x += 0.6) B.dark.add(box(x - 0.004, 0.06, KZ - 0.63, x + 0.004, 0.84, KZ - 0.62, 1), "#0e0d0c", { ray: false });
    B.limestone.add(worldUV(box(KX0 - 0.02, 0.86, KZ - 0.65, KX1 + 0.02, 0.9, KZ, 1)), stone, { ray: false });
    B.limestone.add(worldUV(box(KX0, 0.9, KZ - 0.02, KX1, 1.5, KZ, 1)), "#d8d2c7", { ray: false });
    B.plain.add(box(KX0, 1.5, KZ - 0.36, KX1, 2.32, KZ, 1), cab, { vary: 0.02, ray: false });
    glow(box(KX0 + 0.05, 1.485, KZ - 0.34, KX1 - 0.05, 1.5, KZ - 0.3, 1), [3.2, 2.4, 1.5]);
    for (let x = KX0 + 0.8; x < KX1; x += 1.6) up(x, 1.4, KZ - 0.25, 0.7, WARM, 2.2, V(0, -1, 0.2), 0.1);
    B.plain.add(box(KX1, 0.03, KZ - 0.66, KX1 + 0.92, 2.32, KZ, 1), "#24211e", { vary: 0.02 });
    B.metal.add(box(KX1 + 0.84, 0.9, KZ - 0.69, KX1 + 0.86, 1.7, KZ - 0.66, 1), "#bcbcbc");
    const IZ = WZ1 - 2.9, IX = (KX0 + KX1) / 2;
    B.plain.add(box(IX - 1.6, 0.03, IZ - 0.45, IX + 1.6, 0.86, IZ + 0.45, 1), cab, { vary: 0.02 });
    B.limestone.add(worldUV(box(IX - 1.68, 0.86, IZ - 0.52, IX + 1.68, 0.91, IZ + 0.52, 1)), stone, { ray: false });
    for (const sx of [-1, 1]) B.limestone.add(worldUV(box(IX + sx * 1.68 - (sx > 0 ? 0.05 : 0), 0.03, IZ - 0.52, IX + sx * 1.68 + (sx < 0 ? 0.05 : 0), 0.86, IZ + 0.52, 1)), stone, { ray: false });
    for (let i = -1; i <= 1; i++) {
      const x = IX + i * 1.0, z = IZ - 0.8;
      place(k, "bar_chair_round_01", x, 0.03, z, 0);
      // đèn thả cầu kính trên đảo bếp (mẫu thật), bóng đèn sáng bên trong
      pendant(x, 3.08, IZ);
    }
    // bàn ăn gỗ óc chó, 6 ghế bọc vải, đèn thả dải dài
    const DX = WX0 + 8.4, DZ = WZ0 + 2.1;
    B.teakDark.add(shiftUV(worldUV(rbox(2.4, 0.05, 1.0, 0.02).translate(DX, 0.75, DZ)), r), "#5b3e2b", { vary: 0.04 });
    for (const sx of [-1, 1]) B.teakDark.add(worldUV(box(DX + sx * 0.95 - 0.04, 0.07, DZ - 0.4, DX + sx * 0.95 + 0.04, 0.73, DZ + 0.4, 1)), "#4f3626");
    for (let i = 0; i < 6; i++) {
      const cxp = DX + (i % 3 - 1) * 0.78, sz = i < 3 ? -1 : 1, cz = DZ + sz * 0.62;
      place(k, "dining_chair_02", cxp, 0.07, cz, sz < 0 ? 0 : Math.PI);
    }
    B.plain.add(new THREE.CylinderGeometry(0.07, 0.05, 0.26, 16).translate(DX, 0.91, DZ), "#e6e0d4", { ray: false });
    B.dark.add(box(DX - 0.95, 1.72, DZ - 0.05, DX + 0.95, 1.78, DZ + 0.05, 1), "#1d1b19", { ray: false });
    glow(box(DX - 0.92, 1.715, DZ - 0.03, DX + 0.92, 1.72, DZ + 0.03, 1), [4, 3, 1.9]);
    for (const sx of [-0.6, 0.6]) {
      B.metal.add(new THREE.CylinderGeometry(0.003, 0.003, 1.33, 4).translate(DX + sx, 2.43, DZ), "#111");
      up(DX + sx, 1.65, DZ, 1.0, WARM, 3.5, V(0, -1, 0), 0.0);
    }
    // lò sưởi âm tường giữa ốp đá sẫm, lửa thật; kệ sách hai bên
    const FXp = cx + 5.4, FZp = WZ1 - 0.25;
    B.granite.add(worldUV(box(FXp - 1.3, 0.03, FZp - 0.32, FXp + 1.3, 3.08, FZp, 1)), "#57534d", { vary: 0.03 });
    B.dark.add(box(FXp - 0.9, 0.32, FZp - 0.33, FXp + 0.9, 0.8, FZp - 0.2, 1), "#090807", { ray: false });
    B.granite.add(worldUV(box(FXp - 1.3, 0.03, FZp - 0.62, FXp + 1.3, 0.3, FZp - 0.3, 1)), "#4b4843", { ray: false });
    // than hồng + lửa ngay trước mặt hộp lò (mặt lửa quay ra phía phòng)
    glow(box(FXp - 0.86, 0.33, FZp - 0.35, FXp + 0.86, 0.36, FZp - 0.34, 1), [3, 1.2, 0.35]);
    for (let i = 0; i < 4; i++) flames.push(new THREE.PlaneGeometry(0.5, 0.32).translate(0, 0.16, 0).applyMatrix4(at(FXp - 0.6 + i * 0.4, 0.35, FZp - 0.36 - (i % 2) * 0.01, Math.PI)));
    up(FXp, 0.65, FZp - 0.9, 1.9, FIRE, 4.5);
    for (const sx of [-1, 1]) {
      const x0 = sx < 0 ? FXp - 3.3 : FXp + 1.5, x1 = x0 + 1.8;
      B.teakDark.add(worldUV(box(x0, 0.03, FZp - 0.36, x1, 2.6, FZp - 0.33, 1)), "#5b3e2b", { ray: false });
      for (const x of [x0, x1 - 0.03]) B.teakDark.add(worldUV(box(x, 0.03, FZp - 0.36, x + 0.03, 2.6, FZp, 1)), "#5b3e2b", { ray: false });
      for (let sh = 0; sh < 6; sh++) {
        const y = 0.06 + sh * 0.42;
        B.teakDark.add(worldUV(box(x0, y, FZp - 0.36, x1, y + 0.025, FZp, 1)), "#5b3e2b", { ray: false });
        if (sh === 5) continue;
        // sách: gáy nhiều màu, cao thấp, có chỗ nghiêng, chừa khoảng trống đặt đồ trang trí
        let x = x0 + 0.04;
        while (x < x1 - 0.08) {
          if (r() < 0.07) { x += 0.25 + r() * 0.2; continue; }
          const w = 0.025 + r() * 0.035, hb = 0.2 + r() * 0.14, d = 0.17 + r() * 0.08;
          const col = new THREE.Color().setHSL(r() < 0.6 ? 0.03 + r() * 0.1 : 0.55 + r() * 0.1, 0.2 + r() * 0.35, 0.18 + r() * 0.4);
          B.plain.add(box(x, y + 0.025, FZp - 0.33, x + w, y + 0.025 + hb, FZp - 0.33 + d, 1), col, { ray: false });
          x += w + 0.002;
        }
      }
      up(x0 + 0.9, 2.5, FZp - 0.6, 0.6, WARM, 2.6, V(0, -1, 0.1), 0.2);
    }
    // hai ghế bành nhìn vào lò sưởi, chậu ô liu lớn cạnh kính
    place(k, "mid_century_lounge_chair", FXp - 1.35, 0.07, FZp - 2.2, Math.PI * 0.75);
    place(k, "mid_century_lounge_chair", FXp + 1.35, 0.07, FZp - 2.2, -Math.PI * 0.75);
    place(k, "Ottoman_01", FXp, 0.07, FZp - 2.6, 0, 0.7);
    B.concrete.add(worldUV(new THREE.CylinderGeometry(0.34, 0.28, 0.55, 24).translate(WX0 + 6.9, 0.33, WZ0 + 0.8)), "#cfc8bb", { ray: false });
    olive(k, WX0 + 6.9, 0.6, WZ0 + 0.8, 0.75, 4711);
    B.concrete.add(worldUV(new THREE.CylinderGeometry(0.34, 0.28, 0.55, 24).translate(WX1 - 2.3, 0.33, WZ0 + 0.8)), "#cfc8bb", { ray: false });
    olive(k, WX1 - 2.3, 0.6, WZ0 + 0.8, 0.7, 4712);
    // tầng trên: phòng ngủ (giường, đầu giường gỗ, đèn ngủ), rèm voan kéo một nửa
    const BX = cx + 2.5, BZ = WZ1 - 0.25, FY = 3.725;
    luxBed(at(BX, FY, BZ, Math.PI), "#6d7d5f");
    for (const sx of [-1.65, 1.65]) {
      const st = place(k, "side_table_01", BX + sx, FY, BZ - 0.3, 0, 0.95);
      const ty = FY + (st ? st.y : 0.52);
      bedLamp(BX + sx, ty, BZ - 0.3);
    }
    for (const x0 of [BX - 3.2, WX0 + 3]) {
      for (let f = 0; f < 10; f++) B.fabric.add(worldUV(new THREE.CylinderGeometry(0.05, 0.05, 2.7, 8, 1, true).scale(1, 1, 0.6).translate(x0 + f * 0.11, FY + 1.38, WZ0 + 1.45)), "#f0ebe2", { ray: false, dirK: 0.3 });
    }

    // tầng trên: phòng sinh hoạt nhìn ra hồ (sofa, ghế bành, bàn trà, thảm, đèn sàn, tranh), góc làm việc
    {
      const LX = WX0 + 4.6;
      sofa(k, at(LX, FY, BZ - 0.6, Math.PI), 2.8, ["#46668a", "#e0d8c8", "#b5764d"]);
      place(k, "modern_coffee_table_02", LX, FY, BZ - 2.0, 0, 0.85);
      place(k, "chess_set", LX, FY + 0.31, BZ - 2.0, 0.4, 0.7);
      place(k, "modern_arm_chair_01", LX - 1.9, FY, BZ - 2.2, Math.PI / 2 + 0.4);
      place(k, "modern_arm_chair_01", LX + 1.9, FY, BZ - 2.2, -Math.PI / 2 - 0.4);
      rug(k, LX - 2.2, BZ - 3.4, LX + 2.2, BZ - 0.3, FY);
      B.plain.add(box(LX - 1.0, FY + 1.15, BZ - 0.03, LX + 1.0, FY + 2.35, BZ, 1), "#101010", { ray: false });
      B.plain.add(box(LX - 0.95, FY + 1.2, BZ - 0.035, LX + 0.95, FY + 2.3, BZ - 0.03, 1), "#4d6b5a", { ray: false, tint: (q, c) => c.multiplyScalar(0.5 + 0.95 * fbm(q.x * 2.2, q.y * 2.2)) });
      B.metal.add(new THREE.CylinderGeometry(0.012, 0.012, 1.5, 8).translate(LX + 2.6, FY + 0.75, BZ - 0.5), "#2b2b2d");
      glow(new THREE.CylinderGeometry(0.17, 0.2, 0.28, 20, 1, true).translate(LX + 2.6, FY + 1.55, BZ - 0.5), [2.6, 1.9, 1.1]);
      up(LX + 2.6, FY + 1.4, BZ - 0.6, 0.8, WARM, 3.2);
      place(k, "potted_plant_01", LX - 2.9, FY, BZ - 0.5, 0.3);
      const OX = WX1 - 3.2;
      const t = place(k, "small_wooden_table_01", OX, FY, BZ - 0.4, Math.PI, 1.4);
      const top = FY + (t ? t.y : 0.74);
      place(k, "desk_lamp_arm_01", OX - 0.48, top, BZ - 0.35, 0.5, 0.85);
      laptopAt(at(OX + 0.1, top, BZ - 0.42, Math.PI));
      place(k, "modern_arm_chair_01", OX, FY, BZ - 1.25, 0, 0.92);
      place(k, "drawer_cabinet", OX - 1.5, FY, BZ - 0.3, Math.PI, 0.9);
    }
    // tầng trên: tủ thấp + tượng sát tường, hai ghế lounge nhìn ra hồ bên kính
    {
      const SX = WX0 + 9.6;
      place(k, "modern_wooden_cabinet", SX, FY, BZ - 0.27, Math.PI, 0.85);
      place(k, "ceramic_vase_02", SX - 0.7, FY + 0.58, BZ - 0.3, 0);
      place(k, "marble_bust_01", SX + 0.7, FY + 0.58, BZ - 0.3, Math.PI - 0.3, 0.75);
      B.plain.add(box(SX - 0.8, FY + 1.3, BZ - 0.03, SX + 0.8, FY + 2.3, BZ, 1), "#101010", { ray: false });
      B.plain.add(box(SX - 0.75, FY + 1.35, BZ - 0.035, SX + 0.75, FY + 2.25, BZ - 0.03, 1), "#a35a3f", { ray: false, tint: (q, c) => c.multiplyScalar(0.5 + 0.95 * fbm(q.x * 2.2, q.y * 2.2)) });
      up(SX, FY + 2.6, BZ - 0.5, 0.45, WARM, 2.0, V(0, -1, -0.15), 0.3);
      place(k, "mid_century_lounge_chair", SX - 0.8, FY, WZ0 + 2.3, Math.PI + 0.25);
      place(k, "mid_century_lounge_chair", SX + 0.8, FY, WZ0 + 2.3, Math.PI - 0.25);
      place(k, "side_table_01", SX, FY, WZ0 + 2.0, 0, 0.8);
      place(k, "potted_plant_01", SX + 2.0, FY, WZ0 + 1.7, 2.2);
    }
    // tầng trệt thêm: tủ thấp + bình gốm cạnh bàn ăn, cây lớn
    place(k, "modern_wooden_cabinet", DX, 0.07, WZ1 - 0.5, Math.PI, 0.9);
    place(k, "ceramic_vase_01", DX - 0.7, 0.07 + 0.61, WZ1 - 0.5, 0);
    place(k, "marble_bust_01", DX + 0.7, 0.07 + 0.61, WZ1 - 0.5, Math.PI + 0.3, 0.75);
    place(k, "potted_plant_01", WX0 + 0.9, 0.07, WZ1 - 0.9, 1.4);

    // hai bộ bàn ghế ngoài trời (mẫu thật) cạnh nhà
    place(k, "outdoor_table_chair_set_01", WX1 + 3.4, 0, FZ1 + 5, 0.3);
    place(k, "outdoor_table_chair_set_01", WX1 + 6.2, 0, FZ1 + 5.6, -0.4);
    up(WX1 + 4.8, 2.2, FZ1 + 5.2, 0.8, WARM, 4);
    lantern(k, WX1 + 3.4, 0.72, FZ1 + 5, 0.3);
  }

  /* ================= biệt thự bao quanh gara (chữ L: dãy sau + dãy trái) ================= */
  const villaShelters: [number, number, number, number][] = [];
  {
    const CY = 3.4; // bề rộng sân trong giữa gara kính và mặt kính biệt thự
    // mỗi dãy nhà dựng trong hệ toạ độ riêng: u dọc mặt kính, v từ mặt kính vào trong nhà (sâu D)
    type Wing = { M: THREE.Matrix4; u0: number; u1: number; D: number; g0: number; g1: number };
    const mk = (ox: number, oz: number, yaw: number, u0: number, u1: number, D: number, g0: number, g1: number): Wing =>
      ({ M: at(ox, 0, oz, yaw), u0, u1, D, g0, g1 });
    // dãy sau: mặt kính nhìn +z; dãy trái: mặt kính nhìn +x (u chạy theo -z)
    const W1 = mk(0, Z0 - CY, 0, XL - 8, X, Z0 - CY - ZA, XL - CY, X);
    const W2 = mk(XL - CY, 0, Math.PI / 2, -Z1, -(Z0 - CY), 8 - CY, -Z1, -(Z0 - CY));
    const yawOf = (w: Wing) => (w === W1 ? 0 : Math.PI / 2);
    const P = (w: Wing, u: number, y: number, v: number) => new THREE.Vector3(u, y, -v).applyMatrix4(w.M);
    /** hộp trong hệ toạ độ dãy nhà → hộp thế giới (luôn thẳng trục vì dãy quay bội số 90°) */
    const wb = (w: Wing, u0: number, y0: number, v0: number, u1: number, y1: number, v1: number, seg = 0.7) => {
      const a = P(w, u0, y0, v0), b = P(w, u1, y1, v1);
      return box(Math.min(a.x, b.x), y0, Math.min(a.z, b.z), Math.max(a.x, b.x), y1, Math.max(a.z, b.z), seg);
    };
    const ws = (w: Wing, u0: number, y0: number, v0: number, u1: number, y1: number, v1: number) => {
      const a = P(w, u0, y0, v0), b = P(w, u1, y1, v1);
      solid(Math.min(a.x, b.x), y0, Math.min(a.z, b.z), Math.max(a.x, b.x), y1, Math.max(a.z, b.z));
    };
    /** như ws nhưng chỉ để va chạm khi đi dạo (kính, bậc thang), không đổ bóng */
    const wsW = (w: Wing, u0: number, y0: number, v0: number, u1: number, y1: number, v1: number) => {
      const a = P(w, u0, y0, v0), b = P(w, u1, y1, v1);
      wblock(Math.min(a.x, b.x), y0, Math.min(a.z, b.z), Math.max(a.x, b.x), y1, Math.max(a.z, b.z));
    };
    /** hình học dựng quanh gốc (mặt trước nhìn +z) → đặt vào dãy nhà tại (u, y, v), quay thêm a */
    const wm = (w: Wing, u: number, y: number, v: number, a = 0) => {
      const p = P(w, u, y, v);
      return at(p.x, y, p.z, yawOf(w) + a);
    };
    const wplace = (w: Wing, id: Parameters<typeof place>[1], u: number, y: number, v: number, a = 0, s = 1) => {
      const p = P(w, u, y, v);
      return place(k, id, p.x, y, p.z, yawOf(w) + a, s);
    };
    const wup = (w: Wing, u: number, y: number, v: number, kk: number, c = WARM, rad = 6, dir?: THREE.Vector3, cone?: number) => {
      const p = P(w, u, y, v);
      up(p.x, y, p.z, kk, c, rad, dir?.clone().applyAxisAngle(V(0, 1, 0), yawOf(w)), cone);
    };
    const FL = 3.725, H0 = 3.2, H1 = 3.7, CEIL = 6.5, ROOF = 6.6, TOP = 7.0;
    const IN = PAINT, FRAME = "#1a1a1c", FASCIA = "#3a3836";

    /** ô thông tầng của cầu thang: cắt sàn tầng trên trong khoảng u a..b, từ v đến tường sau */
    const holeOf = new Map<Wing, { a: number; b: number; v: number }>();
    const cut = (w: Wing, ua: number, ub: number, va: number, vb: number, f: (ua: number, ub: number, va: number, vb: number) => void) => {
      const h = holeOf.get(w);
      if (!h || ub <= h.a || ua >= h.b || vb <= h.v) return f(ua, ub, va, vb);
      if (ua < h.a) f(ua, h.a, va, vb);
      if (ub > h.b) f(h.b, ub, va, vb);
      if (va < h.v) f(Math.max(ua, h.a), Math.min(ub, h.b), va, h.v);
    };
    const shell = (w: Wing) => {
      const { u0, u1, D, g0, g1 } = w;
      // sàn gỗ sồi vân thật hai tầng (ảnh chụp sàn gỗ thật, ván dài, thớ gỗ rõ)
      B.oak.add(wb(w, u0, 0.03, 0, u1, 0.07, D - 0.25, 0.5), "#ffffff");
      cut(w, u0, u1, 1.2, D - 0.25, (a, b, c, d) => B.oak.add(wb(w, a, H1, c, b, FL, d, 0.5), "#f4f0ea"));
      // len chân tường sơn trắng
      B.paint.add(wb(w, u0, 0.07, D - 0.265, u1, 0.16, D - 0.25, 1), "#f1ede6", { ray: false });
      cut(w, u0, u1, 1.2, D - 0.25, (a, b) => B.paint.add(wb(w, a, FL, D - 0.265, b, FL + 0.09, D - 0.25, 1), "#f1ede6", { ray: false }));
      // tường sau cao hết hai tầng sơn mịn, đầu hồi đá vôi
      B.paint.add(wb(w, u0, 0, D - 0.25, u1, TOP, D, 1), IN, { ao: [0, 0.5] });
      ws(w, u0, 0, D - 0.25, u1, TOP, D);
      B.limestone.add(worldUV(wb(w, u0, 0, D, u1, TOP, D + 0.06, 1)), LIME, { ray: false });
      for (const [ua, ub] of [[u0 - 0.06, u0 + 0.2], [u1 - 0.2, u1 + 0.06]] as const) {
        if (w === W2 && ub > u1 - 0.3) continue; // dãy trái nối thẳng vào dãy sau, không có tường hồi ở đó
        B.limestone.add(worldUV(wb(w, ua, 0, -1.25, ub, TOP, D + 0.06, 1)), LIME, { vary: 0.03 });
        ws(w, ua, 0, -1.25, ub, TOP, D);
        // mặt trong tường hồi sơn mịn như các tường khác
        const ui = ua < u0 ? ub : ua, du = ua < u0 ? 0.015 : -0.015;
        B.paint.add(wb(w, Math.min(ui, ui + du), 0.03, 0, Math.max(ui, ui + du), H0, D - 0.25, 1), IN);
        B.paint.add(wb(w, Math.min(ui, ui + du), H1, 1.21, Math.max(ui, ui + du), CEIL, D - 0.25, 1), IN);
      }
      // trần tầng trệt ốp gỗ, sàn tầng trên dày, mặt đứng sẫm
      for (let u = u0; u < u1; u += 0.15) cut(w, u + 0.005, u + 0.145, 0, D - 0.25, (a, b, c, d) => B.teakDark.add(worldUV(wb(w, a, H0 - 0.12, c, b, H0 - 0.09, d, 4)), "#8a6446", { vary: 0.06, ray: false }));
      cut(w, u0, u1, 0, D - 0.25, (a, b, c, d) => B.dark.add(wb(w, a, H0 - 0.09, c, b, H0, d, 2), "#16130f", { ray: false }));
      cut(w, u0, u1, -0.05, D - 0.25, (a, b, c, d) => {
        B.plain.add(wb(w, a, H0, c, b, H1, d, 1), FASCIA, { vary: 0.02, ray: false });
        ws(w, a, H0, Math.max(0, c), b, H1, d);
      });
      // ban công tầng trên (lùi 1.2 m): sàn gỗ ngoài trời + lan can kính
      for (let v = 0; v < 1.2; v += 0.15) B.teak.add(worldUV(wb(w, g0, H1, v + 0.004, g1, FL, v + 0.146, 2)), "#a48262", { vary: 0.06, ray: false });
      k.glass.push(wb(w, g0, FL, 0.02, g1, FL + 1.0, 0.04, 20));
      B.metal.add(wb(w, g0, FL + 1.0, 0.0, g1, FL + 1.03, 0.06, 4), "#2a2a2c");
      // trần tầng trên, mái đua ra 1 m che ban công, viền mái sẫm
      B.plain.add(wb(w, u0, CEIL, 1.2, u1, ROOF, D - 0.25, 1), "#cfc7ba", { ray: false });
      B.plain.add(wb(w, u0 - 0.05, ROOF, -1.0, u1 + 0.05, TOP, D + 0.06, 1), FASCIA, { vary: 0.02, ray: false });
      ws(w, u0, ROOF, -1.0, u1, TOP, D);
      for (let u = g0 + 1.2; u < g1 - 0.6; u += 2.4) {
        glow(new THREE.CircleGeometry(0.06, 16).rotateX(Math.PI / 2).applyMatrix4(new THREE.Matrix4().makeTranslation(P(w, u, ROOF - 0.005, -0.5))), [6, 4.6, 3.2]);
        wup(w, u, ROOF - 0.1, -0.5, 0.9, WARM, 5, V(0, -1, 0), -0.2);
      }
      // mặt kính: tầng trệt sát mép, tầng trên lùi 1.2 m; khung đen mảnh mỗi 1.2 m
      for (let u = g0; u <= g1 + 0.01; u += 1.2) {
        B.plain.add(wb(w, u - 0.022, 0, -0.03, u + 0.022, H0, 0.03), FRAME, { ray: false });
        B.plain.add(wb(w, u - 0.022, H1, 1.17, u + 0.022, CEIL, 1.23), FRAME, { ray: false });
      }
      B.plain.add(wb(w, g0, H0 - 0.13, -0.03, g1, H0 - 0.08, 0.03), FRAME, { ray: false });
      // cửa kính trượt đang mở ở giữa mặt kính tầng trệt (lối vào nhà từ sân trong)
      const da = g0 + Math.floor((g1 - g0) / 2.4) * 1.2, db = da + 1.2;
      k.glass.push(wb(w, g0, 0, -0.01, da, H0, 0.01, 20));
      if (db < g1 - 0.05) k.glass.push(wb(w, db, 0, -0.01, g1, H0, 0.01, 20));
      // cánh trượt nằm chồng ra ngoài ô kính bên cạnh: khung nhôm đen, tay nắm thanh dài
      k.glass.push(wb(w, db + 0.03, 0.04, -0.075, db + 1.2, H0 - 0.17, -0.065, 20));
      B.plain.add(wb(w, db, 0.02, -0.085, db + 1.23, 0.07, -0.055, 2), FRAME, { ray: false });
      B.plain.add(wb(w, db, H0 - 0.2, -0.085, db + 1.23, H0 - 0.15, -0.055, 2), FRAME, { ray: false });
      for (const uu of [db, db + 1.2]) B.plain.add(wb(w, uu, 0.02, -0.085, uu + 0.03, H0 - 0.15, -0.055, 1), FRAME, { ray: false });
      B.metal.add(wb(w, db + 0.09, 0.55, -0.1, db + 0.115, 1.75, -0.085, 2), "#2a2a2c");
      B.plain.add(wb(w, da - 0.05, 0, -0.06, db + 1.25, 0.012, 0.06, 2), FRAME, { ray: false });
      wsW(w, g0, 0, -0.06, da + 0.02, H0, 0.06);
      if (db < g1 - 0.05) wsW(w, db, 0, -0.09, g1, H0, 0.06);
      k.glass.push(wb(w, g0, H1, 1.19, g1, CEIL, 1.21, 20));
      wsW(w, g0, H1, 1.15, g1, CEIL, 1.25);
      wsW(w, g0, FL, -0.02, g1, FL + 1.0, 0.08);
      // tường đặc tầng trên chỗ không có kính (góc nối hai dãy)
      if (g0 > u0 + 0.1) B.paint.add(wb(w, u0, H1, 1.2, g0, CEIL, 1.45, 1), IN, { ray: false });
      // đèn âm trần hai tầng + ánh sáng dội trong phòng
      for (let u = u0 + 1.2; u < u1 - 0.6; u += 2.4) {
        for (const v of [1.6, D - 2.2]) {
          glow(new THREE.CircleGeometry(0.06, 16).rotateX(Math.PI / 2).applyMatrix4(new THREE.Matrix4().makeTranslation(P(w, u, H0 - 0.125, v))), [6, 4.6, 3.2]);
          glow(new THREE.CircleGeometry(0.06, 16).rotateX(Math.PI / 2).applyMatrix4(new THREE.Matrix4().makeTranslation(P(w, u, CEIL - 0.005, v + 0.6))), [6, 4.6, 3.2]);
        }
        wup(w, u, H0 - 0.3, D / 2, 1.0, WARM, 6.5, V(0, -1, 0), -0.3);
        wup(w, u, CEIL - 0.3, (D + 1.2) / 2, 0.8, WARM, 6, V(0, -1, 0), -0.3);
      }
      // trần tầng trên: khe gió điều hoà âm trần, đầu báo khói
      for (let u = u0 + 2.4; u < u1 - 1; u += 4.8) {
        B.dark.add(wb(w, u - 0.6, CEIL - 0.004, D - 1.3, u + 0.6, CEIL, D - 1.22, 1), "#1b1b1c", { ray: false });
        for (const dv of [-0.025, 0.025]) B.plain.add(wb(w, u - 0.6, CEIL - 0.006, D - 1.26 + dv - 0.004, u + 0.6, CEIL - 0.004, D - 1.26 + dv + 0.004, 1), "#e8e6e1", { ray: false });
        const sp = P(w, u + 1.2, 0, D / 2 + 0.5);
        B.plain.add(new THREE.CylinderGeometry(0.06, 0.065, 0.035, 20).translate(sp.x, CEIL - 0.018, sp.z), "#f2f1ee", { ray: false });
      }
      for (let u = u0 + 2; u < u1 - 1; u += 4) {
        wup(w, u, 1.7, D / 2, 0.5, WARM, 6.5);
        wup(w, u, 5.1, (D + 1.2) / 2, 0.4, WARM, 5.5);
      }
    };

    /** rèm voan: một nếp gấp mỗi 11 cm, treo sát kính */
    const curtain = (w: Wing, ua: number, ub: number, y0: number, y1: number, v: number) => {
      for (let u = ua; u < ub; u += 0.11)
        B.fabric.add(worldUV(new THREE.CylinderGeometry(0.05, 0.05, y1 - y0, 8, 1, true).scale(1, 1, 0.6).applyMatrix4(wm(w, u, (y0 + y1) / 2, v))), "#f0ebe2", { ray: false, dirK: 0.3 });
    };
    /** giường đôi: đầu giường gỗ sát tường sau, nệm, chăn, gối; hai tab đầu giường (mẫu thật) + đèn ngủ */
    const bed = (w: Wing, u: number, y: number, accent = "#7d8f9c") => {
      const vb = w.D - 0.25;
      luxBed(wm(w, u, y, vb, 0), accent);
      for (const su of [-1.65, 1.65]) {
        const st = wplace(w, "side_table_01", u + su, y, vb - 0.3, 0, 0.95);
        const p = P(w, u + su, 0, vb - 0.3);
        bedLamp(p.x, y + (st ? st.y : 0.52), p.z);
      }
      rugW(w, u - 1.6, vb - 3.0, u + 1.6, vb - 0.6, y);
    };
    const rugW = (w: Wing, ua: number, va: number, ub: number, vb: number, y: number) => {
      const a = P(w, ua, 0, va), b = P(w, ub, 0, vb);
      rug(k, Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z), y);
    };
    /** kệ sách dài sát tường sau */
    const shelf = (w: Wing, ua: number, ub: number, y: number, rows = 6) => {
      const vb = w.D - 0.25;
      B.teakDark.add(worldUV(wb(w, ua, y, vb - 0.03, ub, y + rows * 0.42, vb, 1)), "#5b3e2b", { ray: false });
      for (let u = ua; u <= ub + 0.01; u += (ub - ua) / Math.max(1, Math.round((ub - ua) / 0.9))) B.teakDark.add(worldUV(wb(w, u - 0.015, y, vb - 0.36, u + 0.015, y + rows * 0.42, vb, 1)), "#5b3e2b", { ray: false });
      for (let sh = 0; sh <= rows; sh++) {
        const yy = y + 0.03 + sh * 0.42;
        B.teakDark.add(worldUV(wb(w, ua, yy, vb - 0.36, ub, yy + 0.025, vb, 1)), "#5b3e2b", { ray: false });
        if (sh === rows) continue;
        let u = ua + 0.04;
        while (u < ub - 0.08) {
          if (r() < 0.08) { u += 0.25 + r() * 0.2; continue; }
          const bw = 0.025 + r() * 0.035, hb = 0.2 + r() * 0.14, d = 0.17 + r() * 0.08;
          const col = new THREE.Color().setHSL(r() < 0.6 ? 0.03 + r() * 0.1 : 0.55 + r() * 0.1, 0.2 + r() * 0.35, 0.18 + r() * 0.4);
          B.plain.add(wb(w, u, yy + 0.025, vb - 0.03 - d, u + bw, yy + 0.025 + hb, vb - 0.03, 1), col, { ray: false });
          u += bw + 0.002;
        }
      }
      wup(w, (ua + ub) / 2, y + rows * 0.42 - 0.1, vb - 0.6, 0.6, WARM, 2.6, V(0, -1, -0.1), 0.2);
    };
    /** đèn sàn cạnh sofa / ghế đọc sách */
    const floorLamp = (w: Wing, u: number, y: number, v: number) => {
      const p = P(w, u, 0, v);
      B.metal.add(new THREE.CylinderGeometry(0.012, 0.012, 1.5, 8).translate(p.x, y + 0.75, p.z), "#2b2b2d");
      B.metal.add(new THREE.CylinderGeometry(0.14, 0.16, 0.02, 20).translate(p.x, y + 0.01, p.z), "#2b2b2d");
      glow(new THREE.CylinderGeometry(0.17, 0.2, 0.28, 20, 1, true).translate(p.x, y + 1.55, p.z), [2.6, 1.9, 1.1]);
      up(p.x, y + 1.4, p.z, 0.8, WARM, 3.2);
    };


    /* ---- vách ngăn phòng, cửa, thiết bị vệ sinh, tủ quần áo ---- */
    // hình dựng trong hệ toạ độ dãy nhà (x = u, z = -v) → thế giới
    const toW = (w: Wing, g: THREE.BufferGeometry) => g.applyMatrix4(w.M);
    const DOOR_H = 2.12, SKIRT = "#f1ede6", DOORC = "#f1eee8";
    /** vách sơn trắng dày 12 cm theo trục: "u" = vách nằm tại u = c chạy theo v; "v" = vách tại v = c chạy theo u.
     *  doors: [đầu, cuối, góc mở] — cánh gỗ sồi bản lề ở đầu, góc dương mở về phía v tăng (vách "v") hoặc u giảm (vách "u") */
    const wall = (w: Wing, ax: "u" | "v", c: number, a0: number, a1: number, y0: number, y1: number, doors: [number, number, number][] = []) => {
      const T = 0.06;
      const bx = (s0: number, e0: number, ya: number, yb: number, t = T) => (ax === "u" ? wb(w, c - t, ya, s0, c + t, yb, e0, 1) : wb(w, s0, ya, c - t, e0, yb, c + t, 1));
      const piece = (s0: number, e0: number) => {
        if (e0 - s0 < 0.01) return;
        B.paint.add(bx(s0, e0, y0, y1), PAINT);
        B.paint.add(bx(s0, e0, y0, y0 + 0.09, T + 0.012), SKIRT, { ray: false });
        if (ax === "u") ws(w, c - T, y0, s0, c + T, y1, e0);
        else ws(w, s0, y0, c - T, e0, y1, c + T);
      };
      let s0 = a0;
      for (const [d0, d1, ang] of [...doors].sort((p, q) => p[0] - q[0])) {
        piece(s0, d0);
        B.paint.add(bx(d0, d1, y0 + DOOR_H, y1), PAINT, { ray: false });
        // khung cửa gỗ sồi ôm hai mặt vách
        for (const [ja, jb, ya, yb] of [[d0, d0 + 0.045, y0, y0 + DOOR_H], [d1 - 0.045, d1, y0, y0 + DOOR_H], [d0, d1, y0 + DOOR_H - 0.045, y0 + DOOR_H]])
          B.paint.add(bx(ja, jb, ya, yb, T + 0.014), "#f3f0ea", { ray: false });
        // cánh cửa gỗ phẳng + tay nắm đen
        const wd = d1 - d0 - 0.1, H = DOOR_H - 0.06;
        const hinge = new THREE.Matrix4().makeRotationY((ax === "u" ? Math.PI / 2 : 0) + ang);
        hinge.setPosition(ax === "u" ? c : d0 + 0.05, y0 + 0.01, ax === "u" ? -(d0 + 0.05) : -c);
        B.paint.add(toW(w, box(0, 0, -0.02, wd, H, 0.02, 1).applyMatrix4(hinge)), DOORC, { ray: false });
        for (const sz of [-1, 1]) B.metal.add(toW(w, box(wd - 0.2, 1.02, sz * 0.025 - 0.006, wd - 0.06, 1.04, sz * 0.025 + 0.006, 1).applyMatrix4(hinge)), "#222224");
        // công tắc đèn cạnh cửa, hai mặt vách
        for (const sd of [-1, 1]) {
          const f = c + sd * (T + 0.004), sw = d1 + 0.16;
          B.gloss.add(ax === "u" ? wb(w, f - 0.004, y0 + 1.06, sw - 0.04, f + 0.004, y0 + 1.14, sw + 0.04, 1) : wb(w, sw - 0.04, y0 + 1.06, f - 0.004, sw + 0.04, y0 + 1.14, f + 0.004, 1), "#f4f3ef", { ray: false });
          B.dark.add(ax === "u" ? wb(w, f - 0.006, y0 + 1.098, sw - 0.025, f + 0.006, y0 + 1.102, sw + 0.025, 1) : wb(w, sw - 0.025, y0 + 1.098, f - 0.006, sw + 0.025, y0 + 1.102, f + 0.006, 1), "#9a9893", { ray: false });
        }
        s0 = d1;
      }
      piece(s0, a1);
    };
    /** sàn phòng tắm lát đá khổ lớn 60 × 120, ron mảnh */
    const tiles = (w: Wing, ua: number, ub: number, va: number, vb: number, y: number) => {
      B.limestone.add(worldUV(wb(w, ua, y, va, ub, y + 0.012, vb, 0.5)), "#ddd9d2", { ray: false });
      for (let u = ua + 0.6; u < ub - 0.05; u += 0.6) B.dark.add(wb(w, u - 0.002, y + 0.012, va, u + 0.002, y + 0.0135, vb, 1), "#8c8780", { ray: false });
      for (let v = va + 1.2; v < vb - 0.05; v += 1.2) B.dark.add(wb(w, ua, y + 0.012, v - 0.002, ub, y + 0.0135, v + 0.002, 1), "#8c8780", { ray: false });
    };
    /** ốp đá sáng một mảng tường (mặt tường tại v = vb, nhìn về phía mặt kính) */
    const cladBack = (w: Wing, ua: number, ub: number, y: number, h: number) =>
      B.gloss.add(wb(w, ua, y, w.D - 0.265, ub, y + h, w.D - 0.25, 1), "#e4e0d9", { ray: false });
    /** lavabo treo tường: tủ gỗ sồi lơ lửng, mặt đá, chậu sứ, vòi âm tường, gương có đèn hắt viền.
     *  dựng quanh gốc: lưng sát tường tại z = 0, nhìn +z; M đặt vào phòng */
    const vanity = (w: Wing, M: THREE.Matrix4, wdt: number, sinks: number) => {
      const P0 = (g: THREE.BufferGeometry) => toW(w, g.applyMatrix4(M));
      B.oak.add(worldUV(P0(box(-wdt / 2, 0.34, 0, wdt / 2, 0.82, 0.5, 1))), "#e2d6c4", { ray: false });
      B.dark.add(P0(box(-wdt / 2 + 0.02, 0.3, 0.02, wdt / 2 - 0.02, 0.34, 0.46, 1)), "#141210", { ray: false });
      B.limestone.add(worldUV(P0(box(-wdt / 2 - 0.01, 0.82, 0, wdt / 2 + 0.01, 0.85, 0.52, 1))), "#f0ede7", { ray: false });
      for (let i = 0; i < sinks; i++) {
        const x = sinks === 1 ? 0 : (i - 0.5) * wdt * 0.5;
        // chậu sứ đặt bàn: thành mỏng, lòng chậu trũng
        const bowl = new THREE.LatheGeometry([[0, 0], [0.16, 0], [0.2, 0.025], [0.215, 0.13], [0.2, 0.13], [0.185, 0.035], [0.15, 0.02], [0, 0.02]].map(([a, b]) => new THREE.Vector2(a, b)), 40);
        B.gloss.add(P0(bowl.scale(1.12, 1, 0.82).translate(x, 0.85, 0.27)), "#f6f4ef", { ray: false });
        B.metal.add(P0(new THREE.CylinderGeometry(0.02, 0.02, 0.004, 16).translate(x, 0.872, 0.27)), "#c9c9cb");
        B.metal.add(P0(new THREE.CylinderGeometry(0.011, 0.011, 0.17, 10).rotateX(Math.PI / 2).translate(x, 1.12, 0.085)), "#d4d4d6");
      }
      // chai xà phòng, khăn cuộn trên mặt đá (chỉ khi mặt đá đủ rộng); thảm chân trước tủ
      if (wdt >= 0.9) {
        const bx = wdt / 2 - 0.07;
        B.gloss.add(P0(new THREE.CylinderGeometry(0.032, 0.034, 0.16, 16).translate(bx, 0.93, 0.1)), "#e9e4dc", { ray: false });
        B.metal.add(P0(new THREE.CylinderGeometry(0.008, 0.008, 0.05, 8).translate(bx, 1.035, 0.1)), "#2a2a2c");
        B.metal.add(P0(box(bx - 0.06, 1.055, 0.095, bx, 1.065, 0.105, 1)), "#2a2a2c");
        B.gloss.add(P0(new THREE.CylinderGeometry(0.026, 0.028, 0.12, 14).translate(bx, 0.91, 0.2)), "#3f4a44", { ray: false });
        for (let i = 0; i < 2; i++) B.fabric.add(worldUV(P0(new THREE.CylinderGeometry(0.042, 0.042, 0.26, 14).rotateX(Math.PI / 2).translate(-wdt / 2 + 0.055, 0.892 + i * 0.082, 0.26))), "#f1ede6", { ray: false, dirK: 0.3 });
      }
      B.fabric.add(worldUV(P0(rbox(0.8, 0.012, 0.5, 0.005).translate(0, 0.006, 0.85))), "#d8d2c6", { ray: false, dirK: 0.3 });
      // gương: đèn LED hắt sau lưng tạo viền sáng
      glow(P0(box(-wdt / 2 + 0.03, 1.2, 0.004, wdt / 2 - 0.03, 2.12, 0.008, 1)), [2.4, 2.0, 1.5]);
      B.metal.add(P0(box(-wdt / 2 + 0.06, 1.23, 0.008, wdt / 2 - 0.06, 2.09, 0.022, 1)), "#e1e5e7");
      const c = new THREE.Vector3(0, 1.7, 0.4).applyMatrix4(M).applyMatrix4(w.M);
      up(c.x, c.y, c.z, 0.7, WARM, 2.4);
    };
    /** bồn cầu treo tường: thân sứ trắng bo tròn, nắp mỏng, nút xả đen trên tường */
    const toilet = (w: Wing, M: THREE.Matrix4) => {
      const P0 = (g: THREE.BufferGeometry) => toW(w, g.applyMatrix4(M));
      B.gloss.add(P0(rbox(0.37, 0.3, 0.55, 0.13, 4).translate(0, 0.43, 0.275)), "#f6f4ef", { ray: false });
      B.gloss.add(P0(rbox(0.37, 0.025, 0.5, 0.012, 2).translate(0, 0.592, 0.27)), "#f8f6f2", { ray: false });
      B.plain.add(P0(box(-0.11, 0.98, 0, 0.11, 1.13, 0.012, 1)), "#232325", { ray: false });
      // móc giấy + thanh treo khăn inox
      B.metal.add(P0(new THREE.CylinderGeometry(0.009, 0.009, 0.5, 10).rotateZ(Math.PI / 2).translate(-0.62, 1.0, 0.06)), "#cfcfd1");
      for (const x of [-0.85, -0.39]) B.metal.add(P0(new THREE.CylinderGeometry(0.008, 0.008, 0.06, 8).rotateX(Math.PI / 2).translate(x, 1.0, 0.03)), "#cfcfd1");
      B.fabric.add(worldUV(P0(box(-0.8, 0.62, 0.052, -0.44, 1.01, 0.068, 1))), "#ece6da", { ray: false, dirK: 0.3 });
    };
    /** buồng tắm đứng: khay đá sẫm, ốp đá sau lưng, sen trần, hốc đèn, rãnh thoát dài; kính theo danh sách cạnh */
    const shower = (w: Wing, ua: number, ub: number, va: number, vb: number, y: number, panes: ["u" | "v", number, number, number][]) => {
      B.limestone.add(worldUV(wb(w, ua, y, va, ub, y + 0.018, vb, 0.5)), "#b9b4ac", { ray: false });
      B.metal.add(wb(w, ua + 0.08, y + 0.018, vb - 0.12, ub - 0.08, y + 0.02, vb - 0.08, 1), "#3a3a3c");
      cladBack(w, ua, ub, y, 2.5);
      const cu = (ua + ub) / 2, cv = (va + vb) / 2;
      const p = P(w, cu, 0, cv);
      B.metal.add(new THREE.CylinderGeometry(0.15, 0.15, 0.012, 28).translate(p.x, y + 2.3, p.z), "#c9c9cb");
      B.metal.add(new THREE.CylinderGeometry(0.008, 0.008, CEIL - FL - 2.3, 8).translate(p.x, y + 2.3 + (CEIL - FL - 2.3) / 2, p.z), "#c9c9cb");
      glow(wb(w, cu - 0.3, y + 1.15, vb - 0.27, cu + 0.3, y + 1.16, vb - 0.265, 1), [2.6, 2.0, 1.4]);
      wup(w, cu, y + 1.3, vb - 0.5, 0.35, WARM, 1.6);
      for (const [ax, c, s0, e0] of panes) {
        k.glass.push(ax === "u" ? wb(w, c - 0.005, y + 0.02, s0, c + 0.005, y + 2.05, e0, 20) : wb(w, s0, y + 0.02, c - 0.005, e0, y + 2.05, c + 0.005, 20));
        B.plain.add(ax === "u" ? wb(w, c - 0.012, y + 2.05, s0, c + 0.012, y + 2.075, e0, 1) : wb(w, s0, y + 2.05, c - 0.012, e0, y + 2.075, c + 0.012, 1), FRAME, { ray: false });
      }
    };
    /** tủ quần áo âm tường: cánh gỗ óc chó kịch trần, khe chia cánh, tay nắm dài; ô giữa kính có đèn, quần áo treo */
    const wardrobe = (w: Wing, M: THREE.Matrix4, wdt: number) => {
      const P0 = (g: THREE.BufferGeometry) => toW(w, g.applyMatrix4(M));
      const H = 2.55, d = 0.6, niche = wdt >= 1.8 ? 0.9 : 0;
      const side = (x0: number, x1: number) => {
        B.teakDark.add(worldUV(P0(box(x0, 0, 0, x1, H, d, 1))), "#b88d68", { vary: 0.03 });
        const nd = Math.max(1, Math.round((x1 - x0) / 0.5));
        for (let i = 1; i < nd; i++) {
          const x = x0 + ((x1 - x0) * i) / nd;
          B.dark.add(P0(box(x - 0.003, 0.02, d, x + 0.003, H - 0.02, d + 0.002, 1)), "#1a130e", { ray: false });
          B.metal.add(P0(box(x - 0.04 - 0.008, 0.9, d, x - 0.04 + 0.008, 1.6, d + 0.025, 1)), "#2a2a2c");
        }
      };
      if (!niche) side(-wdt / 2, wdt / 2);
      else {
        side(-wdt / 2, -niche / 2);
        side(niche / 2, wdt / 2);
        B.teakDark.add(worldUV(P0(box(-niche / 2, 0, 0, niche / 2, 0.04, d, 1))), "#b88d68");
        B.teakDark.add(worldUV(P0(box(-niche / 2, H - 0.04, 0, niche / 2, H, d, 1))), "#b88d68");
        B.plain.add(P0(box(-niche / 2, 0.04, 0, niche / 2, H - 0.04, 0.02, 1)), "#2c241d", { ray: false });
        glow(P0(box(-niche / 2 + 0.02, H - 0.06, d - 0.1, niche / 2 - 0.02, H - 0.05, d - 0.06, 1)), [1.8, 1.4, 0.95]);
        B.metal.add(P0(new THREE.CylinderGeometry(0.008, 0.008, niche - 0.04, 8).rotateZ(Math.PI / 2).translate(0, 2.2, d / 2)), "#c9c9cb");
        for (let x = -niche / 2 + 0.07; x < niche / 2 - 0.05; x += 0.05 + r() * 0.03) {
          const col = new THREE.Color().setHSL(r() < 0.5 ? 0.08 + r() * 0.05 : 0.58 + r() * 0.06, 0.1 + r() * 0.25, 0.25 + r() * 0.5);
          B.fabric.add(worldUV(P0(box(x, 1.25 + r() * 0.3, d / 2 - 0.22, x + 0.018, 2.17, d / 2 + 0.22, 1))), col, { ray: false, dirK: 0.3 });
        }
        for (let i = 0; i < 4; i++) B.fabric.add(worldUV(P0(rbox(0.32, 0.07, 0.3, 0.02).translate(-0.2 + (i % 2) * 0.4, 0.55 + Math.floor(i / 2) * 0.08, d / 2))), i % 2 ? "#cbbfae" : "#4c5560", { ray: false, dirK: 0.3 });
        B.teakDark.add(worldUV(P0(box(-niche / 2, 0.5, 0.02, niche / 2, 0.52, d, 1))), "#b88d68", { ray: false });
        k.glass.push(P0(box(-niche / 2, 0.04, d - 0.01, niche / 2, H - 0.04, d, 20)));
        const c = new THREE.Vector3(0, 1.8, d + 0.3).applyMatrix4(M).applyMatrix4(w.M);
        up(c.x, c.y, c.z, 0.35, WARM, 1.8);
      }
      const a = new THREE.Vector3(-wdt / 2, 0, 0).applyMatrix4(M).applyMatrix4(w.M), b = new THREE.Vector3(wdt / 2, H, d).applyMatrix4(M).applyMatrix4(w.M);
      solid(Math.min(a.x, b.x), a.y, Math.min(a.z, b.z), Math.max(a.x, b.x), b.y, Math.max(a.z, b.z));
    };
    /** ma trận đặt đồ trong hệ dãy nhà: gốc tại (u, y, v), quay a (a = 0: nhìn ra mặt kính, π/2: nhìn về u tăng) */
    const lm = (u: number, y: number, v: number, a = 0) => new THREE.Matrix4().makeRotationY(a).setPosition(u, y, -v);

    holeOf.set(W1, { a: -7.8, b: -4.2, v: W1.D - 1.42 });
    shell(W1);
    shell(W2);

    /* ---- dãy sau, tầng trệt: bàn ăn – cầu thang – phòng khách – góc đọc sách ---- */
    {
      const w = W1, D = w.D;
      // bàn ăn gỗ (mẫu thật) + 6 ghế + 3 đèn thả cầu kính
      const du = XL - 1.2, dv = D / 2 - 0.4;
      wplace(w, "dining_table", du, 0.07, dv, 0);
      rugW(w, du - 2.0, dv - 1.8, du + 2.0, dv + 1.8, 0.07);
      for (let i = 0; i < 6; i++) {
        const su = (i % 3 - 1) * 0.68, sv = i < 3 ? -1 : 1;
        wplace(w, "dining_chair_02", du + su, 0.07, dv + sv * 0.95, sv < 0 ? Math.PI : 0);
      }
      for (const su of [-0.75, 0, 0.75]) { const p = P(w, du + su, 0, dv); pendant(p.x, H0 - 0.09, p.z); }
      wplace(w, "potted_plant_01", XL - 3.9, 0.07, D - 0.9, 0.4);
      // cầu thang: bậc gỗ sồi dày 7,5 cm bay khỏi tường, dầm thép đen mép ngoài, đèn âm tường từng bậc,
      // lan can kính cường lực tay vịn gỗ sồi; tầng trên khoét ô thông tầng có lan can kính bao quanh
      const s0 = XL + 2.2, n = 18, run = 0.27, rise = FL / n, va = D - 1.35, vb = D - 0.25, slope = rise / run;
      const hole = holeOf.get(w)!;
      for (let i = 0; i < n - 1; i++) wsW(w, s0 + i * run, 0, va, s0 + (i + 1) * run + 0.03, rise * (i + 1), vb);
      {
        // đi lên được: khoét sàn tầng trên phía trên các bậc; lan can kính quanh ô thông tầng chặn lại
        const a = P(w, s0 - 0.05, 0, va - 0.02), b = P(w, s0 + (n - 1) * run + 0.03, 0, vb + 0.02);
        carve.push([Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z), H0 - 0.3, H1 + 0.05]);
        wsW(w, s0 + 0.1, 0, va - 0.07, hole.b, FL + 1.0, va - 0.03);
      }
      for (let i = 0; i < n - 1; i++) {
        const u = s0 + i * run, y = rise * (i + 1);
        B.oak.add(wb(w, u + 0.004, y - 0.075, va, u + run + 0.03, y, vb - 0.004, 0.5), "#f3ece2", { ray: false });
        glow(wb(w, u + 0.06, y + 0.07, vb - 0.006, u + 0.22, y + 0.09, vb - 0.002, 1), [3.4, 2.6, 1.7]);
        if (i % 3 === 1) wup(w, u + 0.14, y + 0.12, vb - 0.25, 0.22, WARM, 1.3, V(0, -0.5, 1), -0.2);
      }
      // khối nghiêng theo dốc cầu thang (cắt xiên theo đường mũi bậc)
      const slant = (ua: number, ub: number, yb: number, yt: number, v0: number, v1: number) => {
        const g = new THREE.BoxGeometry(ub - ua, yt - yb, v1 - v0, Math.max(1, Math.ceil((ub - ua) / 0.5)), 1, 1).translate((ua + ub) / 2, (yb + yt) / 2, -(v0 + v1) / 2);
        const ps = g.getAttribute("position");
        for (let i = 0; i < ps.count; i++) ps.setY(i, ps.getY(i) + (ps.getX(i) - s0) * slope);
        g.computeVertexNormals();
        return toW(w, g);
      };
      const ue = hole.b;
      k.glass.push(slant(s0, ue, rise - 0.26, rise + 0.92, va - 0.05, va - 0.038));
      B.oak.add(worldUV(slant(s0 - 0.02, ue, rise + 0.92, rise + 0.975, va - 0.075, va - 0.013)), "#e6dccb", { ray: false });
      B.plain.add(slant(s0, ue, rise - 0.36, rise - 0.07, va - 0.022, va), FRAME, { ray: false });
      // ô thông tầng: viền sơn trắng quanh mép sàn bị khoét, lan can kính + tay vịn gỗ
      B.paint.add(wb(w, hole.a, H0 - 0.12, hole.v, hole.b, FL - 0.002, hole.v + 0.01, 1), PAINT, { ray: false });
      B.paint.add(wb(w, hole.a, H0 - 0.12, hole.v, hole.a + 0.01, FL - 0.002, vb, 1), PAINT, { ray: false });
      k.glass.push(wb(w, hole.a, FL, hole.v - 0.026, hole.b, FL + 1.0, hole.v - 0.014, 20));
      k.glass.push(wb(w, hole.a - 0.026, FL, hole.v - 0.02, hole.a - 0.014, FL + 1.0, vb, 20));
      wsW(w, hole.a, FL - 0.5, hole.v - 0.06, hole.b, FL + 1.0, hole.v + 0.02);
      wsW(w, hole.a - 0.06, FL - 0.5, hole.v - 0.02, hole.a + 0.02, FL + 1.0, vb);
      B.oak.add(worldUV(wb(w, hole.a - 0.05, FL + 1.0, hole.v - 0.05, hole.b, FL + 1.055, hole.v + 0.01, 1)), "#e6dccb", { ray: false });
      B.oak.add(worldUV(wb(w, hole.a - 0.05, FL + 1.0, hole.v - 0.05, hole.a + 0.01, FL + 1.055, vb, 1)), "#e6dccb", { ray: false });
      // ba đèn cầu kính mờ thả dài giữa ô thông tầng
      for (let j = 0; j < 3; j++) {
        const pu = hole.a + 0.8 + j * 1.05, pv = (va + vb) / 2 + (j - 1) * 0.12, py = FL + 0.55 - j * 0.35;
        const p = P(w, pu, 0, pv);
        B.dark.add(new THREE.CylinderGeometry(0.003, 0.003, CEIL - py, 5).translate(p.x, (CEIL + py) / 2, p.z), "#1a1a1a", { ray: false });
        B.metal.add(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 16).translate(p.x, CEIL - 0.01, p.z), "#d0c8b8");
        glow(new THREE.SphereGeometry(0.11, 20, 14).translate(p.x, py - 0.11, p.z), [3.6, 2.8, 1.8]);
        up(p.x, py - 0.11, p.z, 1.0, WARM, 4.5);
      }
      // phòng khách: sofa dài nhìn ra sân trong, hai ghế bành, bàn trà tròn, thảm, đèn sàn, cây lớn
      const lu = (XL + X) / 2 + 2.6, lv = D - 0.85;
      sofa(k, wm(w, lu, 0.07, lv), 3, ["#46668a", "#d9cdb5", "#b5764d"]);
      wplace(w, "coffee_table_round_01", lu, 0.07, lv - 1.5, 0, 0.9);
      wplace(w, "modern_arm_chair_01", lu - 2.4, 0.07, lv - 1.6, Math.PI / 2 + 0.35);
      wplace(w, "modern_arm_chair_01", lu + 2.4, 0.07, lv - 1.6, -Math.PI / 2 - 0.35);
      wplace(w, "Ottoman_01", lu, 0.07, lv - 3.0, 0, 0.75);
      rugW(w, lu - 2.6, lv - 3.6, lu + 2.6, lv - 0.2, 0.07);
      floorLamp(w, lu - 2.0, 0.07, lv + 0.2);
      wplace(w, "potted_plant_01", lu + 2.6, 0.07, lv + 0.15, 1.3, 1.1);
      wplace(w, "chess_set", lu + 0.15, 0.07 + 0.44, lv - 1.5, 0.3, 0.75);
      // tranh lớn trên tường sau
      B.plain.add(wb(w, lu - 1.3, 1.25, D - 0.28, lu + 1.3, 2.75, D - 0.25), "#101010", { ray: false });
      B.plain.add(wb(w, lu - 1.25, 1.3, D - 0.29, lu + 1.25, 2.7, D - 0.28), "#a35a3f", { ray: false, tint: (q, c) => c.multiplyScalar(0.6 + 0.8 * fbm(q.x * 2.5 + q.z, q.y * 2.5)) });
      wup(w, lu, 2.95, D - 0.6, 0.7, WARM, 2.5, V(0, -1, 0.15), 0.3);
      // góc đọc sách: kệ sách dài, ghế lounge + ghế đôn, bàn nhỏ, đèn sàn
      const ru = X - 4.4;
      shelf(w, ru - 2.2, ru + 2.2, 0.07);
      wplace(w, "mid_century_lounge_chair", ru + 0.6, 0.07, D - 2.7, Math.PI * 0.85);
      wplace(w, "Ottoman_01", ru + 0.8, 0.07, D - 3.8, 0.3, 0.65);
      wplace(w, "side_table_01", ru + 1.6, 0.07, D - 2.4, 0, 0.9);
      floorLamp(w, ru + 2.1, 0.07, D - 1.9);
      // phòng vệ sinh khách ở góc cuối dãy: cửa gỗ mở hé, lavabo treo, bồn cầu treo, sàn đá
      const y0 = 0.07, wy = H0 - 0.12;
      wall(w, "u", X - 1.7, D - 2.75, D - 0.25, y0, wy);
      wall(w, "v", D - 2.75, X - 1.76, X - 0.2, y0, wy, [[X - 1.5, X - 0.7, 1.0]]);
      tiles(w, X - 1.64, X - 0.2, D - 2.69, D - 0.25, y0);
      cladBack(w, X - 1.64, X - 0.2, y0, 2.4);
      toilet(w, lm(X - 0.9, y0, D - 0.265, 0));
      vanity(w, lm(X - 1.64, y0, D - 1.25, Math.PI / 2), 0.7, 1);
      wplace(w, "potted_plant_02", X - 0.7, 0.07, 0.7, 0.8);
      wplace(w, "potted_plant_02", XL - CY + 0.7, 0.07, 0.7, 2.2);
    }
    /* ---- dãy sau, tầng trên: phòng ngủ chính + phòng sinh hoạt ---- */
    {
      const w = W1, D = w.D;
      // dãy phòng master: phòng thay đồ (sát kính) → phòng tắm riêng (phía sau) → phòng ngủ
      wall(w, "u", 2.4, 1.21, D - 0.25, FL, CEIL, [[3.3, 4.2, -1.25]]);
      wall(w, "v", 4.4, 2.46, 6.06, FL, CEIL, [[4.95, 5.75, 1.1]]);
      wall(w, "u", 6.0, 4.46, D - 0.25, FL, CEIL);
      // phòng tắm master: sàn đá, buồng tắm kính ở góc, lavabo đôi ốp đá, bồn tắm đứng dọc vách, bồn cầu treo
      tiles(w, 2.46, 5.94, 4.46, D - 0.25, FL);
      shower(w, 2.46, 3.8, 7.0, D - 0.25, FL, [["v", 7.0, 2.46, 3.15], ["u", 3.8, 7.0, D - 0.25]]);
      cladBack(w, 3.8, 5.94, FL, 2.5);
      vanity(w, lm(4.87, FL, D - 0.265, 0), 1.6, 2);
      toilet(w, lm(5.94, FL, 6.0, -Math.PI / 2));
      // phòng thay đồ: tủ âm tường hai vách, ghế đôn giữa phòng
      wardrobe(w, lm(3.67, FL, 4.34, 0), 2.3);
      wardrobe(w, lm(2.46, FL, 2.25, Math.PI / 2), 1.8);
      wplace(w, "Ottoman_01", 4.4, FL, 2.4, 0.2, 0.8);
      rugW(w, 3.3, 1.6, 5.5, 3.4, FL);
      // phòng ngủ master
      bed(w, 8.4, FL, "#9a5b3f");
      wplace(w, "Ottoman_01", 8.0, FL, 5.55, 0, 0.62);
      wplace(w, "Ottoman_01", 8.8, FL, 5.55, 0, 0.62);
      curtain(w, 3.4, 4.7, FL, CEIL, 1.45);
      curtain(w, X - 2.2, X - 0.9, FL, CEIL, 1.45);
      wplace(w, "modern_arm_chair_01", X - 1.6, FL, 2.6, -Math.PI * 0.8);
      const lu = -0.9;
      sofa(k, wm(w, lu, FL, D - 0.85), 2.4, ["#d9cdb5", "#2f5f93"]);
      wplace(w, "modern_coffee_table_01", lu, FL, D - 2.2, Math.PI / 2, 0.95);
      rugW(w, lu - 2, D - 3.4, lu + 2, D - 0.5, FL);
      floorLamp(w, lu + 1.7, FL, D - 0.6);
      wplace(w, "potted_plant_01", lu - 2.0, FL, D - 0.8, 0.2, 0.9);
    }
    /* ---- dãy trái: sảnh vào, phòng khách nhỏ, tủ rượu sáng đèn; tầng trên phòng ngủ khách ---- */
    {
      const w = W2, D = w.D;
      // sảnh: bàn console đá, bình hoa, 3 đèn thả
      const eu = -1.5;
      B.limestone.add(worldUV(wb(w, eu - 1.0, 0.82, D - 0.75, eu + 1.0, 0.88, D - 0.3, 1)), "#e4dfd6", { ray: false });
      for (const su of [-0.9, 0.9]) B.limestone.add(worldUV(wb(w, eu + su - 0.06, 0.07, D - 0.75, eu + su + 0.06, 0.82, D - 0.3, 1)), "#e4dfd6", { ray: false });
      wplace(w, "potted_plant_04", eu + 0.5, 0.88, D - 0.52, 0, 1.6);
      for (const su of [-1.2, 0, 1.2]) { const p = P(w, eu + su, 0, D / 2 - 0.3); pendant(p.x, H0 - 0.09, p.z); }
      // phòng khách nhỏ
      const lu = -Z1 + 4.5, lv = D - 1.9;
      wplace(w, "sofa_02", lu, 0.07, lv, 0);
      wplace(w, "modern_arm_chair_01", lu + 2.0, 0.07, lv - 1.3, -Math.PI / 2 - 0.4);
      wplace(w, "modern_coffee_table_01", lu, 0.07, lv - 1.3, Math.PI / 2, 0.9);
      rugW(w, lu - 1.8, lv - 2.4, lu + 1.8, lv - 0.1, 0.07);
      floorLamp(w, lu - 1.4, 0.07, lv + 0.2);
      wplace(w, "potted_plant_01", lu - 2.3, 0.07, 0.6, 0.9);
      // tủ rượu: khung đen, kính, chai xếp nằm, đèn hắt sau lưng
      const wu0 = -(Z0 - CY) - 7.4, wu1 = wu0 + 4.8, vb = D - 0.25;
      B.plain.add(wb(w, wu0, 0.07, vb - 0.04, wu1, 2.9, vb, 1), "#141414", { ray: false });
      glow(wb(w, wu0 + 0.05, 0.2, vb - 0.05, wu1 - 0.05, 2.75, vb - 0.04, 1), [1.6, 1.05, 0.55]);
      for (let u = wu0; u <= wu1 + 0.01; u += 0.6) B.plain.add(wb(w, u - 0.02, 0.07, vb - 0.42, u + 0.02, 2.9, vb, 1), "#141414", { ray: false });
      for (let yy = 0.25; yy < 2.7; yy += 0.13)
        for (let u = wu0 + 0.08; u < wu1 - 0.06; u += 0.105) {
          if ((u - wu0) % 0.6 < 0.06) continue;
          const col = r() < 0.7 ? "#1d2b1f" : r() < 0.5 ? "#4a1418" : "#2a2016";
          const p = P(w, u, 0, vb - 0.2);
          const g = new THREE.CylinderGeometry(0.038, 0.038, 0.3, 10).rotateX(Math.PI / 2).applyMatrix4(at(p.x, yy, p.z, yawOf(w)));
          B.metal.add(g, col, { ray: false });
        }
      k.glass.push(wb(w, wu0, 0.07, vb - 0.44, wu1, 2.9, vb - 0.43, 20));
      wup(w, (wu0 + wu1) / 2, 1.5, vb - 1.0, 0.9, WARM, 3.5);
      // tầng trên: phòng ngủ 2 – phòng tắm chung + hành lang sát kính – phòng sinh hoạt – phòng ngủ 3
      wall(w, "u", -6.0, 1.21, D - 0.25, FL, CEIL, [[1.35, 2.2, 1.15]]);
      wall(w, "v", 2.45, -5.94, -2.46, FL, CEIL, [[-5.5, -4.7, 1.0]]);
      wall(w, "u", -2.4, 2.39, D - 0.25, FL, CEIL);
      wall(w, "u", 4.8, 1.21, D - 0.25, FL, CEIL, [[1.35, 2.2, -1.15]]);
      wall(w, "u", 12.54, 1.21, D - 0.25, FL, CEIL);
      // phòng tắm chung: bồn cầu, lavabo đơn, buồng tắm kính
      tiles(w, -5.94, -2.46, 2.51, D - 0.25, FL);
      cladBack(w, -5.94, -3.5, FL, 2.5);
      toilet(w, lm(-5.3, FL, D - 0.265, 0));
      vanity(w, lm(-4.2, FL, D - 0.265, 0), 1.0, 1);
      shower(w, -3.5, -2.46, 2.51, D - 0.25, FL, [["u", -3.5, 3.15, D - 0.25]]);
      // phòng ngủ 2
      bed(w, -9.1, FL, "#5d7184");
      curtain(w, -Z1 + 1.5, -Z1 + 2.8, FL, CEIL, 1.45);
      wplace(w, "modern_arm_chair_01", -Z1 + 0.8, FL, 2.0, Math.PI * 0.75);
      // phòng ngủ 3
      bed(w, 8.7, FL, "#8b8b5c");
      curtain(w, 5.4, 6.6, FL, CEIL, 1.45);
      wplace(w, "mid_century_lounge_chair", 11.6, FL, 2.0, -Math.PI * 0.8);
      floorLamp(w, 12.05, FL, 1.55);
    }


    /* ---- thêm nội thất cho đỡ trống: bếp, đàn piano, bàn bi-a, bồn tắm, bàn làm việc, tủ thấp, đồ trang trí ---- */
    /** tranh trừu tượng treo tường sau: khung đen mảnh, nền màu có vân */
    const artW = (w: Wing, u: number, yc: number, ww: number, hh: number, col: string) => {
      const vb = w.D - 0.25;
      B.plain.add(wb(w, u - ww / 2 - 0.03, yc - hh / 2 - 0.03, vb - 0.03, u + ww / 2 + 0.03, yc + hh / 2 + 0.03, vb), "#111", { ray: false });
      B.plain.add(wb(w, u - ww / 2, yc - hh / 2, vb - 0.035, u + ww / 2, yc + hh / 2, vb - 0.03), col, { ray: false, tint: (q, c) => c.multiplyScalar(0.5 + 0.95 * fbm(q.x * 2.2 + q.z * 2.2, q.y * 2.2)) });
      wup(w, u, yc + hh / 2 + 0.25, vb - 0.5, 0.45, WARM, 2.0, V(0, -1, 0.15), 0.3);
    };
    /** tủ thấp gỗ (mẫu thật) sát tường sau, bình gốm + tượng trên mặt tủ, tranh phía trên */
    const sideboard = (w: Wing, u: number, y: number, art: string | null, s = 0.9) => {
      const vb = w.D - 0.25;
      const sz = wplace(w, "modern_wooden_cabinet", u, y, vb - 0.27 * s, 0, s);
      const top = y + (sz ? sz.y : 0.6);
      const half = (sz ? sz.x : 2.2) / 2;
      wplace(w, "ceramic_vase_01", u - half + 0.3, top, vb - 0.25, 0);
      wplace(w, "ceramic_vase_03", u - half + 0.55, top, vb - 0.2, 0.4);
      wplace(w, "marble_bust_01", u + half - 0.35, top, vb - 0.25, -0.3, 0.75);
      if (art) artW(w, u, y + 1.75, Math.min(1.6, half * 1.4), 1.0, art);
    };
    const laptop = laptopAt;
    /** bàn làm việc sát tường sau: bàn gỗ, đèn bàn tay gập, laptop, ghế */
    const desk = (w: Wing, u: number, y: number) => {
      const vb = w.D - 0.25, v = vb - 0.4;
      const sz = wplace(w, "small_wooden_table_01", u, y, v, 0, 1.4);
      const top = y + (sz ? sz.y : 0.74);
      wplace(w, "desk_lamp_arm_01", u + 0.48, top, v - 0.05, Math.PI + 0.5, 0.85);
      laptop(wm(w, u - 0.1, top, v + 0.02, 0));
      wplace(w, "ceramic_vase_03", u - 0.5, top, v - 0.1, 0, 0.7);
      wplace(w, "modern_arm_chair_01", u, y, v - 0.85, Math.PI, 0.92);
    };
    /** đàn piano cánh đen bóng: thân cong, nắp mở chống, bàn phím trắng đen, giá nhạc */
    const piano = (w: Wing, u: number, y: number, v: number, a: number) => {
      const M = wm(w, u, y, v, a);
      const sh = new THREE.Shape();
      sh.moveTo(-0.75, 0.95);
      sh.lineTo(0.75, 0.95);
      sh.lineTo(0.75, 0.3);
      sh.bezierCurveTo(0.75, -0.2, 0.2, -0.1, 0.15, -0.55);
      sh.bezierCurveTo(0.1, -0.95, -0.3, -0.98, -0.75, -0.95);
      sh.lineTo(-0.75, 0.95);
      const body = new THREE.ExtrudeGeometry(sh, { depth: 0.3, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 24 });
      body.rotateX(Math.PI / 2).translate(0, 1.0, 0);
      B.gloss.add(body.applyMatrix4(M), "#0a0a0b", { ray: false });
      // nắp đàn mở nghiêng, bản lề dọc cạnh thẳng
      const lid = new THREE.ExtrudeGeometry(sh, { depth: 0.02, bevelEnabled: false, curveSegments: 24 });
      lid.rotateX(Math.PI / 2).translate(0.75, 0, 0).rotateZ(0.55).translate(-0.75, 1.03, 0);
      B.gloss.add(lid.applyMatrix4(M), "#0a0a0b", { ray: false });
      B.metal.add(new THREE.CylinderGeometry(0.008, 0.008, 0.82, 6).rotateZ(-0.62).translate(0.32, 1.33, 0.1).applyMatrix4(M), "#c9a96a");
      for (const [lx, lz] of [[-0.62, 0.8], [0.62, 0.8], [-0.5, -0.8]]) B.gloss.add(new THREE.CylinderGeometry(0.05, 0.04, 0.66, 10).translate(lx, 0.37, lz).applyMatrix4(M), "#0a0a0b", { ray: false });
      B.gloss.add(rbox(1.5, 0.08, 0.3, 0.01).translate(0, 0.74, 1.08).applyMatrix4(M), "#0a0a0b", { ray: false });
      B.plain.add(box(-0.66, 0.78, 0.98, 0.66, 0.8, 1.2, 1).applyMatrix4(M), "#f4f1ea", { ray: false });
      const kw = 1.32 / 36;
      for (let i = 0; i < 35; i++) {
        B.dark.add(box(-0.66 + (i + 1) * kw - 0.0015, 0.8, 1.0, -0.66 + (i + 1) * kw + 0.0015, 0.8008, 1.2, 1).applyMatrix4(M), "#7a7670", { ray: false });
        if ([0, 1, 3, 4, 5].includes(i % 7)) B.gloss.add(box(-0.66 + (i + 1) * kw - 0.011, 0.8, 0.99, -0.66 + (i + 1) * kw + 0.011, 0.822, 1.13, 1).applyMatrix4(M), "#0b0b0c", { ray: false });
      }
      B.gloss.add(box(-0.4, 0.0, -0.01, 0.4, 0.26, 0.01, 1).applyMatrix4(new THREE.Matrix4().makeRotationX(-0.25)).applyMatrix4(new THREE.Matrix4().makeTranslation(0, 1.0, 0.9)).applyMatrix4(M), "#0a0a0b", { ray: false });
      // ghế đàn
      B.gloss.add(rbox(0.75, 0.06, 0.36, 0.02).translate(0, 0.5, 1.75).applyMatrix4(M), "#0a0a0b", { ray: false });
      B.fabric.add(rbox(0.72, 0.05, 0.33, 0.02).translate(0, 0.55, 1.75).applyMatrix4(M), "#1c1b1a", { ray: false, dirK: 0.3 });
      for (const lx of [-0.32, 0.32]) for (const lz of [1.62, 1.88]) B.gloss.add(box(lx - 0.02, 0.0, lz - 0.02, lx + 0.02, 0.47, lz + 0.02, 1).applyMatrix4(M), "#0a0a0b", { ray: false });
      const p = P(w, u, 0, v);
      solid(p.x - 0.7, y, p.z - 0.7, p.x + 0.7, y + 1.0, p.z + 0.7);
    };
    /** bàn bi-a: khung gỗ sẫm, nỉ xanh, băng, lỗ, bi và cơ */
    const poolTable = (w: Wing, u: number, y: number, v: number) => {
      const M = wm(w, u, y, v, 0), L = 2.54, Wd = 1.42;
      B.teakDark.add(worldUV(rbox(L + 0.24, 0.2, Wd + 0.24, 0.03).translate(0, 0.7, 0).applyMatrix4(M)), "#3d2a1d", { vary: 0.03 });
      B.fabric.add(worldUV(box(-L / 2, 0.8, -Wd / 2, L / 2, 0.805, Wd / 2, 1).applyMatrix4(M)), "#1d6b45", { ray: false, dirK: 0.3 });
      for (const sz of [-1, 1]) {
        B.fabric.add(worldUV(box(-L / 2, 0.8, sz * Wd / 2 - (sz > 0 ? 0.05 : 0), L / 2, 0.84, sz * Wd / 2 + (sz < 0 ? 0.05 : 0), 1).applyMatrix4(M)), "#185d3c", { ray: false });
        B.teakDark.add(worldUV(box(-L / 2 - 0.12, 0.8, sz * (Wd / 2 + 0.06) - 0.06, L / 2 + 0.12, 0.86, sz * (Wd / 2 + 0.06) + 0.06, 1).applyMatrix4(M)), "#4a3222", { ray: false });
      }
      for (const sx of [-1, 1]) {
        B.fabric.add(worldUV(box(sx * L / 2 - (sx > 0 ? 0.05 : 0), 0.8, -Wd / 2, sx * L / 2 + (sx < 0 ? 0.05 : 0), 0.84, Wd / 2, 1).applyMatrix4(M)), "#185d3c", { ray: false });
        B.teakDark.add(worldUV(box(sx * (L / 2 + 0.06) - 0.06, 0.8, -Wd / 2 - 0.12, sx * (L / 2 + 0.06) + 0.06, 0.86, Wd / 2 + 0.12, 1).applyMatrix4(M)), "#4a3222", { ray: false });
      }
      for (const lx of [-1.05, 0, 1.05]) for (const lz of [-0.55, 0.55]) if (lx !== 0) B.teakDark.add(rbox(0.16, 0.6, 0.16, 0.02).translate(lx, 0.3, lz).applyMatrix4(M), "#3d2a1d");
      for (const lx of [-L / 2, 0, L / 2]) for (const lz of [-Wd / 2, Wd / 2]) B.dark.add(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 14).translate(lx, 0.81, lz).applyMatrix4(M), "#080808", { ray: false });
      const balls = ["#f2efe6", "#e8c22c", "#2a48a8", "#c4302a", "#5a2a8a", "#e07020", "#1f7a3a", "#7a1f1f", "#111111", "#e8c22c", "#2a48a8", "#c4302a"];
      balls.forEach((c, i) => {
        const bx = i === 0 ? -0.75 : 0.45 + Math.floor((i - 1) / 3) * 0.05 + ((i - 1) % 3) * 0.0, bz = i === 0 ? 0.1 : ((i - 1) % 3 - 1) * 0.06 + Math.floor((i - 1) / 3) * 0.03 - 0.05;
        B.gloss.add(new THREE.SphereGeometry(0.028, 12, 8).translate(bx + (i > 0 ? Math.floor((i - 1) / 3) * 0.05 : 0), 0.833, bz).applyMatrix4(M), c, { ray: false });
      });
      B.teakDark.add(new THREE.CylinderGeometry(0.006, 0.014, 1.45, 8).rotateZ(Math.PI / 2).rotateY(0.15).translate(-0.1, 0.83, -0.35).applyMatrix4(M), "#c9a476", { ray: false });
    };
    /** bồn tắm đứng trắng bóng đầy nước, vòi sàn, ghế đẩu khăn tắm */
    const bathtub = (w: Wing, u: number, y: number, v: number, a = 0) => {
      const M = wm(w, u, y, v, a);
      B.gloss.add(rbox(1.7, 0.56, 0.8, 0.22, 4).translate(0, 0.28, 0).applyMatrix4(M), "#f3f1ec", { ray: false });
      B.gloss.add(box(-0.7, 0.562, -0.28, 0.7, 0.566, 0.28, 1).applyMatrix4(M), "#a9c6cf", { ray: false });
      B.metal.add(new THREE.CylinderGeometry(0.016, 0.016, 1.0, 10).translate(0.98, 0.5, 0).applyMatrix4(M), "#d2d2d4");
      B.metal.add(new THREE.CylinderGeometry(0.014, 0.014, 0.22, 10).rotateZ(Math.PI / 2).translate(0.88, 0.98, 0).applyMatrix4(M), "#d2d2d4");
      B.teak.add(worldUV(rbox(0.36, 0.42, 0.36, 0.03).translate(-1.15, 0.21, 0.1).applyMatrix4(M)), "#c09a76", { ray: false });
      B.fabric.add(worldUV(rbox(0.3, 0.12, 0.28, 0.04).translate(-1.15, 0.48, 0.1).applyMatrix4(M)), "#ece6da", { ray: false, dirK: 0.3 });
      if (!a) rugW(w, u - 0.9, v - 0.75, u + 0.9, v - 0.45, y);
    };
    /** bếp: tủ dưới + mặt đá dọc tường sau, tủ trên có đèn hắt, tủ lạnh âm tủ, đảo bếp + 3 ghế quầy + đèn thả */
    const kitchen = (w: Wing, ua: number, ub: number) => {
      const vb = w.D - 0.25, cab = "#2b2825", stone = "#e4dfd6";
      B.plain.add(wb(w, ua, 0.07, vb - 0.62, ub, 0.9, vb, 1), cab, { vary: 0.02 });
      for (let u = ua + 0.6; u < ub; u += 0.6) B.dark.add(wb(w, u - 0.004, 0.1, vb - 0.63, u + 0.004, 0.88, vb - 0.62, 1), "#0e0d0c", { ray: false });
      B.limestone.add(worldUV(wb(w, ua - 0.02, 0.9, vb - 0.65, ub + 0.02, 0.94, vb, 1)), stone, { ray: false });
      B.limestone.add(worldUV(wb(w, ua, 0.94, vb - 0.02, ub, 1.55, vb, 1)), "#d8d2c7", { ray: false });
      B.plain.add(wb(w, ua, 1.55, vb - 0.36, ub, 2.4, vb, 1), cab, { vary: 0.02, ray: false });
      glow(wb(w, ua + 0.05, 1.535, vb - 0.34, ub - 0.05, 1.55, vb - 0.3, 1), [3.2, 2.4, 1.5]);
      wup(w, (ua + ub) / 2, 1.45, vb - 0.25, 0.8, WARM, 2.6, V(0, -1, 0.2), 0.1);
      B.plain.add(wb(w, ub, 0.07, vb - 0.66, ub + 0.92, 2.4, vb, 1), "#24211e", { vary: 0.02 });
      B.metal.add(wb(w, ub + 0.84, 0.95, vb - 0.69, ub + 0.86, 1.75, vb - 0.66, 1), "#bcbcbc");
      B.gloss.add(wb(w, ua + 0.6, 0.941, vb - 0.55, ua + 1.3, 0.947, vb - 0.1, 1), "#0d0d0e", { ray: false });
      B.metal.add(wb(w, ub - 1.3, 0.941, vb - 0.5, ub - 0.7, 0.946, vb - 0.15, 1), "#9a9a9c");
      { const p = P(w, ub - 1.0, 0, vb - 0.08); B.metal.add(new THREE.CylinderGeometry(0.012, 0.012, 0.32, 8).translate(p.x, 1.1, p.z), "#c8c8ca"); }
      const iu = (ua + ub) / 2 + 0.4, iv = vb - 2.3;
      B.plain.add(wb(w, iu - 1.3, 0.07, iv - 0.45, iu + 1.3, 0.9, iv + 0.45, 1), cab, { vary: 0.02 });
      B.limestone.add(worldUV(wb(w, iu - 1.38, 0.9, iv - 0.52, iu + 1.38, 0.95, iv + 0.52, 1)), stone, { ray: false });
      ws(w, iu - 1.3, 0.07, iv - 0.45, iu + 1.3, 0.9, iv + 0.45);
      for (const su of [-0.85, 0, 0.85]) {
        wplace(w, "bar_chair_round_01", iu + su, 0.07, iv - 0.85, Math.PI);
        const p = P(w, iu + su, 0, iv);
        pendant(p.x, H0 - 0.09, p.z);
      }
      wplace(w, "ceramic_vase_02", iu + 0.6, 0.95, iv + 0.15, 0);
      wplace(w, "potted_plant_04", iu - 0.7, 0.95, iv + 0.05, 0, 1.4);
    };
    /** bệ đá + tượng bán thân, đèn rọi từ trần */
    const bust = (w: Wing, u: number, y: number, v: number) => {
      const p = P(w, u, 0, v);
      B.limestone.add(worldUV(box(p.x - 0.2, y, p.z - 0.2, p.x + 0.2, y + 1.05, p.z + 0.2, 1)), "#e4dfd6", { vary: 0.02 });
      wplace(w, "marble_bust_01", u, y + 1.05, v, 0.3, 1.0);
      up(p.x, y + 2.5, p.z, 0.6, WARM, 2.0, V(0, -1, 0), 0.25);
    };

    {
      // dãy sau – tầng trệt: bếp ở góc trong, tủ thấp + tranh sau bàn ăn, đàn piano, tượng cạnh kính
      const w = W1, D = w.D;
      kitchen(w, XL - 7.7, XL - 4.7);
      sideboard(w, XL - 1.2, 0.07, "#3f5d7a");
      piano(w, -1.4, 0.07, 3.3, 0.55);
      bust(w, XL + 4.6, 0.07, 1.0);
      bust(w, X - 6.2, 0.07, 1.0);
      wplace(w, "potted_plant_01", -3.3, 0.07, D - 0.7, 2.0, 1.05);
      // dãy sau – tầng trên: bàn bi-a ở góc, góc làm việc, bồn tắm cạnh kính, tủ đồ phòng ngủ
      poolTable(w, XL - 5.5, FL, D / 2 + 0.4);
      for (const su of [-0.8, 0.8]) { const p = P(w, XL - 5.5 + su, 0, D / 2 + 0.4); pendant(p.x, CEIL, p.z); }
      artW(w, XL - 5.5, FL + 1.6, 1.8, 1.0, "#8a4a35");
      // góc nghỉ cạnh bàn bi-a: hai ghế lounge + bàn nhỏ + đèn sàn, tủ trưng bày
      wplace(w, "mid_century_lounge_chair", XL - 7.2, FL, 1.9, Math.PI * 0.15);
      wplace(w, "mid_century_lounge_chair", XL - 5.6, FL, 1.8, -Math.PI * 0.12);
      wplace(w, "side_table_01", XL - 6.4, FL, 1.7, 0, 0.85);
      floorLamp(w, XL - 7.8, FL, 2.8);
      wplace(w, "potted_plant_01", XL - 7.6, FL, D - 0.7, 1.1);
      bathtub(w, 2.95, FL, 5.85, Math.PI / 2); // bồn tắm trong phòng tắm master
      /* ---- phòng máy tính / phòng làm việc (tầng trên dãy sau, u -14.4..-8.4) ---- */
      {
        const vb = D - 0.25;
        // vách sơn sang phòng bi-a (cửa gỗ), vách kính khung đen sang phòng sinh hoạt (cửa kính)
        wall(w, "u", -14.4, 1.21, vb, FL, CEIL, [[2.0, 2.9, 1.15]]);
        {
          const c = -8.4, a0 = 1.21, a1 = vb, y0 = FL, y1 = CEIL, d0 = 4.6, d1 = 5.5, ang = -1.2;
          const bx = (s0: number, e0: number, ya: number, yb: number, t = 0.025) => wb(w, c - t, ya, s0, c + t, yb, e0, 1);
          const gl = (s0: number, e0: number, ya: number, yb: number) => k.glass.push(wb(w, c - 0.005, ya, s0, c + 0.005, yb, e0, 20));
          B.plain.add(bx(a0, a1, y0, y0 + 0.04), FRAME, { ray: false });
          B.plain.add(bx(a0, a1, y1 - 0.04, y1), FRAME, { ray: false });
          const run = (s0: number, e0: number) => {
            const n = Math.max(1, Math.round((e0 - s0) / 1.0));
            for (let i = 0; i <= n; i++) { const m = s0 + ((e0 - s0) * i) / n; B.plain.add(bx(m - 0.02, m + 0.02, y0, y1), FRAME, { ray: false }); }
            gl(s0, e0, y0 + 0.04, y1 - 0.04);
          };
          run(a0, d0);
          run(d1, a1);
          B.plain.add(bx(d0, d1, y0 + DOOR_H, y0 + DOOR_H + 0.04), FRAME, { ray: false });
          gl(d0, d1, y0 + DOOR_H + 0.04, y1 - 0.04);
          // cánh cửa kính khung đen, tay nắm thanh dài hai mặt
          const wd = d1 - d0 - 0.06, H = DOOR_H - 0.03;
          const hinge = new THREE.Matrix4().makeRotationY(Math.PI / 2 + ang).setPosition(c, y0 + 0.01, -(d0 + 0.03));
          const L = (g: THREE.BufferGeometry) => toW(w, g.applyMatrix4(hinge));
          for (const [x0, y0b, x1, y1b] of [[0, 0, 0.04, H], [wd - 0.04, 0, wd, H], [0, 0, wd, 0.07], [0, H - 0.04, wd, H]])
            B.plain.add(L(box(x0, y0b, -0.02, x1, y1b, 0.02, 1)), FRAME, { ray: false });
          k.glass.push(L(box(0.04, 0.07, -0.004, wd - 0.04, H - 0.04, 0.004, 20)));
          for (const sz of [-1, 1]) {
            B.metal.add(L(new THREE.CylinderGeometry(0.012, 0.012, 0.8, 10).translate(wd - 0.12, 1.1, sz * 0.06)), "#1e1e20");
            for (const hy of [0.8, 1.4]) B.metal.add(L(new THREE.CylinderGeometry(0.008, 0.008, 0.04, 8).rotateX(Math.PI / 2).translate(wd - 0.12, hy, sz * 0.04)), "#1e1e20");
          }
        }
        // vách ốp nan gỗ tiêu âm sau bàn, kệ sách hai bên
        const OU = -11.4;
        B.fabric.add(worldUV(wb(w, OU - 1.6, FL, vb - 0.022, OU + 1.6, CEIL, vb - 0.016, 1)), "#2a2725", { ray: false, dirK: 0.2 });
        for (let u = OU - 1.6; u < OU + 1.59; u += 0.065) B.teakDark.add(worldUV(wb(w, u + 0.012, FL, vb - 0.048, u + 0.052, CEIL, vb - 0.022, 1)), "#c39672", { ray: false, vary: 0.04 });
        glow(wb(w, OU - 1.6, CEIL - 0.03, vb - 0.06, OU + 1.6, CEIL - 0.02, vb - 0.04, 1), [2.0, 1.55, 1.0]);
        wup(w, OU, CEIL - 0.3, vb - 0.35, 0.6, WARM, 3, V(0, -1, 0.1), 0.1);
        shelf(w, -14.25, -13.1, FL, 6);
        shelf(w, -9.7, -8.55, FL, 6);
        // bàn làm việc: mặt gỗ óc chó dày, chân thép đen dạng khung
        const DM = lm(OU, FL, vb, 0);
        const Q = (g: THREE.BufferGeometry) => toW(w, g.applyMatrix4(DM));
        B.teakDark.add(worldUV(Q(box(-1.25, 0.72, 0.05, 1.25, 0.76, 0.85, 1))), "#a87b55", { ray: false });
        for (const x of [-1.15, 1.15]) {
          for (const z of [0.12, 0.78]) B.plain.add(Q(box(x - 0.02, 0.02, z - 0.02, x + 0.02, 0.72, z + 0.02, 1)), FRAME, { ray: false });
          B.plain.add(Q(box(x - 0.02, 0, 0.1, x + 0.02, 0.03, 0.8, 1)), FRAME, { ray: false });
          B.plain.add(Q(box(x - 0.02, 0.69, 0.1, x + 0.02, 0.72, 0.8, 1)), FRAME, { ray: false });
        }
        B.plain.add(Q(box(-1.0, 0.56, 0.08, 1.0, 0.6, 0.3, 1)), "#1c1c1e", { ray: false });
        ws(w, OU - 1.25, FL + 0.72, vb - 0.85, OU + 1.25, FL + 0.76, vb - 0.05);
        // thảm bàn, bàn phím cơ, chuột, cốc cà phê, sổ tay
        B.fabric.add(worldUV(Q(box(-0.55, 0.76, 0.42, 0.55, 0.763, 0.82, 1))), "#262628", { ray: false, dirK: 0.2 });
        B.plain.add(Q(rbox(0.44, 0.022, 0.15, 0.006).translate(0, 0.774, 0.62)), "#1d1d1f", { ray: false });
        for (let rr = 0; rr < 5; rr++)
          for (let cc = 0; cc < 15; cc++) {
            const x = -0.2 + cc * 0.0285, z = 0.565 + rr * 0.0262;
            B.plain.add(Q(box(x - 0.0118, 0.785, z - 0.0112, x + 0.0118, 0.792, z + 0.0112, 1)), rr === 4 && cc > 4 && cc < 10 ? "#45464a" : "#2e2f33", { ray: false });
          }
        B.plain.add(Q(rbox(0.064, 0.036, 0.11, 0.028, 3).translate(0.37, 0.781, 0.63)), "#1d1d1f", { ray: false });
        B.gloss.add(Q(new THREE.CylinderGeometry(0.04, 0.037, 0.095, 20).translate(-0.62, 0.8075, 0.68)), "#f3f1ec", { ray: false });
        B.dark.add(Q(new THREE.CylinderGeometry(0.035, 0.035, 0.002, 20).translate(-0.62, 0.845, 0.68)), "#2a170d", { ray: false });
        B.gloss.add(Q(new THREE.TorusGeometry(0.025, 0.006, 6, 14, Math.PI).rotateZ(-Math.PI / 2).translate(-0.665, 0.81, 0.68)), "#f3f1ec", { ray: false });
        B.plain.add(Q(box(-0.08, 0, -0.105, 0.08, 0.014, 0.105, 1).rotateY(0.25).translate(0.68, 0.76, 0.66)), "#2f3f55", { ray: false });
        B.metal.add(Q(new THREE.CylinderGeometry(0.004, 0.004, 0.14, 8).rotateZ(Math.PI / 2).rotateY(0.6).translate(0.7, 0.778, 0.64)), "#b89a5c");
        // loa gỗ hai bên, giá treo tai nghe
        for (const sx of [-1, 1]) {
          const x = sx * 1.02;
          B.teakDark.add(worldUV(Q(rbox(0.13, 0.22, 0.16, 0.01).translate(x, 0.87, 0.32).rotateY(0))), "#6f4e36", { ray: false });
          B.plain.add(Q(new THREE.CylinderGeometry(0.045, 0.045, 0.004, 20).rotateX(Math.PI / 2).translate(x, 0.84, 0.402)), "#1a1a1b", { ray: false });
          B.plain.add(Q(new THREE.CylinderGeometry(0.018, 0.018, 0.004, 14).rotateX(Math.PI / 2).translate(x, 0.935, 0.402)), "#1a1a1b", { ray: false });
        }
        B.metal.add(Q(new THREE.CylinderGeometry(0.06, 0.06, 0.012, 18).translate(0.98, 0.766, 0.66)), "#2a2a2c");
        B.metal.add(Q(new THREE.CylinderGeometry(0.008, 0.008, 0.28, 8).translate(0.98, 0.9, 0.66)), "#2a2a2c");
        B.plain.add(Q(new THREE.TorusGeometry(0.085, 0.013, 8, 24, Math.PI).rotateY(Math.PI / 2).translate(0.98, 1.0, 0.66)), "#1d1d1f", { ray: false });
        for (const sz of [-1, 1]) B.plain.add(Q(new THREE.CylinderGeometry(0.045, 0.045, 0.035, 18).rotateX(Math.PI / 2).translate(0.98, 0.93, 0.66 + sz * 0.085)), "#1d1d1f", { ray: false });
        // ba màn hình: giữa siêu rộng, hai bên nghiêng vào, nội dung màn hình sáng thật
        const C = (a: number, b: number, c: number): [number, number, number] => [a, b, c];
        type Rect = [number, number, number, number, [number, number, number]];
        const codeUI = (): Rect[] => {
          const o: Rect[] = [[0.5, 0.5, 1, 1, C(0.045, 0.05, 0.068)], [0.08, 0.5, 0.16, 1, C(0.07, 0.075, 0.095)], [0.5, 0.975, 1, 0.05, C(0.09, 0.096, 0.125)]];
          for (let i = 0; i < 15; i++) { const ww = 0.05 + r() * 0.07; o.push([0.025 + ww / 2 + (i % 4 ? 0.015 : 0), 0.9 - i * 0.052, ww, 0.018, C(0.36, 0.38, 0.44)]); }
          const tok = [C(0.45, 0.65, 0.95), C(0.78, 0.55, 0.88), C(0.55, 0.8, 0.5), C(0.92, 0.72, 0.45), C(0.55, 0.56, 0.62), C(0.85, 0.85, 0.82)];
          let ind = 0;
          for (let row = 0; row < 22; row++) {
            const y = 0.91 - row * 0.04;
            o.push([0.185, y, 0.012, 0.016, C(0.24, 0.26, 0.31)]);
            if (r() < 0.12) continue;
            ind = Math.max(0, Math.min(4, ind + (r() < 0.3 ? 1 : r() < 0.3 ? -1 : 0)));
            let x = 0.21 + ind * 0.03;
            const nt = 1 + Math.floor(r() * 5);
            for (let t = 0; t < nt && x < 0.95; t++) { const tw = 0.025 + r() * 0.09; o.push([x + tw / 2, y, tw, 0.016, tok[Math.floor(r() * tok.length)]]); x += tw + 0.012; }
          }
          return o;
        };
        const dashUI = (): Rect[] => {
          const o: Rect[] = [[0.5, 0.5, 1, 1, C(0.1, 0.11, 0.14)]];
          for (let i = 0; i < 3; i++) {
            o.push([0.18 + i * 0.32, 0.86, 0.29, 0.18, C(0.16, 0.17, 0.21)]);
            o.push([0.1 + i * 0.32, 0.89, 0.1, 0.03, C(0.5, 0.52, 0.58)]);
            o.push([0.12 + i * 0.32, 0.82, 0.14, 0.06, i === 1 ? C(0.4, 0.85, 0.6) : C(0.9, 0.92, 0.95)]);
          }
          o.push([0.5, 0.45, 0.94, 0.5, C(0.15, 0.16, 0.2)]);
          for (let i = 0; i < 18; i++) { const h = 0.08 + r() * 0.36; o.push([0.08 + i * 0.047, 0.22 + h / 2, 0.028, h, i % 5 === 4 ? C(0.95, 0.55, 0.35) : C(0.35, 0.6, 0.95)]); }
          for (let i = 0; i < 3; i++) o.push([0.5, 0.11 - i * 0.04 + 0.02, 0.92, 0.022, C(0.2, 0.21, 0.25)]);
          return o;
        };
        const editUI = (): Rect[] => {
          const o: Rect[] = [[0.5, 0.5, 1, 1, C(0.08, 0.08, 0.09)]];
          const sky = [C(0.95, 0.62, 0.35), C(0.88, 0.5, 0.38), C(0.62, 0.45, 0.5), C(0.38, 0.42, 0.6), C(0.22, 0.3, 0.5)];
          sky.forEach((c, i) => o.push([0.44, 0.48 + i * 0.08, 0.82, 0.08, c]));
          o.push([0.44, 0.4, 0.82, 0.1, C(0.12, 0.13, 0.16)]);
          for (let i = 0; i < 9; i++) { const h = 0.04 + r() * 0.12; o.push([0.07 + i * 0.09, 0.45 + h / 2, 0.1, h, C(0.1, 0.11, 0.14)]); }
          o.push([0.93, 0.6, 0.12, 0.7, C(0.13, 0.13, 0.15)]);
          for (let i = 0; i < 8; i++) o.push([0.93, 0.9 - i * 0.07, 0.09, 0.02, C(0.4, 0.4, 0.44)]);
          o.push([0.5, 0.15, 1, 0.26, C(0.11, 0.11, 0.13)]);
          for (let tr = 0; tr < 3; tr++) { let x = 0.03; while (x < 0.95) { const cw = 0.06 + r() * 0.18; o.push([x + cw / 2, 0.24 - tr * 0.06, cw - 0.01, 0.045, [C(0.35, 0.55, 0.85), C(0.45, 0.75, 0.55), C(0.85, 0.55, 0.75)][tr]]); x += cw; } }
          o.push([0.38, 0.15, 0.004, 0.26, C(0.95, 0.3, 0.3)]);
          return o;
        };
        const monitor = (x: number, z: number, yaw: number, wd: number, ht: number, ui: Rect[], bar = false) => {
          const Mm = DM.clone().multiply(new THREE.Matrix4().makeRotationY(yaw).setPosition(x, 0.76, z));
          const R = (g: THREE.BufferGeometry) => toW(w, g.applyMatrix4(Mm));
          const cy = 0.2 + ht / 2;
          B.metal.add(R(box(-0.13, 0, -0.12, 0.13, 0.012, 0.08, 1)), "#2a2a2c");
          B.metal.add(R(box(-0.03, 0.012, -0.1, 0.03, cy + 0.05, -0.065, 1)), "#2a2a2c");
          B.plain.add(R(rbox(wd + 0.018, ht + 0.018, 0.03, 0.008).translate(0, cy, -0.035)), "#121214", { ray: false });
          ui.forEach(([nx, ny, nw, nh, col], i) => glow(R(new THREE.PlaneGeometry(nw * wd, nh * ht).translate((nx - 0.5) * wd, cy + (ny - 0.5) * ht, i ? -0.0185 : -0.0195)), col));
          if (bar) {
            B.metal.add(R(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 12).rotateZ(Math.PI / 2).translate(0, cy + ht / 2 + 0.035, -0.02)), "#1e1e20");
            glow(R(box(-0.24, cy + ht / 2 + 0.021, -0.012, 0.24, cy + ht / 2 + 0.024, 0.002, 1)), [3.0, 2.6, 2.1]);
          }
          const lp = new THREE.Vector3(0, cy, 0.4).applyMatrix4(Mm).applyMatrix4(w.M);
          up(lp.x, lp.y, lp.z, 0.3, new THREE.Color(0.55, 0.68, 1.0), 1.8);
        };
        monitor(0, 0.3, 0, 0.82, 0.35, codeUI(), true);
        monitor(-0.76, 0.36, 0.42, 0.6, 0.34, dashUI());
        monitor(0.76, 0.36, -0.42, 0.6, 0.34, editUI());
        // thùng máy tính kính cường lực, quạt LED, card đồ hoạ, RAM sáng
        {
          const T0 = DM.clone().multiply(new THREE.Matrix4().makeTranslation(1.42, 0, 0.42));
          const R = (g: THREE.BufferGeometry) => toW(w, g.applyMatrix4(T0));
          B.gloss.add(R(box(0.0, 0, -0.23, 0.22, 0.5, 0.23, 1)), "#101012", { ray: false });
          B.dark.add(R(box(0.01, 0.03, 0.23, 0.21, 0.47, 0.235, 1)), "#1a1a1c", { ray: false });
          B.plain.add(R(box(-0.003, 0.03, -0.2, 0.004, 0.47, 0.2, 1)), "#06060a", { ray: false });
          const fan = [C(0.25, 0.7, 1.4), C(0.9, 0.3, 1.3), C(0.25, 0.7, 1.4)];
          for (let i = 0; i < 3; i++) glow(R(new THREE.TorusGeometry(0.06, 0.006, 6, 28).translate(0.11, 0.1 + i * 0.14, 0.237)), fan[i]);
          for (let i = 0; i < 3; i++) glow(R(new THREE.TorusGeometry(0.06, 0.006, 6, 28).rotateY(Math.PI / 2).translate(0.03, 0.1 + i * 0.14, 0.16)), fan[i]);
          B.plain.add(R(box(0.02, 0.2, -0.18, 0.09, 0.24, 0.12, 1)), "#2a2b2f", { ray: false });
          glow(R(box(0.005, 0.235, -0.15, 0.007, 0.24, 0.1, 1)), [0.8, 0.4, 1.4]);
          for (let i = 0; i < 4; i++) glow(R(box(0.01, 0.34, -0.13 + i * 0.018, 0.012, 0.42, -0.122 + i * 0.018, 1)), [1.2, 0.5, 1.2]);
          glow(R(new THREE.TorusGeometry(0.04, 0.005, 6, 24).rotateY(Math.PI / 2).translate(0.03, 0.36, -0.02)), [0.3, 0.9, 1.4]);
          k.glass.push(R(box(-0.006, 0.01, -0.225, -0.002, 0.49, 0.225, 20)));
          const lp = new THREE.Vector3(-0.2, 0.3, 0).applyMatrix4(T0).applyMatrix4(w.M);
          up(lp.x, lp.y, lp.z, 0.25, new THREE.Color(0.6, 0.45, 1.0), 1.2);
        }
        // ghế công thái học: chân sao 5 cánh, bánh xe, piston, đệm ngồi, lưng lưới, tay vịn, gối đầu
        {
          const CM = DM.clone().multiply(new THREE.Matrix4().makeRotationY(Math.PI + 0.65).setPosition(-0.42, 0, 1.32));
          const R = (g: THREE.BufferGeometry) => toW(w, g.applyMatrix4(CM));
          for (let i = 0; i < 5; i++) {
            const a = (i / 5) * Math.PI * 2;
            B.plain.add(R(box(0, 0.06, -0.02, 0.32, 0.09, 0.02, 1).rotateY(a)), "#18181a", { ray: false });
            B.plain.add(R(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 12).rotateX(Math.PI / 2).translate(Math.cos(a) * 0.31, 0.03, -Math.sin(a) * 0.31)), "#222224", { ray: false });
          }
          B.metal.add(R(new THREE.CylinderGeometry(0.026, 0.03, 0.36, 12).translate(0, 0.27, 0)), "#9a9a9c");
          B.fabric.add(worldUV(R(rbox(0.52, 0.08, 0.5, 0.035, 3).translate(0, 0.49, 0.02))), "#2b2b2e", { ray: false, dirK: 0.3 });
          B.fabric.add(worldUV(R(rbox(0.46, 0.62, 0.04, 0.03, 3).rotateX(-0.12).translate(0, 0.9, -0.26))), "#38383c", { ray: false, dirK: 0.3 });
          B.plain.add(R(rbox(0.5, 0.66, 0.025, 0.03, 3).rotateX(-0.12).translate(0, 0.9, -0.285)), "#18181a", { ray: false });
          B.fabric.add(worldUV(R(rbox(0.3, 0.12, 0.05, 0.03, 3).rotateX(-0.2).translate(0, 1.32, -0.32))), "#2b2b2e", { ray: false, dirK: 0.3 });
          for (const sx of [-1, 1]) {
            B.plain.add(R(box(sx * 0.27 - 0.015, 0.5, -0.05, sx * 0.27 + 0.015, 0.68, -0.01, 1)), "#18181a", { ray: false });
            B.plain.add(R(rbox(0.07, 0.025, 0.24, 0.012).translate(sx * 0.27, 0.69, 0.02)), "#202022", { ray: false });
          }
        }
        // đèn thả thanh dài trên bàn
        {
          const R = (g: THREE.BufferGeometry) => Q(g);
          const top = CEIL - FL;
          B.plain.add(R(box(-0.8, 1.95, 0.5, 0.8, 1.99, 0.56, 1)), "#151517", { ray: false });
          glow(R(box(-0.78, 1.93, 0.508, 0.78, 1.942, 0.552, 1)), [3.2, 2.7, 2.1]);
          for (const sx of [-0.7, 0.7]) B.dark.add(R(new THREE.CylinderGeometry(0.0025, 0.0025, top - 1.99, 5).translate(sx, (top + 1.99) / 2, 0.53)), "#111", { ray: false });
          const lp = new THREE.Vector3(0, 1.8, 0.55).applyMatrix4(DM).applyMatrix4(w.M);
          up(lp.x, lp.y, lp.z, 0.9, WARM, 2.6, V(0, -1, 0), 0.1);
        }
        rugW(w, OU - 1.4, vb - 2.6, OU + 1.4, vb - 0.9, FL);
        // góc tiếp khách: sofa nhìn về bàn làm việc, bàn trà, thảm, đèn sàn, cây
        wplace(w, "sofa_02", OU, FL, 2.4, Math.PI);
        wplace(w, "modern_coffee_table_02", OU, FL, 3.55, 0, 0.7);
        rugW(w, OU - 1.7, 1.7, OU + 1.7, 4.3, FL);
        floorLamp(w, OU - 1.75, FL, 2.0);
        wplace(w, "potted_plant_01", -8.95, FL, 1.7, 0.4);
      }
      wplace(w, "potted_plant_02", 1.6, FL, 1.6, 1.0);
    }
    {
      // dãy trái – tầng trệt: góc cờ vua, bàn làm việc + tranh, quầy bar trước tủ rượu, cây lớn
      const w = W2, D = w.D;
      const cu = -4.2;
      const t = wplace(w, "small_wooden_table_01", cu, 0.07, 2.5, 0, 1.0);
      wplace(w, "chess_set", cu, 0.07 + (t ? t.y : 0.53), 2.5, 0.2, 0.85);
      wplace(w, "dining_chair_02", cu - 0.75, 0.07, 2.5, -Math.PI / 2);
      wplace(w, "dining_chair_02", cu + 0.75, 0.07, 2.5, Math.PI / 2);
      floorLamp(w, cu - 1.3, 0.07, D - 0.6);
      desk(w, 2.6, 0.07);
      wplace(w, "fancy_picture_frame_01", 2.6, 1.55, D - 0.27, 0, 1.4);
      const wu0 = -(Z0 - CY) - 7.4, wu1 = wu0 + 4.8, bv = D - 1.45;
      B.teakDark.add(worldUV(wb(w, wu0 + 0.6, 0.07, bv - 0.2, wu1 - 0.6, 1.02, bv + 0.2, 1)), "#3b2a1e", { vary: 0.03 });
      B.limestone.add(worldUV(wb(w, wu0 + 0.55, 1.02, bv - 0.26, wu1 - 0.55, 1.07, bv + 0.26, 1)), "#e4dfd6", { ray: false });
      glow(wb(w, wu0 + 0.62, 0.1, bv - 0.205, wu1 - 0.62, 0.12, bv - 0.2, 1), [2.4, 1.7, 1.0]);
      ws(w, wu0 + 0.6, 0.07, bv - 0.2, wu1 - 0.6, 1.02, bv + 0.2);
      for (let i = 0; i < 3; i++) wplace(w, "bar_chair_round_01", wu0 + 1.4 + i * 1.0, 0.07, bv - 0.65, Math.PI, 1.12);
      wplace(w, "ceramic_vase_02", wu0 + 1.0, 1.07, bv, 0);
      wplace(w, "potted_plant_01", -Z1 + 0.7, 0.07, D - 0.7, 0.7, 1.0);
      wplace(w, "potted_plant_01", -(Z0 - CY) - 0.8, 0.07, 0.8, 2.6, 0.95);
      // dãy trái – tầng trên: phòng sinh hoạt nhỏ, bàn trang điểm phòng khách, góc làm việc
      sofa(k, wm(w, 0.8, FL, D - 0.85), 2.2, ["#b5764d", "#e0d8c8"]);
      wplace(w, "modern_coffee_table_02", 0.8, FL, D - 2.1, 0, 0.75);
      rugW(w, -1.2, D - 3.0, 2.8, D - 0.5, FL);
      artW(w, 0.8, FL + 1.75, 1.6, 0.9, "#c08a4a");
      floorLamp(w, -0.8, FL, D - 0.6);
      desk(w, 3.6, FL);
      wplace(w, "potted_plant_02", -1.9, FL, D - 0.6, 0.5);
    }

    /* ---- hai sân trong giữa gara kính và biệt thự ---- */
    pave(XL - CY, XL, Z0, Z1);
    pave(XL - CY, X, Z0 - CY, Z0);
    let si = 0;
    const court = (x: number, z: number) => {
      B.concrete.add(worldUV(rbox(1.1, 0.55, 1.1, 0.03).translate(x, 0.275, z)), "#cfc8bb", { vary: 0.02 });
      solid(x - 0.55, 0, z - 0.55, x + 0.55, 0.55, z + 0.55);
      B.pebbles.add(box(x - 0.5, 0.5, z - 0.5, x + 0.5, 0.56, z + 0.5, 1), "#ffffff", { ray: false });
      olive(k, x, 0.56, z, 0.62, 5200 + si++);
      up(x + 0.45, 0.62, z, 1.6, WARM, 5, V(-0.25, 1, 0), 0.5);
    };
    for (let z = Z0 + 2.5; z < Z1 - 1; z += 5.5) court(XL - CY / 2, z);
    for (let x = XL + 1.0; x < X - 1; x += 5.5) court(x, Z0 - CY / 2);
    // dải sỏi + cỏ bông sát chân kính biệt thự
    for (let z = Z0 - CY + 0.4; z < Z1 - 0.3; z += 0.9) if ((z - Z0 - 2.5 + 0.6) % 5.5 > 1.2) grassClump(k, XL - CY + 0.3, 0, z, 0.16, 0.6, 22);
    for (let x = XL - CY + 0.4; x < X - 0.3; x += 0.9) if ((x - XL - 1.0 + 0.6) % 5.5 > 1.2) grassClump(k, x, 0, Z0 - CY + 0.3, 0.16, 0.6, 22);

    // vùng có mái: trong nhà không mưa, ánh trời ban ngày yếu đi
    villaShelters.push([XL - 8.1, ZA - 0.1, X + 0.1, Z0 - CY + 0.05], [XL - 8.1, Z0 - CY - 0.1, XL - CY + 0.05, Z1 + 0.1]);
  }

  /* ================= cây trên đồi ================= */
  const onHill = (x: number, z: number) => x >= WX + 1 || z >= ZB + 1 || x <= XL - 9 || z <= ZA - 1;
  let n = 0, tries = 0;
  while (n < 460 && tries++ < 7000) {
    const x = WX - 40 + r() * 105, z = ZA - 30 + r() * (ZB - ZA + 75);
    if (!onHill(x, z)) continue;
    const d = Math.hypot(x - HOME.x, z - HOME.z);
    if (d > 85 || r() < d / 140) continue;
    shrub(k, x, Hh(x, z) - 0.15, z, 0.7 + r() * 1.3);
    n++;
  }
  for (let z = ZA; z < ZB; z += 1.4) shrub(k, WX + 1.2 + r() * 0.8, Hh(WX + 1.6, z) - 0.1, z + r(), 0.8 + r() * 0.6);
  for (let x = XL - 7; x < WX; x += 1.6) shrub(k, x + r(), Hh(x, ZB + 1.6) - 0.1, ZB + 1.3 + r() * 0.8, 0.8 + r() * 0.6);
  const trees: [number, number][] = [];
  tries = 0;
  while (trees.length < 26 && tries++ < 4000) {
    const x = WX - 30 + r() * 80, z = ZA - 20 + r() * (ZB - ZA + 50);
    if (!onHill(x, z) || (x < WX + 3 && z < ZB + 3) || trees.some(([a, b]) => Math.hypot(a - x, b - z) < 5.5)) continue;
    if (Math.hypot(x - HOME.x, z - HOME.z) > 70) continue;
    trees.push([x, z]);
    const lit = x < WX + 7 || z < ZB + 7;
    if (lit) up(x - 0.7, Hh(x, z) + 0.2, z - 0.5, 3.2, WARM, 14, V(0.25, 1, 0.15), 0.55);
    eucalyptus(k, x, Hh(x, z) - 0.2, z, 11 + r() * 8, 500 + trees.length);
    await yieldFn();
  }
  // đá tảng: từng cụm 1-4 tảng, tảng to nằm xa, tảng nhỏ lăn xuống chân; đá xám lẫn đá vôi vàng
  const rr = rng(4242);
  let rocks = 0;
  tries = 0;
  while (rocks < 150 && tries++ < 3000) {
    const x = WX - 30 + rr() * 85, z = ZA - 25 + rr() * (ZB - ZA + 60);
    if (!onHill(x, z) || (x < WX + 1.6 && z < ZB + 1.6 && x > XL - 9.6)) continue;
    const dd = Math.hypot(x - HOME.x, z - HOME.z);
    if (dd > 75) continue;
    const big = 0.45 + rr() * (dd > 30 ? 1.3 : 0.8);
    const lime = rr() < 0.35;
    const nIn = 1 + Math.floor(rr() * 4);
    for (let j = 0; j < nIn; j++) {
      const s = j ? big * (0.25 + rr() * 0.45) : big;
      const a = rr() * Math.PI * 2, rd = j ? big * (0.8 + rr() * 1.2) : 0;
      const bx = x + Math.cos(a) * rd, bz = z + Math.sin(a) * rd;
      boulder(k, bx, Hh(bx, bz) - s * 0.22, bz, s, 7000 + rocks * 7 + j, lime ? "limestone" : "granite", lime ? "#b5ab97" : "#958f82");
      rocks++;
    }
    if (rocks % 10 === 0) await yieldFn();
  }
  // cỏ khô và cỏ lau mọc thành đám trên sườn gần (xa thì khuất trong tối, không cần)
  tries = 0;
  for (let g = 0; g < 240 && tries++ < 4000; ) {
    const x = WX - 12 + rr() * 45, z = ZA - 12 + rr() * (ZB - ZA + 32);
    if (!onHill(x, z) || Math.hypot(x - HOME.x, z - HOME.z) > 42) continue;
    grassClump(k, x, Hh(x, z) - 0.03, z, 0.25 + rr() * 0.4, 0.35 + rr() * 0.45, 14 + Math.floor(rr() * 16), rr() < 0.5 ? "#a59b72" : "#8f9468");
    g++;
    if (g % 30 === 0) await yieldFn();
  }
  // bách tùng: một hàng thưa dọc mép tường chắn trên đồi và sau tường rào phía sau, vài cây lẻ trên sườn
  const cyp: [number, number, number][] = [];
  for (let z = ZA + 3; z < ZB - 2; z += 4.2 + rr() * 2.5) cyp.push([WX + 3.2 + rr() * 1.2, z, 8 + rr() * 4]);
  for (let x = XL - 4; x < WX - 2; x += 4.5 + rr() * 2.5) cyp.push([x, ZB + 3.4 + rr() * 1.2, 7.5 + rr() * 4]);
  for (let i = 0; i < 7; i++) cyp.push([WX + 12 + rr() * 25, ZA - 6 + rr() * (ZB - ZA + 20), 9 + rr() * 5]);
  for (const [i, [x, z, h]] of cyp.entries()) {
    if (trees.some(([a, b]) => Math.hypot(a - x, b - z) < 2.2)) continue;
    // hàng bách tùng gần tường chắn có đèn rọi gốc như cây bạch đàn
    if (x < WX + 6 || z < ZB + 6) up(x - 0.6, Hh(x, z) + 0.2, z, 2.4, WARM, 11, V(0.3, 1, 0), 0.6);
    cypress(k, x, Hh(x, z) - 0.1, z, h, 3100 + i);
    if (i % 4 === 3) await yieldFn();
  }

  up(WX + 2, Hh(WX + 2.5, Zm + 7) + 0.3, Zm + 7, 4.5, WARM, 15, V(-0.2, 1, 0), 0.5);
  eucalyptus(k, WX + 2.5, Hh(WX + 2.5, Zm + 7) - 0.2, Zm + 7, 14, 777, 9);
  for (let i = 0; i < 9; i++) {
    const x = WX + 34 + r() * 22, z = ZA + r() * (ZB - ZA + 30);
    fanPalm(k, x, Hh(x, z) - 0.2, z, 13 + r() * 7, 900 + i);
  }

  /* ================= nước ================= */
  const mainLines: [number, number, number, number][] = [[PX1 - 0.32, U.z0 + 0.1, U.z1 - 0.1, 1], [PX1 - 0.32, S.z0 + 0.1, S.z1 - 0.1, 1]];
  const water: PoolSpec[] = [
    { x0: PX0, x1: PX1, z0: Z0 - 8, z1: FZ0, y: WY, depth: 1.5, lamps: lampsR, open: [false, false, false, true], lines: mainLines, pts: jetPts.slice(0, 6) },
    { x0: FX0, x1: PX1, z0: FZ0, z1: FZ1, y: WY, depth: 1.5, lamps: lampsF },
    { ...U, depth: 0.6, lamps: [V(TX2, U.y - 0.35, U.z0 + 1.5), V(TX2, U.y - 0.35, U.z1 - 1.2)], flow: [-0.22, 0], spill: [0, PX1], lines: [[TX2 - 0.24, SS.z0 + 0.1, SS.z1 - 0.1, 0.8]], hole: [L.x0, L.z0, L.x1, L.z1], tile: ["#7fb6c2", "#3f7f95"] },
    { ...S, depth: 0.9, lamps: [V(S.x1, S.y - 0.45, (S.z0 + S.z1) / 2)], foam: 1, wave: 2.2, flow: [-0.15, 0], spill: [0, PX1], tile: ["#7fb6c2", "#3f7f95"] },
    { ...SS, depth: 0.22, lamps: [], flow: [-0.18, 0], spill: [0, TX2], wave: 0.7, tile: ["#b9dfe2", "#8fc5cf"] },
  ];
  const waterGeo = (s: PoolSpec) => {
    const sh = new THREE.Shape();
    sh.moveTo(s.x0, -s.z0);
    sh.lineTo(s.x1, -s.z0);
    sh.lineTo(s.x1, -s.z1);
    sh.lineTo(s.x0, -s.z1);
    sh.closePath();
    if (s.hole) {
      const h = new THREE.Path();
      h.moveTo(s.hole[0], -s.hole[1]);
      h.lineTo(s.hole[0], -s.hole[3]);
      h.lineTo(s.hole[2], -s.hole[3]);
      h.lineTo(s.hole[2], -s.hole[1]);
      h.closePath();
      sh.holes.push(h);
    }
    return new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2).translate(0, s.y, 0);
  };

  // màn nước tràn: hồ trên + bể sục xuống hồ chính, hồ cạn xuống hồ trên
  const sheets: THREE.BufferGeometry[] = [];
  const sheet = (xf: number, z0: number, z1: number, yTop: number, yBot: number) => {
    const w = z1 - z0, h = yTop - yBot, v0 = 0.5;
    const nx = Math.ceil(w * 3), ny = 16;
    const pos: number[] = [], uv: number[] = [], fall: number[] = [], idx: number[] = [];
    for (let j = 0; j <= ny; j++) {
      const t = j / ny;
      const yf = t * h;
      const tau = (Math.sqrt(v0 * v0 + 19.6 * yf) - v0) / 9.8;
      const dx = 0.02 + v0 * Math.sqrt((2 * yf) / 9.8) * 0.9 + tau * 0.05;
      // mép tràn: uốn cong từ mặt nước trên đỉnh tường xuống
      const lipX = j === 0 ? 0.03 : 0;
      for (let i = 0; i <= nx; i++) {
        const u = (i / nx) * w;
        pos.push(xf - dx + lipX, yTop - yf + (j === 0 ? 0.004 : 0), z0 + u);
        uv.push(u, t);
        fall.push(h);
      }
    }
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i, b = a + nx + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute("fall", new THREE.Float32BufferAttribute(fall, 1));
    g.setIndex(idx);
    g.computeVertexNormals();
    sheets.push(g);
    // giọt bắn + sương mù dọc chân màn nước
    const xl = xf - 0.02 - v0 * Math.sqrt((2 * h) / 9.8) * 0.9;
    for (let i = 0; i < Math.round(w * 55); i++) {
      const vy = 0.5 + r() * 1.3;
      parts.push({ o: V(xl - r() * 0.08, yBot + 0.01, z0 + r() * w), v: V(-0.2 - r() * 0.7, vy, (r() - 0.5) * 0.4), ph: r(), life: (2 * vy) / 9.8, kind: 0, size: 0.008 + r() * 0.012 });
    }
    for (let i = 0; i < Math.round(w * 9); i++)
      parts.push({ o: V(xl - 0.1 - r() * 0.3, yBot + 0.05 + r() * 0.1, z0 + r() * w), v: V(-0.12 - r() * 0.15, 0.1 + r() * 0.12, (r() - 0.5) * 0.1), ph: r(), life: 2 + r() * 1.5, kind: 1, size: 0.3 + r() * 0.3 });
  };
  sheet(PX1, U.z0 + 0.05, U.z1 - 0.05, U.y, WY);
  sheet(PX1, S.z0 + 0.05, S.z1 - 0.05, S.y, WY);
  sheet(TX2, SS.z0 + 0.05, SS.z1 - 0.05, SS.y, U.y);
  // bể sục: bong bóng vỡ trên mặt và hơi nóng bốc lên
  for (let i = 0; i < 260; i++) parts.push({ o: V(S.x0 + 0.2 + r() * (S.x1 - S.x0 - 0.4), S.y + 0.005, S.z0 + 0.2 + r() * (S.z1 - S.z0 - 0.4)), v: V((r() - 0.5) * 0.05, 0, (r() - 0.5) * 0.05), ph: r(), life: 0.6 + r() * 0.8, kind: 3, size: 0.012 + r() * 0.018 });
  for (let i = 0; i < 46; i++) parts.push({ o: V(S.x0 + 0.3 + r() * (S.x1 - S.x0 - 0.6), S.y + 0.05, S.z0 + 0.3 + r() * (S.z1 - S.z0 - 0.6)), v: V(-0.05 + (r() - 0.5) * 0.08, 0.18 + r() * 0.15, (r() - 0.5) * 0.08), ph: r(), life: 3.5 + r() * 2.5, kind: 2, size: 0.35 + r() * 0.3 });
  // tàn lửa bay lên từ bàn lửa
  for (let i = 0; i < 18; i++) parts.push({ o: V(LC.x - 0.2 + (r() - 0.5) * 0.8, 0.75, LC.z + (r() - 0.5) * 0.25), v: V((r() - 0.5) * 0.15, 0.5 + r() * 0.5, (r() - 0.5) * 0.15), ph: r(), life: 1 + r(), kind: 4, size: 0.012 });

  const particles = new THREE.BufferGeometry();
  particles.setAttribute("position", new THREE.Float32BufferAttribute(parts.flatMap((p) => [p.o.x, p.o.y, p.o.z]), 3));
  particles.setAttribute("aVel", new THREE.Float32BufferAttribute(parts.flatMap((p) => [p.v.x, p.v.y, p.v.z]), 3));
  particles.setAttribute("aInfo", new THREE.Float32BufferAttribute(parts.flatMap((p) => [p.ph, Math.max(0.12, p.life), p.kind, p.size]), 4));
  particles.boundingSphere = new THREE.Sphere(V(PX1, 1, Zm), 40);

  /* ================= nướng ánh sáng ================= */
  const baker = new Baker(ups, occ);
  const geos = {} as Record<BinName, THREE.BufferGeometry>;
  for (const name of BIN_NAMES) geos[name] = await baker.finish(B[name], yieldFn);
  const models: GardenData["models"] = [];
  for (const e of k.modelBins.values()) models.push({ geo: await baker.finish(e.bin, yieldFn), mat: e.mat });

  const probe = V(PX0 + 1.8, 1.1, Zm + 3);
  return {
    geos,
    glass: mergeGeometries(k.glass.map((g) => { g.deleteAttribute("color"); return g.index ? g.toNonIndexed() : g; })),
    water: water.map((spec) => ({ spec, geo: waterGeo(spec) })),
    sheets: mergeGeometries(sheets),
    jets: mergeGeometries(jets),
    flames: mergeGeometries(flames),
    particles,
    probe,
    bmin: V(XL - 9, -1.6, ZA - 1),
    bmax: V(WX + 1, 14, ZB + 1),
    center: HOME.clone(),
    // mái che: gara, cánh nhà (kể cả sàn tầng trên đua ra), mái hiên trước cửa trượt
    shelters: [[XL - 0.3, Z0 - 0.3, X + 0.3, Z1 + 0.3], [WX0 - 0.1, WZ0 - 1.85, WX1 + 0.1, WZ1 + 0.3], ...villaShelters],
    solids: Float32Array.from([...k.occ.boxes.flatMap((b) => carveBox(b, carve)), ...walkB]),
    walls: Float32Array.from(wetB),
    models,
  };
}

