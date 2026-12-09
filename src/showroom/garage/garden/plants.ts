import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { V, fbm, hash2, rng, tube, ribbon, worldUV } from "./core";
import type { BinName, Kit } from "./kit";

/*
 * Cây cối: bạch đàn thân trắng phân cành nhiều cấp, tán lá rủ; ô liu nhiều thân xoắn, lá bạc;
 * thùa (agave) từng bẹ lá cong dày; cỏ trang trí từng sợi; hoàng dương cắt tròn; bụi đồi; cau dầu.
 * Lá dùng thẻ ảnh có kênh trong suốt, pháp tuyến hướng ra ngoài tán để sáng tối như một khối tròn,
 * trong lòng tán tối hơn (AO theo độ sâu trong chùm lá).
 */

/** chùm thẻ lá quanh một tâm; hang: thẻ treo thõng từ điểm gắn (lá bạch đàn) */
function cluster(k: Kit, bin: BinName, center: THREE.Vector3, rad: [number, number, number], count: number, size: number, col: string, hang = false, seed = 1) {
  const r = k.r;
  const out: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const u = r() * 2 - 1, th = r() * Math.PI * 2, kk = Math.pow(r(), 0.45);
    const w = Math.sqrt(1 - u * u);
    p.set(Math.cos(th) * w * rad[0] * kk, u * rad[1] * kk, Math.sin(th) * w * rad[2] * kk).add(center);
    const sz = size * (0.7 + r() * 0.6);
    const g = new THREE.PlaneGeometry(1, 1);
    if (hang) {
      g.translate(0, -0.45, 0);
      e.set((r() - 0.5) * 0.6, r() * Math.PI * 2, (r() - 0.5) * 0.5, "YXZ");
    } else e.set(r() * Math.PI, r() * Math.PI, r() * Math.PI);
    m.compose(p, q.setFromEuler(e), s.set(sz, sz * (hang ? 1.3 : 1), sz));
    g.applyMatrix4(m);
    const nor = g.getAttribute("normal");
    n.subVectors(p, center);
    n.set(n.x / rad[0], n.y / rad[1] + 0.35, n.z / rad[2]).normalize();
    for (let v = 0; v < nor.count; v++) nor.setXYZ(v, n.x, n.y, n.z);
    out.push(g);
  }
  const g = mergeGeometries(out);
  const c = center.clone(), R = Math.max(...rad);
  k.B[bin].add(g, col, {
    seed, jitter: 0.28, ray: false, dirK: 0.35,
    aoFn: (pp) => 0.42 + 0.58 * THREE.MathUtils.smoothstep(pp.distanceTo(c) / R, 0.15, 1.0) * (0.8 + 0.2 * THREE.MathUtils.clamp((pp.y - c.y) / R + 0.5, 0, 1)),
  });
}

/** bạch đàn: thân trắng phình gốc, uốn nhẹ; 3-5 cành chính, mỗi cành tách 2-3 nhánh; lá rủ ở đầu nhánh */
export function eucalyptus(k: Kit, x: number, y: number, z: number, H: number, seed: number, arch = 0) {
  const r = rng(seed);
  const lean = V(r() - 0.5, 0, r() - 0.5).normalize();
  if (arch) lean.set(-0.9, 0, 0.45).normalize();
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const bend = arch ? arch * Math.pow(t, 1.6) : 0.07 * H * t * t + Math.sin(t * 5 + seed) * 0.3;
    pts.push(V(x + lean.x * bend + Math.sin(t * 9 + seed) * 0.08, y + H * t * (arch ? 1 - 0.25 * t : 1), z + lean.z * bend + Math.cos(t * 7 + seed) * 0.08));
  }
  const r0 = 0.2 + H * 0.015;
  const radF = (t: number) => r0 * (1 + 0.55 * Math.exp(-t * 18)) * (1 - 0.62 * t);
  k.B.eucBark.add(tube(pts, r0, r0 * 0.35, 12, 1.5, { rad: radF, wobble: 0.12, seed, segLen: 0.4 }), "#e6e2d8", { seed, vary: 0.05, ao: [y, 2.0], dirK: 0.6 });
  const trunk = new THREE.CatmullRomCurve3(pts);
  const tips: THREE.Vector3[] = [];
  const branch = (p0: THREE.Vector3, dir: THREE.Vector3, L: number, rad: number, depth: number) => {
    const p2 = p0.clone().addScaledVector(dir, L);
    p2.y += L * 0.15;
    const p1 = p0.clone().lerp(p2, 0.5).add(V((r() - 0.5) * L * 0.2, -L * 0.06, (r() - 0.5) * L * 0.2));
    k.B.eucBark.add(tube([p0, p1, p2], rad, rad * 0.45, depth ? 6 : 8, 1.5, { segLen: 0.3 }), "#ddd8cc", { seed: seed + depth, vary: 0.05, ray: false, dirK: 0.5 });
    if (depth >= 2 || rad < 0.025) {
      tips.push(p2);
      return;
    }
    const kids = 2 + Math.floor(r() * 2);
    for (let i = 0; i < kids; i++) {
      const d = dir.clone().add(V((r() - 0.5) * 1.2, r() * 0.6 - 0.1, (r() - 0.5) * 1.2)).normalize();
      branch(p1.clone().lerp(p2, 0.6 + r() * 0.4), d, L * (0.5 + r() * 0.2), rad * 0.5, depth + 1);
    }
  };
  const limbs = 3 + Math.floor(r() * 3);
  for (let l = 0; l < limbs; l++) {
    const t = 0.5 + r() * 0.35;
    const p0 = trunk.getPointAt(t);
    const a = r() * Math.PI * 2;
    const dir = V(Math.cos(a) * 0.7, 0.75 + r() * 0.3, Math.sin(a) * 0.7).normalize();
    branch(p0, dir, H * (0.16 + r() * 0.12), radF(t) * 0.55, 0);
  }
  tips.push(pts[8].clone());
  for (const [i, c] of tips.entries()) {
    const rad: [number, number, number] = [1.0 + H * 0.035, 0.9 + H * 0.03, 1.0 + H * 0.035];
    cluster(k, "euc", c.clone().add(V(0, -0.2, 0)), rad, 26, 1.1 + H * 0.025, i % 3 ? "#b9c5a8" : "#a8b797", true, seed * 13 + i);
  }
}

/** ô liu: 2-3 thân xoắn sần sùi tách từ gốc, tán lá bạc tròn */
export function olive(k: Kit, x: number, y: number, z: number, s: number, seed: number) {
  const r = rng(Math.abs(seed) + 1);
  const n = 2 + Math.floor(r() * 2);
  for (let t = 0; t < n; t++) {
    const a = (t / n) * Math.PI * 2 + r();
    const top = V(x + Math.cos(a) * 0.45 * s, y + (1.3 + r() * 0.4) * s, z + Math.sin(a) * 0.45 * s);
    const pts = [V(x, y - 0.05, z), V(x + Math.cos(a + 0.8) * 0.12 * s, y + 0.45 * s, z + Math.sin(a + 0.8) * 0.12 * s), V(x + Math.cos(a) * 0.25 * s, y + 0.9 * s, z + Math.sin(a) * 0.25 * s), top];
    k.B.oliveBark.add(tube(pts, 0.1 * s, 0.045 * s, 9, 0.8, { wobble: 0.35, seed: seed + t, segLen: 0.12, rad: (u) => s * (0.11 * (1 - u) + 0.04) * (1 + 0.4 * Math.exp(-u * 10)) }), "#a39887", { seed: seed + t, ao: [y, 0.6], dirK: 0.7 });
    for (let b = 0; b < 3; b++) {
      const aa = a + (r() - 0.5) * 2;
      const p = top.clone().add(V(Math.cos(aa) * 0.45 * s, (0.3 + r() * 0.4) * s, Math.sin(aa) * 0.45 * s));
      k.B.oliveBark.add(tube([top, top.clone().lerp(p, 0.5).add(V(0, 0.06, 0)), p], 0.04 * s, 0.015 * s, 6, 0.6, { segLen: 0.12 }), "#a39887", { seed, ray: false });
      cluster(k, "olive", p, [0.55 * s, 0.42 * s, 0.55 * s], 34, 0.48 * s, "#a7ad98", false, seed * 3 + t * 7 + b);
    }
  }
}

/** thùa: hoa thị 3 tầng bẹ lá dày, cong lên rồi rủ, màu xanh xám phấn */
export function agave(k: Kit, x: number, y: number, z: number, s: number, seed: number) {
  const r = rng(seed);
  const rings = [[9, 0.25, 0.9], [8, 0.55, 0.75], [6, 0.9, 0.55]];
  rings.forEach(([n, lift, len], ri) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + ri * 0.4 + r() * 0.2;
      const dir = V(Math.cos(a), 0, Math.sin(a));
      const side = V(-dir.z, 0, dir.x);
      const L = len * s * (0.85 + r() * 0.3);
      const up = lift;
      const p = [
        V(x, y + 0.03, z),
        V(x + dir.x * L * 0.3, y + L * (0.25 + up * 0.6), z + dir.z * L * 0.3),
        V(x + dir.x * L * 0.65, y + L * (0.3 + up * 0.7), z + dir.z * L * 0.65),
        V(x + dir.x * L, y + L * (0.15 + up * 0.55), z + dir.z * L),
      ];
      const W = 0.075 * s * (ri === 2 ? 0.8 : 1);
      k.B.blade.add(ribbon(p, side, (t) => W * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.06)), 0.7) * (1 - t * 0.5), 10, 0.35, V(0, 1, 0)), "#6f8c82", { seed: seed + i + ri * 20, vary: 0.06, dirK: 0.6, ray: false, ao: [y, 0.35 * s] });
    }
  });
}

/** khóm cỏ trang trí: từng sợi cong rủ ra ngoài */
export function grassClump(k: Kit, x: number, y: number, z: number, rad: number, h: number, n: number, col = "#b7b37d") {
  const r = k.r;
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * rad;
    const bx = x + Math.cos(a) * d, bz = z + Math.sin(a) * d;
    const out = V(Math.cos(a), 0, Math.sin(a));
    const hh = h * (0.6 + r() * 0.6), lean = (0.15 + r() * 0.5) * hh;
    const side = V(-out.z, 0, out.x);
    const p = [V(bx, y, bz), V(bx + out.x * lean * 0.25, y + hh * 0.55, bz + out.z * lean * 0.25), V(bx + out.x * lean * 0.7, y + hh * 0.9, bz + out.z * lean * 0.7), V(bx + out.x * lean, y + hh * 0.8, bz + out.z * lean)];
    parts.push(ribbon(p, side, (t) => 0.007 * (1 - t * 0.85), 5, 0.2));
  }
  const g = mergeGeometries(parts);
  k.B.blade.add(g, col, { jitter: 0.22, ray: false, dirK: 0.3, ao: [y, h * 0.6], seed: Math.floor(r() * 1e5) });
  // ngọn bông lau
  const tips: THREE.BufferGeometry[] = [];
  for (let i = 0; i < Math.round(n / 6); i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * rad * 0.6;
    const bx = x + Math.cos(a) * d, bz = z + Math.sin(a) * d;
    const top = V(bx + Math.cos(a) * 0.15, y + h * (1.05 + r() * 0.3), bz + Math.sin(a) * 0.15);
    tips.push(tube([V(bx, y, bz), V(bx, y + h * 0.6, bz), top], 0.003, 0.003, 3, 1, { segLen: 0.2 }));
    tips.push(new THREE.SphereGeometry(0.022, 6, 4).scale(0.6, 3.2, 0.6).translate(top.x, top.y + 0.06, top.z));
  }
  k.B.blade.add(mergeGeometries(tips), "#b9a984", { jitter: 0.15, ray: false, dirK: 0.3 });
}

/** hoàng dương cắt tròn: lõi tối + vỏ lá dày */
export function boxBall(k: Kit, x: number, y: number, z: number, rad: number) {
  k.B.plain.add(worldUV(new THREE.IcosahedronGeometry(rad * 0.9, 2).scale(1, 0.85, 1).translate(x, y + rad * 0.8, z)), "#2e4523", { ray: false, ao: [y, rad] });
  cluster(k, "box", V(x, y + rad * 0.82, z), [rad, rad * 0.85, rad], Math.round(40 + rad * 90), rad * 0.55, "#6b9150", false, Math.floor(k.r() * 1e5));
}

/** bụi cây trên đồi: ba kiểu lá luân phiên */
export function shrub(k: Kit, x: number, y: number, z: number, rad: number) {
  const r = k.r;
  const kinds: [BinName, string[]][] = [["shrubA", ["#7d955c", "#6c8a52", "#5f7d4c"]], ["shrubB", ["#8f9a66", "#94a07c", "#a5a77e"]], ["shrubC", ["#56733f", "#4b6a3a", "#68844c"]]];
  const [bin, cols] = kinds[Math.floor(r() * 3)];
  // dáng bụi khác nhau theo chỗ mọc: có bụi xoà thấp, có bụi tròn cao (không lấy thêm số ngẫu nhiên chung
  // để vị trí các cây khác không bị xáo)
  const hs = 0.45 + 0.55 * hash2(x * 3.1, z * 1.7), ws = 0.85 + 0.4 * hash2(z * 2.3, x * 0.9);
  cluster(k, bin, V(x, y + rad * 0.55 * hs + rad * 0.12, z), [rad * ws, rad * 0.75 * hs, rad / ws], Math.round(14 + rad * 18), 0.75 + rad * 0.3, cols[Math.floor(r() * cols.length)], false, Math.floor(r() * 1e5));
}

/** lá cau dạng lông chim: dải lá cong rủ */
function frondGeo(base: THREE.Vector3, az: number, e0: number, L: number, W: number, droop: number) {
  const seg = 8;
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  const dir = V(Math.sin(az), 0, Math.cos(az));
  const side = V(Math.cos(az), 0, -Math.sin(az));
  const n = V(0, 0.75, 0).addScaledVector(dir, 0.35).normalize();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, s = L * t;
    const cx = base.x + dir.x * s * Math.cos(e0), cy = base.y + s * Math.sin(e0) - (droop * s * s) / L, cz = base.z + dir.z * s * Math.cos(e0);
    const w = W * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.08 + 0.04)), 0.6);
    for (const kk of [-1, 0, 1]) {
      pos.push(cx + side.x * w * kk, cy - (kk ? w * 0.45 : 0), cz + side.z * w * kk);
      uv.push((kk + 1) / 2, t);
      nor.push(n.x, n.y, n.z);
    }
    if (i < seg) {
      const a = i * 3;
      idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** cau dầu mảnh, cao trên đỉnh đồi */
export function fanPalm(k: Kit, x: number, y: number, z: number, H: number, seed: number) {
  const r = rng(seed);
  const top = V(x + (r() - 0.5) * 1.5, y + H, z + (r() - 0.5) * 1.5);
  k.B.oliveBark.add(tube([V(x, y, z), V(x, y + H * 0.5, z).lerp(top, 0.3), top], 0.3, 0.17, 8, 1.6, { segLen: 0.8 }), "#9a958c", { seed, ray: false });
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 18; i++) {
    const az = i * 2.39996;
    const e0 = THREE.MathUtils.lerp(1.0, -0.4, i / 17);
    parts.push(frondGeo(top, az, e0, 1.9 + r() * 0.4, 0.55, 0.35));
  }
  k.B.frond.add(mergeGeometries(parts), "#6f8a48", { seed, jitter: 0.15, ray: false, dirK: 0.3 });
}

/**
 * Tảng đá tự nhiên: khối cầu méo theo nhiễu, bị cắt vài mặt phẳng như đá nứt vỡ (cạnh góc, mặt phẳng lớn),
 * dẹt, vùi một phần xuống đất. Mặt trên bám rêu / địa y, chân đá tối và dính đất.
 */
export function boulder(k: Kit, x: number, y: number, z: number, s: number, seed: number, bin: BinName = "granite", col = "#9a9486") {
  const r = rng(seed);
  const g = mergeVertices(new THREE.IcosahedronGeometry(1, s > 0.6 ? 3 : 2));
  const p = g.getAttribute("position");
  const sx = 0.85 + r() * 0.55, sy = 0.5 + r() * 0.35, sz = 0.75 + r() * 0.5;
  const off = r() * 100;
  const cuts = Array.from({ length: 3 + Math.floor(r() * 3) }, () => ({ n: V(r() - 0.5, (r() - 0.3) * 0.8, r() - 0.5).normalize(), c: 0.55 + r() * 0.3 }));
  const v = V();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const n = fbm(v.x * 1.6 + off, v.y * 1.6 + v.z * 0.8) * 0.6 + fbm(v.z * 3.5 + off, v.y * 3.5 - v.x) * 0.4;
    v.multiplyScalar(1 + (n - 0.5) * 0.5);
    for (const q of cuts) {
      const d = v.dot(q.n);
      if (d > q.c) v.addScaledVector(q.n, -(d - q.c) * 0.92);
    }
    p.setXYZ(i, v.x * sx * s, v.y * sy * s, v.z * sz * s);
  }
  g.rotateY(r() * Math.PI * 2).rotateZ((r() - 0.5) * 0.3).translate(x, y, z);
  g.computeVertexNormals();
  worldUV(g);
  const moss = new THREE.Color("#6f7552"), lichen = new THREE.Color("#b8b39c"), dirt = new THREE.Color("#5b4d3e");
  k.B[bin].add(g, col, {
    vary: 0.1, seed, ray: false, dirK: 0.8, ao: [y - s * 0.15, s * 0.6],
    tint: (q, c) => {
      const t = (q.y - y) / (s * sy);
      c.lerp(moss, THREE.MathUtils.smoothstep(t, 0.15, 0.75) * 0.35 * THREE.MathUtils.smoothstep(fbm(q.x * 2 + off, q.z * 2), 0.35, 0.65));
      c.lerp(lichen, THREE.MathUtils.smoothstep(fbm(q.x * 6 - off, q.z * 6 + q.y * 3), 0.62, 0.8) * 0.45);
      c.lerp(dirt, (1 - THREE.MathUtils.smoothstep(t, -0.25, 0.1)) * 0.55);
    },
  });
}

/** bách tùng (cypress Ý): thân ngắn, tán thon nhọn như ngọn nến, rộng nhất ở một phần ba dưới */
export function cypress(k: Kit, x: number, y: number, z: number, H: number, seed: number) {
  const r = rng(seed);
  k.B.oliveBark.add(worldUV(new THREE.CylinderGeometry(0.09, 0.16, H * 0.3, 8).translate(x, y + H * 0.15, z)), "#6b5a48", { ray: false, ao: [y, 0.8] });
  const segs = Math.round(H / 0.55);
  const lean = V(r() - 0.5, 0, r() - 0.5).multiplyScalar(0.25);
  for (let i = 0; i < segs; i++) {
    const t = (i + 0.5) / segs;
    const w = H * 0.1 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.88 + 0.1)), 0.75) * (1 - t * 0.3) * (0.9 + r() * 0.2);
    const cy = y + H * (0.06 + 0.92 * t);
    cluster(k, "shrubC", V(x + lean.x * t * t + (r() - 0.5) * 0.06, cy, z + lean.z * t * t + (r() - 0.5) * 0.06), [w + 0.1, (H / segs) * 0.9, w + 0.1], Math.round(20 + w * 46), 0.5 + w * 0.45, i % 3 ? "#5a7444" : "#62804a", false, seed * 31 + i);
  }
}
