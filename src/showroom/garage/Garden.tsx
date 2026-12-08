import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { DOOR_X, type Room } from "./layout";
import { canvasTex, horizonTexture, rng, terraceTexture } from "./textures";

/*
 * Sân vườn biệt thự lúc chạng vạng, nhìn qua vách kính: sân hiên và sàn hồ bơi lát đá, hồ bơi có mặt
 * nước gợn sóng phản chiếu trời và nhìn xuyên xuống đáy gạch mosaic, hàng cau vua thân cao có đèn rọi gốc,
 * hai hàng cột đèn kiểu châu Âu màu đen giữa bãi cỏ, đồi và hàng cây xa ở chân trời.
 * Ánh sáng ngoài vườn "nướng" sẵn vào màu đỉnh (không dùng đèn thật) nên gần như không tốn GPU.
 */

const TERRACE = 3.4; // bề rộng sân hiên ngoài vách kính
const LAWN_Y = -0.16;
const WATER_Y = -0.12;
const SUN = new THREE.Vector3(1, 0.12, -0.45).normalize(); // phía ráng chiều

/* ---------- nướng ánh sáng vào màu đỉnh ---------- */
type Uplight = { p: THREE.Vector3; k: number };
const AMB = new THREE.Color(0.09, 0.105, 0.16);
const SKY = new THREE.Color(0.2, 0.24, 0.34);
const DUSK = new THREE.Color(0.3, 0.17, 0.09);
const WARM = new THREE.Color(1.0, 0.68, 0.38);
const HAZE = new THREE.Color(0.05, 0.065, 0.12);
const HOME = new THREE.Vector3(0, 0, 0); // tâm nhà, đặt lại theo phòng trước khi dựng vườn

function bake(geo: THREE.BufferGeometry, base: THREE.Color, opts: { ups?: Uplight[]; jitter?: number; seed?: number; shade?: (p: THREE.Vector3) => number } = {}) {
  const pos = geo.getAttribute("position");
  const nor = geo.getAttribute("normal");
  const col = new Float32Array(pos.count * 3);
  const r = rng(opts.seed ?? 3);
  const p = new THREE.Vector3(), n = new THREE.Vector3(), d = new THREE.Vector3(), c = new THREE.Color(), light = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nor, i);
    light.copy(AMB).add(c.copy(SKY).multiplyScalar(0.5 + 0.5 * n.y)).add(c.copy(DUSK).multiplyScalar(Math.max(0, n.dot(SUN))));
    for (const u of opts.ups ?? []) {
      d.subVectors(u.p, p);
      const dist = d.length();
      const facing = Math.max(0, n.dot(d.normalize()));
      light.add(c.copy(WARM).multiplyScalar((u.k * (0.2 + 0.8 * facing)) / (1 + dist * dist * 0.3)));
    }
    const j = 1 + (opts.jitter ?? 0.12) * (r() - 0.5) * 2;
    c.copy(base).multiply(light).multiplyScalar(j * (opts.shade ? opts.shade(p) : 1));
    // xa thì nhạt dần vào màu trời (phối cảnh không khí)
    c.lerp(HAZE, THREE.MathUtils.smoothstep(Math.hypot(p.x - HOME.x, p.z - HOME.z), 20, 75) * 0.85);
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return geo;
}

const lin = (hex: string) => new THREE.Color(hex);
const strip = (g: THREE.BufferGeometry) => {
  g.deleteAttribute("uv");
  return g.index ? g : mergeVertices(g);
};

/* ---------- ảnh vẽ bằng code ---------- */
let frondTex: THREE.CanvasTexture | null = null;
/** lá cau: sống lá ở giữa, hai bên là các lá chét mảnh chếch về phía ngọn (nền trong suốt) */
function frondTexture() {
  if (frondTex) return frondTex;
  const r = rng(61);
  const W = 128, H = 512;
  frondTex = canvasTex(W, H, (x) => {
    x.clearRect(0, 0, W, H);
    x.lineCap = "round";
    for (let y = H - 6; y > 8; y -= 4.2) {
      for (const s of [-1, 1]) {
        const len = (W / 2 - 4) * (0.82 + r() * 0.18);
        x.strokeStyle = `hsl(${80 + r() * 25},${22 + r() * 20}%,${60 + r() * 30}%)`;
        x.lineWidth = 2.2 + r() * 1.2;
        x.beginPath();
        x.moveTo(W / 2, y);
        x.quadraticCurveTo(W / 2 + s * len * 0.55, y - len * 0.55, W / 2 + s * len, y - len * 0.2 + r() * 10);
        x.stroke();
      }
    }
    x.strokeStyle = "hsl(70,25%,72%)";
    x.lineWidth = 4;
    x.beginPath(); x.moveTo(W / 2, H); x.lineTo(W / 2, 0); x.stroke();
  });
  return frondTex;
}

/** vỏ thân cau: nền xám, ngấn vòng sẫm cách đều, thớ dọc và mảng rêu nhạt (lặp theo chiều cao) */
let barkTex: THREE.CanvasTexture | null = null;
function barkTexture() {
  if (barkTex) return barkTex;
  const r = rng(73);
  barkTex = canvasTex(128, 256, (x) => {
    x.fillStyle = "#b9b4aa";
    x.fillRect(0, 0, 128, 256);
    for (let i = 0; i < 260; i++) {
      x.fillStyle = `rgba(${r() < 0.5 ? "90,86,80" : "220,216,206"},${0.08 + r() * 0.12})`;
      x.fillRect(r() * 128, r() * 256, 1 + r() * 2, 8 + r() * 40);
    }
    // 4 ngấn trên mỗi ô ảnh (ô ảnh = 0.8 m thân cây)
    for (let k = 0; k < 4; k++) {
      const y = k * 64 + r() * 6;
      const g = x.createLinearGradient(0, y - 7, 0, y + 7);
      g.addColorStop(0, "rgba(60,56,50,0)");
      g.addColorStop(0.5, "rgba(60,56,50,0.75)");
      g.addColorStop(1, "rgba(60,56,50,0)");
      x.fillStyle = g;
      x.fillRect(0, y - 7, 128, 14);
      x.fillStyle = "rgba(235,230,220,0.35)";
      x.fillRect(0, y + 6, 128, 2);
    }
  });
  barkTex.wrapS = barkTex.wrapT = THREE.RepeatWrapping;
  return barkTex;
}

/** đá travertine màu kem cho thành hồ bơi: lỗ rỗ li ti, vân ngang */
let travTex: THREE.CanvasTexture | null = null;
function travertineTexture() {
  if (travTex) return travTex;
  const r = rng(67);
  travTex = canvasTex(256, 256, (x) => {
    x.fillStyle = "#d8ccb4";
    x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 40; i++) {
      x.fillStyle = `rgba(${r() < 0.5 ? "180,165,140" : "235,228,214"},${0.25 + r() * 0.3})`;
      x.fillRect(0, r() * 256, 256, 1 + r() * 4);
    }
    for (let i = 0; i < 600; i++) {
      x.fillStyle = `rgba(120,105,85,${0.2 + r() * 0.4})`;
      x.beginPath();
      x.ellipse(r() * 256, r() * 256, 0.6 + r() * 2.2, 0.4 + r() * 0.8, 0, 0, Math.PI * 2);
      x.fill();
    }
  });
  return travTex;
}

/** cỏ cận cảnh (lặp lại mỗi 2 m): ngọn cỏ li ti nhiều sắc xanh */
let grassTex: THREE.CanvasTexture | null = null;
function grassDetail() {
  if (grassTex) return grassTex;
  const r = rng(71);
  grassTex = canvasTex(512, 512, (x) => {
    x.fillStyle = "#7f8f6c";
    x.fillRect(0, 0, 512, 512);
    x.lineWidth = 1;
    for (let i = 0; i < 26000; i++) {
      x.strokeStyle = `hsla(${78 + r() * 35},${25 + r() * 25}%,${35 + r() * 45}%,0.55)`;
      const px = r() * 512, py = r() * 512;
      x.beginPath(); x.moveTo(px, py); x.lineTo(px + (r() - 0.5) * 3, py - 2 - r() * 4); x.stroke();
    }
  });
  grassTex.wrapS = grassTex.wrapT = THREE.RepeatWrapping;
  return grassTex;
}

/** bãi cỏ toàn cảnh: mảng sáng tối lớn, vệt cắt cỏ, vũng sáng của đèn sân vườn vẽ sẵn */
function lawnMacro(size: number, lamps: { x: number; z: number; r: number; a: number }[], cx: number, cz: number) {
  const r = rng(23);
  const S = 2048;
  const px = (v: number, c: number) => ((v - c) / size + 0.5) * S;
  return canvasTex(S, S, (x) => {
    x.fillStyle = "#33502a";
    x.fillRect(0, 0, S, S);
    for (let k = 0; k < 900; k++) {
      const rad = 10 + r() * 90;
      const g = x.createRadialGradient(0, 0, 0, 0, 0, rad);
      const dark = r() < 0.5;
      g.addColorStop(0, dark ? "rgba(20,35,15,0.18)" : "rgba(120,140,70,0.12)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      x.save();
      x.translate(r() * S, r() * S);
      x.fillStyle = g;
      x.fillRect(-rad, -rad, rad * 2, rad * 2);
      x.restore();
    }
    for (let i = 0; i < S; i += 40) {
      x.fillStyle = (i / 40) % 2 ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.045)";
      x.fillRect(i, 0, 40, S);
    }
    x.globalCompositeOperation = "lighter";
    for (const l of lamps) {
      const g = x.createRadialGradient(px(l.x, cx), px(l.z, cz), 0, px(l.x, cx), px(l.z, cz), (l.r / size) * S);
      g.addColorStop(0, `rgba(255,185,110,${l.a})`);
      g.addColorStop(1, "rgba(255,185,110,0)");
      x.fillStyle = g;
      x.fillRect(0, 0, S, S);
    }
  });
}

let glowTex: THREE.CanvasTexture | null = null;
function glowTexture() {
  return (glowTex ??= canvasTex(128, 128, (x) => {
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,210,150,0.9)");
    g.addColorStop(0.25, "rgba(255,170,90,0.35)");
    g.addColorStop(1, "rgba(255,150,70,0)");
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
  }));
}

/* ---------- cau vua: thân xám cao có ngấn, bẹ xanh, tán lá cau cong rủ ---------- */
type Palm = { x: number; z: number; h: number; seed: number; lit: boolean; far?: boolean };

function frond(base: THREE.Vector3, az: number, e0: number, L: number, W: number, droop: number) {
  const seg = 10;
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  const dir = new THREE.Vector3(Math.sin(az), 0, Math.cos(az));
  const side = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
  const n = new THREE.Vector3(0, 0.75, 0).addScaledVector(dir, 0.35).normalize();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const s = L * t;
    const cx = base.x + dir.x * s * Math.cos(e0);
    const cy = base.y + s * Math.sin(e0) - (droop * s * s) / L;
    const cz = base.z + dir.z * s * Math.cos(e0);
    const w = W * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.08 + 0.04)), 0.6);
    const fold = w * 0.5; // lá chét rủ xuống hai bên sống lá (hình chữ V úp)
    for (const k of [-1, 0, 1]) {
      pos.push(cx + side.x * w * k, cy - (k ? fold : 0), cz + side.z * w * k);
      uv.push((k + 1) / 2, t);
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

function buildPalms(palms: Palm[]) {
  const fronds: THREE.BufferGeometry[] = [];
  const solid: THREE.BufferGeometry[] = [];
  const trunks: THREE.BufferGeometry[] = [];
  for (const p of palms) {
    const r = rng(p.seed);
    const ups: Uplight[] = p.lit ? [{ p: new THREE.Vector3(p.x + 0.45, LAWN_Y + 0.1, p.z + 0.3), k: 3.2 }] : [];
    const H = p.h;
    const lean = new THREE.Vector3(r() - 0.5, 0, r() - 0.5).multiplyScalar(0.5 + H * 0.04);
    const rb = 0.2 + H * 0.012;
    // thân: phình nhẹ ở 1/4 dưới, thon dần lên, hơi nghiêng
    const trunk = new THREE.CylinderGeometry(1, 1, H, p.far ? 7 : 12, p.far ? 4 : 24, true);
    const tp = trunk.getAttribute("position");
    for (let i = 0; i < tp.count; i++) {
      const t = (tp.getY(i) + H / 2) / H;
      const rad = rb * (1 - 0.32 * t) * (1 + 0.14 * Math.exp(-(((t - 0.22) / 0.14) ** 2)));
      tp.setXYZ(i, p.x + tp.getX(i) * rad + lean.x * t * t, tp.getY(i) + H / 2 + LAWN_Y, p.z + tp.getZ(i) * rad + lean.z * t * t);
    }
    trunk.computeVertexNormals();
    // ảnh vỏ cây lặp theo chiều cao (mỗi ô 0.8 m), gốc sẫm hơn
    const tuv = trunk.getAttribute("uv");
    const off = r();
    for (let i = 0; i < tuv.count; i++) tuv.setXY(i, tuv.getX(i) * 2, tuv.getY(i) * (H / 0.8) + off);
    trunks.push(bake(trunk, lin("#8a8a8c"), { ups, seed: p.seed, jitter: 0.05, shade: (q) => 0.7 + 0.3 * Math.min(1, (q.y - LAWN_Y) / 1.5) }));
    const top = new THREE.Vector3(p.x + lean.x, LAWN_Y + H, p.z + lean.z);
    const sh = 1.3 + H * 0.05;
    const shaft = new THREE.CylinderGeometry(rb * 0.62, rb * 0.7, sh, p.far ? 7 : 12, 1, true);
    shaft.translate(top.x, top.y + sh / 2, top.z);
    solid.push(strip(bake(shaft, lin("#6f8a49"), { ups, seed: p.seed + 1 })));
    const base = top.clone().add(new THREE.Vector3(0, sh, 0));
    const n = p.far ? 9 : 15;
    const L = 2.6 + H * 0.12;
    for (let i = 0; i < n; i++) {
      const az = i * 2.39996 + r() * 0.4;
      const e0 = THREE.MathUtils.lerp(1.15, -0.35, i / (n - 1)) + (r() - 0.5) * 0.2;
      const g = frond(base, az, e0, L * (0.85 + r() * 0.25), 0.62 + r() * 0.12, 0.45 + r() * 0.25);
      fronds.push(bake(g, lin(i > n - 4 ? "#8a8a4a" : "#6e8d42"), { ups, seed: p.seed * 13 + i, jitter: 0.15 }));
    }
  }
  return { fronds: mergeGeometries(fronds), solid: mergeGeometries(solid), trunks: mergeGeometries(trunks) };
}

/* ---------- tùng bách và rào cây xén (phụ hoạ) ---------- */
let leafTex: THREE.CanvasTexture | null = null;
function leafTexture() {
  if (leafTex) return leafTex;
  const r = rng(53);
  const S = 256;
  leafTex = canvasTex(S, S, (x) => {
    x.clearRect(0, 0, S, S);
    for (let i = 0; i < 300; i++) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * S * 0.42;
      x.save();
      x.translate(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d);
      x.rotate(r() * Math.PI * 2);
      x.fillStyle = `hsl(${95 + r() * 30},${18 + r() * 20}%,${55 + r() * 40}%)`;
      x.beginPath();
      x.ellipse(0, 0, 4 + r() * 5, 1.4 + r(), 0, 0, Math.PI * 2);
      x.fill();
      x.restore();
    }
  });
  return leafTex;
}

function leafCards(center: THREE.Vector3, rad: [number, number, number], count: number, size: number, seed: number) {
  const r = rng(seed);
  const out: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const u = r() * 2 - 1, th = r() * Math.PI * 2, k = Math.pow(r(), 0.35);
    const w = Math.sqrt(1 - u * u);
    p.set(Math.cos(th) * w * rad[0] * k, u * rad[1] * k, Math.sin(th) * w * rad[2] * k).add(center);
    const sz = size * (0.75 + r() * 0.5);
    const g = new THREE.PlaneGeometry(1, 1);
    m.compose(p, q.setFromEuler(e.set(r() * Math.PI, r() * Math.PI, r() * Math.PI)), s.set(sz, sz, sz));
    g.applyMatrix4(m);
    const nor = g.getAttribute("normal");
    n.subVectors(p, center);
    n.set(n.x / rad[0], n.y / rad[1], n.z / rad[2]).normalize();
    for (let v = 0; v < nor.count; v++) nor.setXYZ(v, n.x, n.y, n.z);
    out.push(g);
  }
  return out;
}

type Hedge = { x0: number; z0: number; x1: number; z1: number; h: number };
function buildGreens(list: { x: number; z: number; h: number; seed: number }[], hedges: Hedge[]) {
  const leaves: THREE.BufferGeometry[] = [];
  const solid: THREE.BufferGeometry[] = [];
  const green = lin("#2f4a28");
  for (const t of list) {
    const c = new THREE.Vector3(t.x, LAWN_Y + 0.3 + t.h / 2, t.z);
    const rw = 0.42 + t.h * 0.03;
    const core = new THREE.SphereGeometry(1, 10, 8);
    core.scale(rw, t.h * 0.48, rw).translate(c.x, c.y, c.z);
    solid.push(strip(bake(core, green.clone().multiplyScalar(0.5), { seed: t.seed })));
    leafCards(c, [rw + 0.12, t.h * 0.5, rw + 0.12], 36, 0.7, t.seed).forEach((g, i) => leaves.push(bake(g, green, { seed: t.seed + i, jitter: 0.3 })));
  }
  let seed = 5;
  const m = new THREE.Matrix4();
  for (const run of hedges) {
    const len = Math.hypot(run.x1 - run.x0, run.z1 - run.z0);
    const n = Math.max(1, Math.round(len / 1.2));
    const yaw = Math.atan2(-(run.z1 - run.z0), run.x1 - run.x0);
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      const c = new THREE.Vector3(run.x0 + (run.x1 - run.x0) * f, LAWN_Y + run.h / 2, run.z0 + (run.z1 - run.z0) * f);
      const hl = (len / n) * 0.5;
      const core = new THREE.BoxGeometry(hl * 2, run.h, 0.7, 2, 2, 2);
      core.applyMatrix4(m.makeRotationY(yaw)).translate(c.x, c.y, c.z);
      solid.push(strip(bake(core, lin("#3a5c2e").multiplyScalar(0.55), { seed: seed++ })));
      leafCards(new THREE.Vector3(), [hl * 1.1, run.h * 0.55, 0.45], 24, 0.5, seed).forEach((g) => {
        g.applyMatrix4(m.makeRotationY(yaw)).translate(c.x, c.y, c.z);
        leaves.push(bake(g, lin("#3a5c2e"), { seed: seed++, jitter: 0.3 }));
      });
    }
  }
  return { leaves: mergeGeometries(leaves), solid: mergeGeometries(solid) };
}

/* ---------- cột đèn kiểu châu Âu: gang đen, đế tròn có gờ, thân thon, lồng đèn kính 4 mặt ---------- */
const LANTERN_Y = 2.99;
function buildPosts(list: { x: number; z: number }[]) {
  const iron: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];
  const black = lin("#1d1d20");
  for (const l of list) {
    const ups: Uplight[] = [{ p: new THREE.Vector3(l.x, LAWN_Y + LANTERN_Y, l.z), k: 1.4 }];
    const parts: THREE.BufferGeometry[] = [
      new THREE.CylinderGeometry(0.2, 0.25, 0.45, 8).translate(0, 0.225, 0), // đế
      new THREE.CylinderGeometry(0.16, 0.2, 0.08, 8).translate(0, 0.49, 0),
      new THREE.CylinderGeometry(0.075, 0.12, 0.4, 12).translate(0, 0.73, 0), // chân thân loe
      new THREE.CylinderGeometry(0.05, 0.072, 1.7, 12).translate(0, 1.78, 0), // thân
      new THREE.TorusGeometry(0.078, 0.02, 6, 16).rotateX(Math.PI / 2).translate(0, 0.95, 0),
      new THREE.TorusGeometry(0.06, 0.018, 6, 16).rotateX(Math.PI / 2).translate(0, 2.6, 0),
      new THREE.CylinderGeometry(0.12, 0.055, 0.12, 12).translate(0, 2.69, 0), // đỡ lồng đèn
      new THREE.CylinderGeometry(0.15, 0.15, 0.04, 4).rotateY(Math.PI / 4).translate(0, 2.77, 0), // đáy lồng
      new THREE.CylinderGeometry(0.2, 0.2, 0.03, 4).rotateY(Math.PI / 4).translate(0, 3.2, 0), // vành mái
      new THREE.ConeGeometry(0.27, 0.2, 4).rotateY(Math.PI / 4).translate(0, 3.31, 0), // mái
      new THREE.SphereGeometry(0.035, 8, 6).translate(0, 3.44, 0), // núm
      new THREE.ConeGeometry(0.02, 0.12, 6).translate(0, 3.52, 0),
    ];
    // 4 thanh khung lồng đèn
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]])
      parts.push(new THREE.CylinderGeometry(0.012, 0.012, 0.42, 5).rotateZ(-sx * 0.12).rotateX(sz * 0.12).translate(sx * 0.12, LANTERN_Y, sz * 0.12));
    for (const g of parts) {
      g.translate(l.x, LAWN_Y, l.z);
      iron.push(strip(bake(g, black, { ups, jitter: 0.04 })));
    }
    glass.push(strip(new THREE.CylinderGeometry(0.17, 0.12, 0.4, 4, 1, true).rotateY(Math.PI / 4).translate(l.x, LAWN_Y + LANTERN_Y, l.z)));
  }
  return { iron: mergeGeometries(iron), glass: mergeGeometries(glass) };
}

/* ---------- trời chạng vạng ---------- */
const SKY_GLSL = `
  uniform vec3 sun;
  vec3 skyCol(vec3 d){
    float h = max(d.y, 0.0);
    vec3 c = mix(vec3(0.11, 0.14, 0.27), vec3(0.045, 0.085, 0.20), smoothstep(0.0, 0.22, h));
    c = mix(c, vec3(0.010, 0.024, 0.070), smoothstep(0.22, 0.85, h));
    float sa = max(0.0, dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), sun));
    c += vec3(1.0, 0.42, 0.16) * pow(sa, 7.0) * exp(-h * 10.0) * 0.9;
    c += vec3(0.4, 0.22, 0.1) * pow(sa, 3.0) * exp(-h * 6.0) * 0.3;
    return c;
  }`;
const sunDir = () => ({ value: new THREE.Vector3(1, 0, -0.45).normalize() });

const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: { sun: sunDir() },
  vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    varying vec3 vDir;
    ${SKY_GLSL}
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main(){
      vec3 d = normalize(vDir);
      vec3 c = skyCol(d);
      float sa = max(0.0, dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), sun));
      vec2 g = vec2(atan(d.z, d.x) * 120.0, d.y * 240.0);
      float star = step(0.9965, hash(floor(g))) * smoothstep(0.25, 0.7, d.y) * (1.0 - pow(sa, 3.0));
      c += vec3(star) * (0.6 + 0.4 * hash(floor(g) + 3.1));
      if (d.y < 0.0) c = vec3(0.11, 0.14, 0.27) * 0.35;
      gl_FragColor = vec4(c, 1.0);
    }`,
});

/* ---------- bãi cỏ: ảnh toàn cảnh × ảnh cỏ cận cảnh, xa thì nhạt vào màu trời ---------- */
function lawnMat(macro: THREE.Texture, size: number, cx: number, cz: number) {
  return new THREE.ShaderMaterial({
    uniforms: { macro: { value: macro }, detail: { value: grassDetail() }, size: { value: size }, center: { value: new THREE.Vector2(cx, cz) }, haze: { value: HAZE } },
    vertexShader: `varying vec2 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `
      uniform sampler2D macro; uniform sampler2D detail; uniform float size; uniform vec2 center; uniform vec3 haze; varying vec2 vW;
      void main(){
        vec2 uv = (vW - center) / size + 0.5;
        vec3 m = texture2D(macro, vec2(uv.x, 1.0 - uv.y)).rgb;
        vec3 d = texture2D(detail, vW / 2.0).rgb / vec3(0.21, 0.27, 0.15);
        float near = 1.0 - smoothstep(8.0, 30.0, distance(vW, cameraPosition.xz));
        vec3 c = m * mix(vec3(1.0), d, 0.7 * near) * vec3(0.5, 0.56, 0.62);
        float far = smoothstep(20.0, 75.0, distance(vW, center));
        gl_FragColor = vec4(mix(c, haze, far * 0.85), 1.0);
      }`,
  });
}

/* ---------- mặt nước hồ bơi ---------- */
/*
 * Mỗi điểm trên mặt nước: pháp tuyến từ tổng các con sóng nhỏ đang trôi; phản chiếu trời (Fresnel:
 * nhìn xiên thấy trời nhiều, nhìn thẳng thấy đáy); khúc xạ tia nhìn xuống nước rồi tìm điểm chạm đáy
 * hoặc thành hồ để tô gạch mosaic, vân sáng lăn tăn dưới đáy, đèn âm thành hồ, nước càng sâu càng xanh đậm.
 */
function waterMat(hx: number, hz: number, depth: number, center: THREE.Vector3, lights: number) {
  return new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, hs: { value: new THREE.Vector2(hx, hz) }, depth: { value: depth }, center: { value: center }, sun: sunDir() },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `
      uniform float time; uniform vec2 hs; uniform float depth; uniform vec3 center; varying vec3 vW;
      ${SKY_GLSL}
      vec2 wave(vec2 p, vec2 dir, float f, float a, float s){ return dir * cos(dot(p, dir) * f + time * s) * f * a; }
      vec2 slope(vec2 p){
        vec2 g = vec2(0.0);
        g += wave(p, normalize(vec2(1.0, 0.3)), 2.1, 0.018, 1.3);
        g += wave(p, normalize(vec2(-0.4, 1.0)), 3.3, 0.011, 1.7);
        g += wave(p, normalize(vec2(0.7, -0.8)), 5.9, 0.006, 2.3);
        g += wave(p, normalize(vec2(-1.0, -0.2)), 9.7, 0.0032, 3.1);
        g += wave(p, normalize(vec2(0.2, 1.0)), 15.0, 0.0018, 4.0);
        g += wave(p, normalize(vec2(0.9, 0.9)), 23.0, 0.0011, 5.2);
        return g;
      }
      float caustic(vec2 p){
        float c = 0.0;
        for (int i = 0; i < 3; i++) {
          float fi = float(i);
          vec2 q = p * (1.6 + fi * 0.9) + vec2(time * (0.3 + fi * 0.1), -time * (0.2 + fi * 0.13));
          c += pow(1.0 - abs(sin(q.x + sin(q.y * 1.3 + fi))) * abs(sin(q.y + sin(q.x * 1.1 - fi))), 6.0);
        }
        return c / 3.0;
      }
      vec3 tiles(vec2 p){
        vec2 g = abs(fract(p / 0.05) - 0.5);
        float grout = smoothstep(0.42, 0.5, max(g.x, g.y));
        float n = fract(sin(dot(floor(p / 0.05), vec2(12.9, 78.2))) * 43758.5);
        vec3 base = mix(vec3(0.62, 0.82, 0.86), vec3(0.42, 0.66, 0.76), n);
        return mix(base, vec3(0.78, 0.82, 0.8), grout);
      }
      void main(){
        vec2 lp = vW.xz - center.xz;
        vec2 g = slope(lp);
        vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 V = normalize(vW - cameraPosition);
        float cosi = max(dot(-V, N), 0.0);
        float fres = 0.02 + 0.98 * pow(1.0 - cosi, 5.0);
        vec3 R = reflect(V, N);
        R.y = abs(R.y);
        vec3 refl = skyCol(R);
        // hàng cây, rào và nhà soi bóng sát mép nước
        refl = mix(vec3(0.012, 0.016, 0.026), refl, smoothstep(0.03, 0.22, R.y));
        // khúc xạ xuống đáy / thành hồ
        vec3 T = refract(V, N, 0.75);
        vec3 S = vec3(lp.x, 0.0, lp.y);
        float tF = depth / max(-T.y, 0.02);
        float tX = (sign(T.x) * hs.x - S.x) / (abs(T.x) < 1e-4 ? 1e-4 * sign(T.x + 1e-9) : T.x);
        float tZ = (sign(T.z) * hs.y - S.z) / (abs(T.z) < 1e-4 ? 1e-4 * sign(T.z + 1e-9) : T.z);
        float t = min(tF, min(tX, tZ));
        vec3 H = S + T * t;
        float wall = t < tF ? 1.0 : 0.0;
        vec2 tc = wall > 0.5 ? (tX < tZ ? vec2(H.z, H.y) : vec2(H.x, H.y)) : H.xz;
        vec3 bottom = tiles(tc) * (1.0 - wall * 0.2);
        // vạch bơi sẫm màu dọc giữa đáy hồ
        float lane = (1.0 - smoothstep(0.1, 0.13, abs(H.x))) * (1.0 - smoothstep(hs.y - 1.2, hs.y - 1.1, abs(H.z)));
        bottom = mix(bottom, vec3(0.05, 0.12, 0.2), lane * (1.0 - wall));
        // ánh sáng dưới nước: đèn âm thành hồ phía nhà + vân sáng
        float lightK = 0.0;
        for (int i = 0; i < ${lights}; i++) {
          float z = -hs.y + (float(i) + 0.5) * (2.0 * hs.y / ${lights}.0);
          vec3 L = vec3(-hs.x, -0.45, z);
          float d = distance(H, L);
          lightK += 1.0 / (1.0 + d * d * 1.6);
        }
        vec3 lit = bottom * (0.1 + 0.9 * lightK) * vec3(0.55, 0.9, 1.0);
        lit += vec3(0.5, 0.85, 0.9) * caustic(H.xz + H.y) * 0.18 * (0.3 + lightK) * (1.0 - wall * 0.6);
        // đèn âm thành hồ nhìn thấy trực tiếp
        if (wall > 0.5 && tX < tZ && T.x < 0.0) {
          for (int i = 0; i < ${lights}; i++) {
            float z = -hs.y + (float(i) + 0.5) * (2.0 * hs.y / ${lights}.0);
            float d = length(vec2(H.z - z, (H.y + 0.45) * 1.4));
            lit += vec3(0.8, 1.0, 1.0) * smoothstep(0.12, 0.05, d) * 2.0;
          }
        }
        // nước hấp thụ ánh sáng theo quãng đường đi trong nước (đỏ mất nhanh nhất)
        lit *= exp(-t * vec3(1.1, 0.32, 0.22));
        vec3 c = mix(lit, refl, fres);
        // ráng chiều lấp lánh trên sóng
        c += vec3(1.0, 0.55, 0.25) * pow(max(dot(R, normalize(sun + vec3(0.0, 0.08, 0.0))), 0.0), 180.0) * 1.5;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
}

/* ---------- dựng cả khu vườn (một lần cho mỗi cỡ phòng) ---------- */
function buildGarden(room: Room) {
  const r = rng(41);
  const cx = (room.x0 + room.x1) / 2;
  const cz = (room.z0 + room.z1) / 2;
  HOME.set(cx, 0, cz);
  const tx = room.x1 + TERRACE; // mép ngoài sân hiên bên phải
  const tz = room.z1 + TERRACE; // mép ngoài sân hiên phía trước
  const pool = { x0: tx + 0.9, x1: tx + 5.5, z0: room.z0 + 1.2, z1: room.z1 - 0.8 };
  const deckX = pool.x1 + 1.5; // mép ngoài sàn đá quanh hồ

  // hai hàng cột đèn giữa bãi cỏ trước cửa trượt, thêm vài cột dọc hồ bơi
  const posts: { x: number; z: number }[] = [];
  for (let z = tz + 3.5; z < tz + 30; z += 5.5) for (const s of [-1, 1]) posts.push({ x: DOOR_X + s * 2.4, z });
  for (let i = 0; i < 3; i++) posts.push({ x: deckX - 0.5, z: pool.z0 + ((pool.z1 - pool.z0) * (i + 0.5)) / 3 });

  // cau vua: hàng dọc sau hồ bơi, hai hàng sau cột đèn, rải thêm ra xa
  const palms: Palm[] = [];
  for (let z = room.z0 - 1; z < room.z1 + 2; z += 4.6) palms.push({ x: deckX + 2.6 + r() * 0.4, z: z + r() * 0.6, h: 5.5 + r() * 1.6, seed: 100 + palms.length, lit: true });
  for (let z = tz + 6; z < tz + 34; z += 7) for (const s of [-1, 1]) palms.push({ x: DOOR_X + s * (5.6 + r() * 0.6), z: z + (s > 0 ? 3.5 : 0), h: 6 + r() * 2.5, seed: 100 + palms.length, lit: z < tz + 16 });
  palms.push({ x: room.x0 + 1.5, z: tz + 3.5, h: 6.4, seed: 190, lit: true }, { x: tx + 1.2, z: tz + 2.6, h: 5.8, seed: 191, lit: true });
  let tries = 0;
  while (palms.length < 50 && tries++ < 3000) {
    const x = cx - 40 + r() * 95;
    const z = cz - 25 + r() * 75;
    if (!(x > deckX + 6 || z > tz + 6)) continue;
    if (Math.abs(x - DOOR_X) < 8 && z < tz + 36) continue; // chừa trục cột đèn
    if (palms.some((p) => Math.hypot(p.x - x, p.z - z) < 6)) continue;
    palms.push({ x, z, h: 7 + r() * 3 + Math.hypot(x - cx, z - cz) * 0.05, seed: 300 + palms.length, lit: false });
  }
  // hàng cau cao ở xa che chân trời
  const cypress: { x: number; z: number; h: number; seed: number }[] = [];
  for (let i = 0; i < 44; i++) {
    const a = -0.35 * Math.PI + (i / 43) * Math.PI * 1.35 + (r() - 0.5) * 0.04;
    const d = 46 + r() * 10;
    const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    if (x < room.x0 - 6 && z < room.z1 + 6) continue;
    palms.push({ x, z, h: 10 + r() * 5, seed: 600 + i, lit: false, far: true });
  }
  // vài cây tùng thon cao ở góc trái mặt tiền
  for (let i = 0; i < 4; i++) cypress.push({ x: room.x0 - 0.6 + i * 1.5, z: tz + 1.6, h: 4.2 + r() * 0.8, seed: 800 + i });

  const hedges: Hedge[] = [
    { x0: deckX + 0.7, z0: room.z0 - 1.5, x1: deckX + 0.7, z1: room.z1 + 1.0, h: 0.9 },
    { x0: deckX, z0: tz + 0.55, x1: DOOR_X + 3.4, z1: tz + 0.55, h: 0.7 },
    { x0: DOOR_X - 3.4, z0: tz + 0.55, x1: room.x0 + 6, z1: tz + 0.55, h: 0.7 },
  ];
  const size = 170;
  const lawnLamps = [
    ...posts.map((l) => ({ ...l, r: 4.2, a: 0.34 })),
    ...palms.filter((p) => p.lit).map((p) => ({ x: p.x + 0.4, z: p.z + 0.3, r: 1.8, a: 0.3 })),
  ];
  return {
    cx, cz, tz, pool, deckX, posts, palms, size,
    palm: buildPalms(palms),
    green: buildGreens(cypress, hedges),
    lamp: buildPosts(posts),
    macro: lawnMacro(size, lawnLamps, cx, cz),
  };
}

type Data = ReturnType<typeof buildGarden>;
const gardenCache = new Map<string, Data>();

export function Garden({ room }: { room: Room }) {
  const data = useMemo(() => {
    const k = `${room.x0}|${room.x1}|${room.z0}|${room.z1}`;
    let d = gardenCache.get(k);
    if (!d) {
      d = buildGarden(room);
      gardenCache.set(k, d);
      if (gardenCache.size > 3) gardenCache.delete(gardenCache.keys().next().value!);
    }
    return d;
  }, [room]);
  const { cx, cz, tz, pool, deckX } = data;
  const hx = (pool.x1 - pool.x0) / 2, hz = (pool.z1 - pool.z0) / 2;
  const pc = useMemo(() => new THREE.Vector3((pool.x0 + pool.x1) / 2, WATER_Y, (pool.z0 + pool.z1) / 2), [pool]);
  const water = useMemo(() => waterMat(hx, hz, 1.45, pc, 5), [hx, hz, pc]);
  const lawn = useMemo(() => lawnMat(data.macro, data.size, cx, cz), [data, cx, cz]);
  useFrame((_, dt) => void (water.uniforms.time.value += Math.min(dt, 0.1)));
  useEffect(() => () => { water.dispose(); lawn.dispose(); }, [water, lawn]);

  const mats = useMemo(() => ({
    frond: new THREE.MeshBasicMaterial({ map: frondTexture(), alphaTest: 0.4, alphaToCoverage: true, vertexColors: true, side: THREE.DoubleSide }),
    leaf: new THREE.MeshBasicMaterial({ map: leafTexture(), alphaTest: 0.4, alphaToCoverage: true, vertexColors: true, side: THREE.DoubleSide }),
    baked: new THREE.MeshBasicMaterial({ vertexColors: true }),
    bark: new THREE.MeshBasicMaterial({ map: barkTexture(), vertexColors: true }),
    lantern: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.75, 0.95), toneMapped: false, side: THREE.DoubleSide }),
    halo: new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(1.2, 1, 0.85), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 }),
    up: new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3, 1.8), toneMapped: false }),
    band: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.05, 0.11, 0.14) }),
    edge: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 0.09, 0.08) }),
  }), []);

  // sân hiên và sàn đá quanh hồ (chừa lỗ hồ), đá thành hồ từng phiến
  const stone = useMemo(() => {
    const deck = (x0: number, x1: number, z0: number, z1: number, axis: "x" | "z", at: number) => {
      const w = x1 - x0, d = z1 - z0;
      const g = new THREE.PlaneGeometry(w, d, Math.max(1, Math.round(w * 2)), Math.max(1, Math.round(d * 2)));
      g.rotateX(-Math.PI / 2).translate((x0 + x1) / 2, -0.004, (z0 + z1) / 2);
      const p = g.getAttribute("position");
      const uv = g.getAttribute("uv");
      const col = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        uv.setXY(i, p.getX(i) / 3, p.getZ(i) / 3);
        // ánh đèn trong nhà hắt ra qua vách kính, tối dần ra xa
        const dist = Math.abs((axis === "x" ? p.getX(i) : p.getZ(i)) - at);
        const k = 0.13 + 0.5 * Math.exp(-dist * 0.75);
        col.set([k, k * 0.88, k * 0.74], i * 3);
      }
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      return g;
    };
    const decks = mergeGeometries([
      deck(room.x1, pool.x0, room.z0 - 2, room.z1, "x", room.x1),
      deck(pool.x1, deckX, room.z0 - 2, room.z1, "x", room.x1),
      deck(pool.x0, pool.x1, room.z0 - 2, pool.z0, "x", room.x1),
      deck(pool.x0, pool.x1, pool.z1, room.z1, "x", room.x1),
      deck(room.x0 - 2, deckX, room.z1, tz, "z", room.z1),
    ]);
    const r = rng(77);
    const blocks: THREE.BufferGeometry[] = [];
    const W = 0.42, T = 0.07, LIP = 0.05; // phiến đá rộng 42 cm, dày 7 cm, chìa ra mép nước 5 cm
    const run = (ax: number, az: number, bx: number, bz: number, nx: number, nz: number) => {
      const len = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.round(len / 0.6));
      const alongX = Math.abs(bx - ax) > 0;
      for (let i = 0; i < n; i++) {
        const f = (i + 0.5) / n;
        const l = len / n - 0.008;
        const g = new THREE.BoxGeometry(alongX ? l : W, T, alongX ? W : l);
        g.translate(ax + (bx - ax) * f + nx * (W / 2 - LIP), T / 2 - 0.045, az + (bz - az) * f + nz * (W / 2 - LIP));
        const k = 0.4 + r() * 0.09;
        const nor = g.getAttribute("normal");
        const c = new Float32Array(nor.count * 3);
        for (let v = 0; v < nor.count; v++) {
          const s = nor.getY(v) > 0.5 ? 1 : 0.55;
          c.set([k * s, k * 0.95 * s, k * 0.87 * s], v * 3);
        }
        g.setAttribute("color", new THREE.BufferAttribute(c, 3));
        blocks.push(g);
      }
    };
    run(pool.x0, pool.z0, pool.x1, pool.z0, 0, -1);
    run(pool.x0, pool.z1, pool.x1, pool.z1, 0, 1);
    run(pool.x0, pool.z0 - W + LIP, pool.x0, pool.z1 + W - LIP, -1, 0);
    run(pool.x1, pool.z0 - W + LIP, pool.x1, pool.z1 + W - LIP, 1, 0);
    return { decks, coping: mergeGeometries(blocks) };
  }, [room, pool, deckX, tz]);
  useEffect(() => () => { stone.decks.dispose(); stone.coping.dispose(); }, [stone]);

  const horizon = useMemo(() => {
    const t = horizonTexture().clone();
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.set(2, 1);
    t.needsUpdate = true;
    return t;
  }, []);

  return (
    <group>
      <mesh material={skyMat} position={[cx, 0, cz]} renderOrder={-10}>
        <sphereGeometry args={[110, 32, 16]} />
      </mesh>
      <mesh position={[cx, 5, cz]} renderOrder={-9}>
        <cylinderGeometry args={[78, 78, 22, 96, 1, true]} />
        <meshBasicMaterial map={horizon} transparent side={THREE.BackSide} depthWrite={false} color={[0.55, 0.62, 0.8]} />
      </mesh>

      <mesh rotation-x={-Math.PI / 2} position={[cx, LAWN_Y, cz]} material={lawn}>
        <planeGeometry args={[data.size, data.size]} />
      </mesh>

      {/* sân hiên + sàn đá quanh hồ, bậc xuống cỏ */}
      <mesh geometry={stone.decks}><meshBasicMaterial map={terraceTexture()} vertexColors /></mesh>
      <mesh position={[deckX, LAWN_Y / 2, (room.z0 - 2 + room.z1) / 2]} material={mats.edge}><boxGeometry args={[0.04, -LAWN_Y, room.z1 - room.z0 + 2]} /></mesh>
      <mesh position={[(room.x0 - 2 + deckX) / 2, LAWN_Y / 2, tz]} material={mats.edge}><boxGeometry args={[deckX - room.x0 + 2, -LAWN_Y, 0.04]} /></mesh>

      {/* hồ bơi: mặt nước, dải gạch thành hồ phía trên mặt nước, đá thành hồ */}
      <mesh rotation-x={-Math.PI / 2} position={pc} material={water}>
        <planeGeometry args={[hx * 2, hz * 2]} />
      </mesh>
      {([
        [pool.x0, pc.z, Math.PI / 2, hz * 2], [pool.x1, pc.z, -Math.PI / 2, hz * 2],
        [pc.x, pool.z0, 0, hx * 2], [pc.x, pool.z1, Math.PI, hx * 2],
      ] as const).map(([x, z, ry, w], i) => (
        <mesh key={i} position={[x, WATER_Y / 2, z]} rotation-y={ry} material={mats.band}>
          <planeGeometry args={[w, -WATER_Y]} />
        </mesh>
      ))}
      <mesh geometry={stone.coping}><meshBasicMaterial map={travertineTexture()} vertexColors /></mesh>

      {/* cau vua, tùng, rào cây */}
      <mesh geometry={data.palm.trunks} material={mats.bark} />
      <mesh geometry={data.palm.solid} material={mats.baked} />
      <mesh geometry={data.palm.fronds} material={mats.frond} />
      <mesh geometry={data.green.solid} material={mats.baked} />
      <mesh geometry={data.green.leaves} material={mats.leaf} />
      {data.palms.filter((p) => p.lit).map((p, i) => (
        <mesh key={i} material={mats.up} position={[p.x + 0.45, LAWN_Y + 0.02, p.z + 0.3]} rotation-x={-Math.PI / 2}><circleGeometry args={[0.06, 12]} /></mesh>
      ))}

      {/* cột đèn châu Âu */}
      <mesh geometry={data.lamp.iron} material={mats.baked} />
      <mesh geometry={data.lamp.glass} material={mats.lantern} />
      {data.posts.map((l, i) => (
        <sprite key={i} material={mats.halo} position={[l.x, LAWN_Y + LANTERN_Y, l.z]} scale={[1.6, 1.6, 1]} />
      ))}
    </group>
  );
}
