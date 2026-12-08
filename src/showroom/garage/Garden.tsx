import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { DOOR_X, type Room } from "./layout";
import { canvasTex, rng } from "./textures";

/*
 * Một góc biệt thự trên sườn đồi lúc chạng vạng, nhìn qua vách kính của gara:
 *  - sân hiên lát đá vôi, hồ bơi chính hình chữ L ôm lấy gara;
 *  - các tầng nước bậc thang ốp đá đen gân sóng: hồ trên tràn thành màn nước xuống hồ chính,
 *    hố ngồi trũng giữa mặt nước có bàn lửa, bể sục sủi bọt, dãy vòi phun vồng xuống hồ,
 *    hồ cạn trên tầng hai có ghế nằm đặt trong nước, đổ màn nước xuống hồ trên;
 *  - bậc thang đá có đèn LED dưới mũi bậc, lan can kính, tay vịn inox;
 *  - tường chắn bê tông chạy chéo lên dốc, trên là hàng rào nan đen;
 *  - đồi cây bụi rậm, bạch đàn thân trắng cao, cau dầu mảnh trên đỉnh đồi;
 *  - cánh nhà bên kia hồ: kính sáng đèn, sàn đua ra, cột ốp gỗ.
 * Ánh sáng ngoài trời được "nướng" vào màu đỉnh (không dùng đèn thật) nên nhẹ cho card đồ họa;
 * nước, màn nước, vòi phun, bọt bể sục và ngọn lửa là shader chạy theo thời gian.
 */

/* ---------- ánh sáng chạng vạng nướng vào màu đỉnh ---------- */
type Up = { p: THREE.Vector3; k: number; c: THREE.Color; r: number };
const SUN = new THREE.Vector3(1, 0.15, 0.35).normalize(); // ráng chiều sau đồi
const AMB = new THREE.Color(0.12, 0.135, 0.19);
const SKY = new THREE.Color(0.24, 0.28, 0.38);
const DUSK = new THREE.Color(0.34, 0.2, 0.11);
const WARM = new THREE.Color(1.0, 0.66, 0.36);
const POOL = new THREE.Color(0.22, 0.72, 0.95);
const FIRE = new THREE.Color(1.0, 0.45, 0.15);
const HAZE = new THREE.Color(0.06, 0.078, 0.13);
const HOME = new THREE.Vector3();
const STONE = "#c4c1ba"; // đá vôi sáng: hạ bớt để sân không bị chói dưới ánh đèn hắt ra
const CONC = "#c9c5bd";

type BakeOpts = { jitter?: number; seed?: number; ao?: [number, number]; tint?: (p: THREE.Vector3, c: THREE.Color) => void; flat?: boolean };

function bake(geo: THREE.BufferGeometry, base: THREE.Color, ups: Up[], o: BakeOpts = {}) {
  const pos = geo.getAttribute("position");
  const nor = geo.getAttribute("normal");
  const col = new Float32Array(pos.count * 3);
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const near = o.flat ? [] : ups.filter((u) => bb.distanceToPoint(u.p) < u.r);
  const r = rng(o.seed ?? 7);
  const p = new THREE.Vector3(), n = new THREE.Vector3(), d = new THREE.Vector3();
  const c = new THREE.Color(), b = new THREE.Color(), light = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    if (o.flat) {
      c.copy(base);
    } else {
      n.fromBufferAttribute(nor, i);
      light.copy(AMB).add(c.copy(SKY).multiplyScalar(0.5 + 0.5 * n.y)).add(c.copy(DUSK).multiplyScalar(Math.max(0, n.dot(SUN))));
      for (const u of near) {
        d.subVectors(u.p, p);
        const dist = d.length();
        const f = Math.max(0, n.dot(d.divideScalar(dist || 1)));
        light.add(c.copy(u.c).multiplyScalar((u.k * (0.2 + 0.8 * f)) / (1 + dist * dist * 0.6)));
      }
      b.copy(base);
      o.tint?.(p, b);
      let s = 1 + (o.jitter ?? 0.06) * (r() - 0.5) * 2;
      if (o.ao) s *= 0.5 + 0.5 * THREE.MathUtils.smoothstep(p.y - o.ao[0], 0, o.ao[1]);
      c.copy(b).multiply(light).multiplyScalar(s);
      c.lerp(HAZE, THREE.MathUtils.smoothstep(Math.hypot(p.x - HOME.x, p.z - HOME.z), 28, 110) * 0.72);
    }
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return geo;
}

/** một nhóm hình cùng vật liệu, nướng màu khi thêm vào rồi gộp thành một lần vẽ */
class Bin {
  parts: THREE.BufferGeometry[] = [];
  constructor(private ups: Up[]) {}
  add(g: THREE.BufferGeometry, base: string | THREE.Color, o: BakeOpts = {}) {
    if (!g.getAttribute("uv")) worldUV(g);
    if (!g.index) g = mergeVertices(g); // khối bo góc không có chỉ số đỉnh: gộp để cùng dạng với hình khác
    this.parts.push(bake(g, typeof base === "string" ? new THREE.Color(base) : base, this.ups, o));
  }
  geo() {
    const g = this.parts.length ? mergeGeometries(this.parts) : new THREE.BufferGeometry();
    for (const p of this.parts) p.dispose();
    this.parts = [];
    return g;
  }
}

/* ---------- hình khối ---------- */
/** toạ độ ảnh theo mét thế giới, chiếu theo mặt (sàn: x,z; tường: z,y hoặc x,y) */
function worldUV(g: THREE.BufferGeometry) {
  const p = g.getAttribute("position"), n = g.getAttribute("normal");
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (ay >= ax && ay >= az) uv.set([x, z], i * 2);
    else if (ax >= az) uv.set([z, y], i * 2);
    else uv.set([x, y], i * 2);
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, seg = 0.7) {
  const w = x1 - x0, h = y1 - y0, d = z1 - z0;
  const g = new THREE.BoxGeometry(w, h, d, Math.max(1, Math.ceil(w / seg)), Math.max(1, Math.ceil(h / seg)), Math.max(1, Math.ceil(d / seg)));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return worldUV(g);
}

const rbox = (w: number, h: number, d: number, rad: number) => new RoundedBoxGeometry(w, h, d, 2, Math.min(rad, w / 2, h / 2, d / 2));
const placed = (g: THREE.BufferGeometry, m: THREE.Matrix4) => worldUV(g.applyMatrix4(m));
const at = (x: number, y: number, z: number, yaw = 0) => new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);

/** tứ giác từ 4 đỉnh (a-b-c-d theo vòng) */
function quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([a, b, c, d].flatMap((v) => [v.x, v.y, v.z]), 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.computeVertexNormals();
  return g;
}

/** ống cong thon dần (thân cây, cành) */
function tube(pts: THREE.Vector3[], r0: number, r1: number, radial: number, vScale: number) {
  const curve = new THREE.CatmullRomCurve3(pts);
  const len = curve.getLength();
  const segs = Math.max(3, Math.ceil(len / 0.5));
  const fr = curve.computeFrenetFrames(segs, false);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const P = new THREE.Vector3(), N = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, P);
    const rad = r0 + (r1 - r0) * t;
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      N.copy(fr.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(fr.binormals[i], Math.sin(a));
      pos.push(P.x + N.x * rad, P.y + N.y * rad, P.z + N.z * rad);
      nor.push(N.x, N.y, N.z);
      uv.push(j / radial, (t * len) / vScale);
    }
  }
  for (let i = 0; i < segs; i++)
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j, b = a + radial + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** chùm thẻ lá quanh một tâm, pháp tuyến hướng ra ngoài để tán lá có khối sáng tối */
function leafCards(center: THREE.Vector3, rad: [number, number, number], count: number, size: number, r: () => number, hang = false) {
  const out: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const u = r() * 2 - 1, th = r() * Math.PI * 2, k = Math.pow(r(), 0.4);
    const w = Math.sqrt(1 - u * u);
    p.set(Math.cos(th) * w * rad[0] * k, u * rad[1] * k, Math.sin(th) * w * rad[2] * k).add(center);
    const sz = size * (0.7 + r() * 0.6);
    const g = new THREE.PlaneGeometry(1, 1);
    // lá rủ: thẻ gần thẳng đứng, chỉ xoay quanh trục đứng
    if (hang) e.set((r() - 0.5) * 0.5, r() * Math.PI * 2, (r() - 0.5) * 0.4, "YXZ");
    else e.set(r() * Math.PI, r() * Math.PI, r() * Math.PI);
    m.compose(p, q.setFromEuler(e), s.set(sz, sz, sz));
    g.applyMatrix4(m);
    const nor = g.getAttribute("normal");
    n.subVectors(p, center);
    n.set(n.x / rad[0], n.y / rad[1] + 0.3, n.z / rad[2]).normalize();
    for (let v = 0; v < nor.count; v++) nor.setXYZ(v, n.x, n.y, n.z);
    out.push(g);
  }
  return out;
}

/* ---------- nhiễu (địa hình, màu cây) ---------- */
function hash2(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < 4; i++) {
    s += a * vnoise(x * f, y * f);
    f *= 2.03;
    a *= 0.5;
  }
  return s / 0.94;
}

/* ---------- ảnh vẽ bằng code ---------- */
function tiled(w: number, h: number, size: [number, number], draw: (x: CanvasRenderingContext2D, r: () => number) => void, seed: number) {
  const r = rng(seed);
  const t = canvasTex(w, h, (x) => draw(x, r));
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / size[0], 1 / size[1]);
  return t;
}
const blotches = (x: CanvasRenderingContext2D, r: () => number, W: number, H: number, n: number, rmax: number, dark: string, light: string, a: number) => {
  for (let i = 0; i < n; i++) {
    const rad = 4 + r() * rmax;
    const cx = r() * W, cy = r() * H;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
    g.addColorStop(0, `rgba(${r() < 0.5 ? dark : light},${a})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = g;
    x.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }
};
const speckle = (x: CanvasRenderingContext2D, r: () => number, W: number, H: number, n: number, rgb: string, a: number) => {
  for (let i = 0; i < n; i++) {
    x.fillStyle = `rgba(${rgb},${r() * a})`;
    x.fillRect(r() * W, r() * H, 1 + r() * 1.5, 1 + r() * 1.5);
  }
};

let TX: ReturnType<typeof makeTextures> | null = null;
const textures = () => (TX ??= makeTextures());
function makeTextures() {
  // bê tông trát mịn màu be xám (tường chắn, bồn cây)
  const concrete = tiled(512, 512, [4, 4], (x, r) => {
    x.fillStyle = "#cdc7bd";
    x.fillRect(0, 0, 512, 512);
    blotches(x, r, 512, 512, 900, 60, "120,112,100", "240,236,228", 0.06);
    speckle(x, r, 512, 512, 9000, "60,55,50", 0.25);
    speckle(x, r, 512, 512, 4000, "255,255,255", 0.2);
    x.fillStyle = "rgba(80,74,66,0.10)";
    for (let y = 0; y < 512; y += 128) x.fillRect(0, y, 512, 1);
  }, 101);
  // đá đen gân sóng ngang (mặt các tầng nước)
  const ribbed = tiled(512, 512, [1.6, 1.6], (x, r) => {
    x.fillStyle = "#2a2b2e";
    x.fillRect(0, 0, 512, 512);
    const tau = (Math.PI * 2) / 512;
    for (let y = 0; y < 512; y += 6) {
      const p1 = r() * 6.28, p2 = r() * 6.28, k1 = 1 + Math.floor(r() * 3), k2 = 4 + Math.floor(r() * 4);
      const path = (dy: number) => {
        x.beginPath();
        for (let px = 0; px <= 512; px += 8) {
          const py = y + dy + Math.sin(px * tau * k1 + p1) * 2.6 + Math.sin(px * tau * k2 + p2) * 0.9;
          if (px === 0) x.moveTo(px, py);
          else x.lineTo(px, py);
        }
        x.stroke();
      };
      x.lineWidth = 2.2;
      x.strokeStyle = `rgba(255,255,255,${0.07 + r() * 0.06})`;
      path(0);
      x.strokeStyle = "rgba(0,0,0,0.45)";
      path(2.4);
    }
    speckle(x, r, 512, 512, 5000, "200,200,205", 0.12);
  }, 103);
  // đá vôi khổ lớn 1.2 × 0.6 m (sân hiên, sàn các tầng)
  const paver = tiled(1024, 512, [2.4, 1.2], (x, r) => {
    for (let row = 0; row < 2; row++)
      for (let col = -1; col < 2; col++) {
        const ox = col * 512 + (row % 2) * 256, oy = row * 256;
        const v = 205 + r() * 16;
        x.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
        x.fillRect(ox, oy, 512, 256);
      }
    blotches(x, r, 1024, 512, 500, 40, "150,140,125", "250,248,240", 0.07);
    speckle(x, r, 1024, 512, 14000, "90,82,72", 0.22);
    x.fillStyle = "rgba(70,62,54,0.6)";
    for (let row = 0; row < 2; row++) {
      x.fillRect(0, row * 256, 1024, 2);
      for (let col = 0; col < 3; col++) x.fillRect(col * 512 + (row % 2) * 256, row * 256, 2, 256);
    }
  }, 107);
  // đá xám than viền hồ, bậc đá trong nước
  const coping = tiled(512, 512, [2, 2], (x, r) => {
    for (let row = 0; row < 4; row++)
      for (let col = 0; col < 2; col++) {
        const v = 58 + r() * 10;
        x.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
        x.fillRect(col * 256, row * 128, 256, 128);
      }
    speckle(x, r, 512, 512, 12000, "200,200,200", 0.18);
    speckle(x, r, 512, 512, 6000, "0,0,0", 0.4);
    x.fillStyle = "rgba(15,15,16,0.8)";
    for (let row = 0; row < 4; row++) x.fillRect(0, row * 128, 512, 2);
    for (let col = 0; col < 2; col++) x.fillRect(col * 256, 0, 2, 512);
  }, 109);
  // gỗ teak (sàn gỗ, khung ghế, ốp cột nhà)
  const wood = tiled(512, 512, [2, 2], (x, r) => {
    const bh = 512 / 14;
    for (let b = 0; b < 14; b++) {
      let px = -r() * 300;
      while (px < 512) {
        const len = 220 + r() * 260;
        const v = r();
        x.fillStyle = `rgb(${130 + v * 40},${95 + v * 30},${66 + v * 20})`;
        x.fillRect(px, b * bh, len, bh);
        for (let g = 0; g < 7; g++) {
          x.strokeStyle = `rgba(${r() < 0.5 ? "70,45,25" : "190,150,110"},${0.15 + r() * 0.2})`;
          x.lineWidth = 1;
          x.beginPath();
          const gy = b * bh + r() * bh;
          x.moveTo(px, gy);
          x.bezierCurveTo(px + len * 0.3, gy + (r() - 0.5) * 6, px + len * 0.6, gy + (r() - 0.5) * 6, px + len, gy + (r() - 0.5) * 4);
          x.stroke();
        }
        x.fillStyle = "rgba(30,20,12,0.55)";
        x.fillRect(px, b * bh, 2, bh);
        px += len;
      }
      x.fillStyle = "rgba(25,16,10,0.7)";
      x.fillRect(0, b * bh, 512, 2);
    }
  }, 113);
  // vải bọc nệm ngoài trời
  const fabric = tiled(256, 256, [0.5, 0.5], (x, r) => {
    x.fillStyle = "#ece9e2";
    x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 256; i += 2) {
      x.fillStyle = `rgba(0,0,0,${0.03 + r() * 0.03})`;
      x.fillRect(i, 0, 1, 256);
      x.fillRect(0, i, 256, 1);
    }
    speckle(x, r, 256, 256, 2000, "0,0,0", 0.08);
  }, 127);
  // thảm cây bụi phủ đồi
  const scrub = tiled(1024, 1024, [7, 7], (x, r) => {
    x.fillStyle = "#3d4a2e";
    x.fillRect(0, 0, 1024, 1024);
    blotches(x, r, 1024, 1024, 260, 90, "95,82,58", "28,40,22", 0.35);
    for (let i = 0; i < 42000; i++) {
      const a = r() * 6.28;
      x.fillStyle = `hsla(${70 + r() * 50},${20 + r() * 30}%,${18 + r() * 40}%,0.75)`;
      x.save();
      x.translate(r() * 1024, r() * 1024);
      x.rotate(a);
      x.fillRect(-3, -1, 6 + r() * 4, 2);
      x.restore();
    }
  }, 131);
  // vỏ bạch đàn: trắng kem, mảng vỏ bong màu nâu vàng và xám xanh
  const eucBark = tiled(256, 512, [1, 1], (x, r) => {
    x.fillStyle = "#ddd7c9";
    x.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 140; i++) {
      x.fillStyle = `rgba(${r() < 0.5 ? "170,140,100" : "140,150,140"},${0.25 + r() * 0.35})`;
      x.beginPath();
      x.ellipse(r() * 256, r() * 512, 6 + r() * 22, 20 + r() * 70, (r() - 0.5) * 0.3, 0, Math.PI * 2);
      x.fill();
    }
    for (let i = 0; i < 300; i++) {
      x.fillStyle = `rgba(90,80,70,${r() * 0.2})`;
      x.fillRect(r() * 256, r() * 512, 1, 10 + r() * 50);
    }
  }, 137);
  // thân cau: xám, ngấn vòng
  const palmBark = tiled(128, 256, [1, 1], (x, r) => {
    x.fillStyle = "#a8a39a";
    x.fillRect(0, 0, 128, 256);
    for (let i = 0; i < 200; i++) {
      x.fillStyle = `rgba(${r() < 0.5 ? "80,76,70" : "210,206,196"},${0.08 + r() * 0.12})`;
      x.fillRect(r() * 128, r() * 256, 1 + r() * 2, 8 + r() * 40);
    }
    for (let k = 0; k < 8; k++) {
      x.fillStyle = "rgba(60,56,50,0.55)";
      x.fillRect(0, k * 32 + r() * 4, 128, 3);
    }
  }, 139);
  const leaves = (seed: number, n: number, draw: (x: CanvasRenderingContext2D, r: () => number) => void) => {
    const r = rng(seed);
    return canvasTex(256, 256, (x) => {
      x.clearRect(0, 0, 256, 256);
      for (let i = 0; i < n; i++) draw(x, r);
    });
  };
  const blade = (x: CanvasRenderingContext2D, r: () => number, hue: [number, number], sat: [number, number], lum: [number, number], len: [number, number], wid: [number, number], ang: () => number) => {
    const a = r() * 6.28, d = Math.sqrt(r()) * 108;
    x.save();
    x.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d);
    x.rotate(ang());
    x.fillStyle = `hsl(${hue[0] + r() * (hue[1] - hue[0])},${sat[0] + r() * (sat[1] - sat[0])}%,${lum[0] + r() * (lum[1] - lum[0])}%)`;
    x.beginPath();
    x.ellipse(0, 0, len[0] + r() * (len[1] - len[0]), wid[0] + r() * (wid[1] - wid[0]), 0, 0, Math.PI * 2);
    x.fill();
    x.restore();
  };
  const shrubLeaf = leaves(141, 520, (x, r) => blade(x, r, [85, 125], [25, 45], [28, 62], [4, 8], [2, 3.4], () => r() * 6.28));
  const eucLeaf = leaves(143, 170, (x, r) => blade(x, r, [85, 110], [12, 26], [50, 78], [11, 19], [1.8, 3], () => Math.PI / 2 + (r() - 0.5) * 0.7));
  const oliveLeaf = leaves(147, 420, (x, r) => blade(x, r, [70, 95], [8, 20], [55, 85], [5, 9], [1.1, 1.7], () => r() * 6.28));
  const grass = (() => {
    const r = rng(149);
    return canvasTex(128, 256, (x) => {
      x.clearRect(0, 0, 128, 256);
      x.lineCap = "round";
      for (let i = 0; i < 90; i++) {
        const bx = 64 + (r() - 0.5) * 70, h = 120 + r() * 130, lean = (r() - 0.5) * 70;
        x.strokeStyle = `hsl(${60 + r() * 40},${25 + r() * 25}%,${38 + r() * 40}%)`;
        x.lineWidth = 1.5 + r() * 1.5;
        x.beginPath();
        x.moveTo(bx, 256);
        x.quadraticCurveTo(bx + lean * 0.3, 256 - h * 0.6, bx + lean, 256 - h);
        x.stroke();
      }
    });
  })();
  const frond = (() => {
    const r = rng(151);
    return canvasTex(128, 256, (x) => {
      x.clearRect(0, 0, 128, 256);
      x.lineCap = "round";
      for (let y = 250; y > 6; y -= 4) {
        for (const s of [-1, 1]) {
          const len = 58 * (0.82 + r() * 0.18);
          x.strokeStyle = `hsl(${78 + r() * 25},${22 + r() * 20}%,${50 + r() * 30}%)`;
          x.lineWidth = 2 + r();
          x.beginPath();
          x.moveTo(64, y);
          x.quadraticCurveTo(64 + s * len * 0.55, y - len * 0.5, 64 + s * len, y - len * 0.1 + r() * 8);
          x.stroke();
        }
      }
      x.strokeStyle = "hsl(60,25%,62%)";
      x.lineWidth = 3;
      x.beginPath(); x.moveTo(64, 256); x.lineTo(64, 0); x.stroke();
    });
  })();
  return { concrete, ribbed, paver, coping, wood, fabric, scrub, eucBark, palmBark, shrubLeaf, eucLeaf, oliveLeaf, grass, frond };
}

/* ---------- shader: trời, nước, màn nước, bọt, vòi phun, lửa ---------- */
const TIME = { value: 0 };
const NOISE_GLSL = `
  float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
  float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a * vn(p); p *= 2.03; a *= 0.5; } return s; }`;
const SKY_GLSL = `
  uniform vec3 sun;
  vec3 skyCol(vec3 d){
    float h = max(d.y, 0.0);
    vec3 c = mix(vec3(0.13, 0.16, 0.29), vec3(0.05, 0.095, 0.22), smoothstep(0.0, 0.25, h));
    c = mix(c, vec3(0.012, 0.028, 0.08), smoothstep(0.25, 0.9, h));
    float sa = max(0.0, dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), sun));
    c += vec3(1.0, 0.45, 0.18) * pow(sa, 6.0) * exp(-h * 8.0) * 0.9;
    c += vec3(0.45, 0.25, 0.12) * pow(sa, 2.5) * exp(-h * 5.0) * 0.35;
    return c;
  }`;
const sunU = () => ({ value: new THREE.Vector3(SUN.x, 0, SUN.z).normalize() });
const worldVert = `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const uvVert = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: { sun: sunU() },
  vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    varying vec3 vDir;
    ${SKY_GLSL}
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main(){
      vec3 d = normalize(vDir);
      vec3 c = skyCol(d);
      vec2 g = vec2(atan(d.z, d.x) * 120.0, d.y * 240.0);
      c += vec3(step(0.9965, hash(floor(g))) * smoothstep(0.3, 0.75, d.y)) * 0.8;
      if (d.y < 0.0) c = vec3(0.04, 0.05, 0.07);
      gl_FragColor = vec4(c, 1.0);
    }`,
});

type PoolSpec = { x0: number; x1: number; z0: number; z1: number; y: number; depth: number; lamps: THREE.Vector3[]; open?: [boolean, boolean, boolean, boolean]; foam?: number; wave?: number };

/*
 * Mặt nước: pháp tuyến từ các con sóng nhỏ trôi; phản chiếu trời và bóng đồi (Fresnel); khúc xạ tia nhìn
 * xuống nước, tìm điểm chạm đáy / thành hồ để tô gạch mosaic, vân sáng, đèn âm thành hồ; nước sâu thì
 * xanh đậm dần. Bể sục thêm bọt trắng cuộn.
 */
function waterMat(s: PoolSpec) {
  const c = new THREE.Vector3((s.x0 + s.x1) / 2, s.y, (s.z0 + s.z1) / 2);
  // đèn âm thành hồ: toạ độ so với tâm mặt nước
  const lamps = Array.from({ length: 8 }, (_, i) => (s.lamps[i] ? s.lamps[i].clone().sub(c) : new THREE.Vector3()));
  const o = s.open ?? [false, false, false, false];
  return new THREE.ShaderMaterial({
    uniforms: {
      time: TIME, sun: sunU(),
      hs: { value: new THREE.Vector2((s.x1 - s.x0) / 2, (s.z1 - s.z0) / 2) },
      center: { value: c },
      depth: { value: s.depth },
      openS: { value: new THREE.Vector4(+o[0], +o[1], +o[2], +o[3]) },
      lamps: { value: lamps }, nLamps: { value: s.lamps.length },
      foam: { value: s.foam ?? 0 }, wave: { value: s.wave ?? 1 },
    },
    vertexShader: worldVert,
    fragmentShader: `
      uniform float time; uniform vec2 hs; uniform vec3 center; uniform float depth; uniform vec4 openS;
      uniform vec3 lamps[8]; uniform int nLamps; uniform float foam; uniform float wave;
      varying vec3 vW;
      ${SKY_GLSL}
      ${NOISE_GLSL}
      vec2 wv(vec2 p, vec2 d, float f, float a, float s){ return d * cos(dot(p, d) * f + time * s) * f * a; }
      vec2 slope(vec2 p){
        vec2 g = vec2(0.0);
        g += wv(p, normalize(vec2(1.0, 0.3)), 2.1, 0.016, 1.3);
        g += wv(p, normalize(vec2(-0.4, 1.0)), 3.3, 0.010, 1.7);
        g += wv(p, normalize(vec2(0.7, -0.8)), 5.9, 0.0055, 2.3);
        g += wv(p, normalize(vec2(-1.0, -0.2)), 9.7, 0.003, 3.1);
        g += wv(p, normalize(vec2(0.2, 1.0)), 15.0, 0.0017, 4.0);
        g += wv(p, normalize(vec2(0.9, 0.9)), 23.0, 0.001, 5.2);
        return g * wave;
      }
      float caustic(vec2 p){
        float c = 0.0;
        for (int i = 0; i < 3; i++) {
          float fi = float(i);
          vec2 q = p * (1.7 + fi * 0.9) + vec2(time * (0.3 + fi * 0.1), -time * (0.2 + fi * 0.13));
          c += pow(1.0 - abs(sin(q.x + sin(q.y * 1.3 + fi))) * abs(sin(q.y + sin(q.x * 1.1 - fi))), 6.0);
        }
        return c / 3.0;
      }
      vec3 tiles(vec2 p){
        vec2 g = abs(fract(p / 0.05) - 0.5);
        float grout = smoothstep(0.42, 0.5, max(g.x, g.y));
        float n = h21(floor(p / 0.05));
        vec3 base = mix(vec3(0.6, 0.84, 0.88), vec3(0.4, 0.68, 0.78), n);
        return mix(base, vec3(0.8, 0.84, 0.82), grout);
      }
      float wallT(float s, float t, float h, float openNeg, float openPos){
        if (abs(t) < 1e-4) return 1e5;
        if (t > 0.0) return openPos > 0.5 ? 1e5 : (h - s) / t;
        return openNeg > 0.5 ? 1e5 : (-h - s) / t;
      }
      void main(){
        vec2 lp = vW.xz - center.xz;
        vec2 g = slope(lp);
        if (foam > 0.0) g += (vec2(vn(lp * 5.0 + time * 2.2), vn(lp * 5.0 - time * 2.6 + 7.0)) - 0.5) * 0.5 * foam;
        vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 V = normalize(vW - cameraPosition);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(-V, N), 0.0), 5.0);
        vec3 R = reflect(V, N);
        R.y = abs(R.y);
        // phần dưới là bóng đồi, tường và cây soi xuống nước, phía trên là trời
        vec3 refl = mix(vec3(0.02, 0.032, 0.03), skyCol(R), smoothstep(0.2, 0.5, R.y));
        vec3 T = refract(V, N, 0.75);
        vec3 S = vec3(lp.x, 0.0, lp.y);
        float tF = depth / max(-T.y, 0.02);
        float tX = wallT(S.x, T.x, hs.x, openS.x, openS.y);
        float tZ = wallT(S.z, T.z, hs.y, openS.z, openS.w);
        float t = min(tF, min(tX, tZ));
        vec3 H = S + T * t;
        float wall = t < tF ? 1.0 : 0.0;
        vec2 tc = wall > 0.5 ? (tX < tZ ? vec2(H.z, H.y) : vec2(H.x, H.y)) : H.xz;
        vec3 bottom = tiles(tc) * (1.0 - wall * 0.2);
        float lk = 0.0, glow = 0.0;
        for (int i = 0; i < 8; i++) {
          if (i >= nLamps) break;
          float d = distance(H, lamps[i]);
          lk += 1.0 / (1.0 + d * d * 1.4);
          glow += smoothstep(0.13, 0.04, d) * wall;
        }
        vec3 lit = bottom * (0.12 + 0.9 * lk) * vec3(0.55, 0.9, 1.0);
        lit += vec3(0.5, 0.85, 0.9) * caustic(H.xz + H.y) * 0.18 * (0.3 + lk) * (1.0 - wall * 0.6);
        lit += vec3(0.8, 1.0, 1.0) * glow * 2.2;
        lit *= exp(-t * vec3(1.1, 0.32, 0.22));
        vec3 c = mix(lit, refl, fres);
        c += vec3(1.0, 0.55, 0.25) * pow(max(dot(R, normalize(sun + vec3(0.0, 0.1, 0.0))), 0.0), 160.0) * 0.8;
        if (foam > 0.0) {
          float f = fbm(lp * 2.6 + vec2(time * 0.7, -time * 0.55)) * 0.6 + fbm(lp * 7.0 - time * 1.6) * 0.5;
          float b = smoothstep(0.55, 0.85, f);
          c = mix(c, vec3(0.62, 0.8, 0.86) * (0.35 + 0.5 * lk), b * foam);
        }
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
}

/** màn nước tràn: vệt nước sáng trôi xuống, trong suốt một phần để thấy đá đen phía sau */
const sheetMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide,
  uniforms: { time: TIME },
  vertexShader: uvVert,
  fragmentShader: `
    uniform float time; varying vec2 vUv;
    ${NOISE_GLSL}
    void main(){
      float s = vn(vec2(vUv.x * 14.0, vUv.y * 2.4 - time * 2.4)) * 0.6 + vn(vec2(vUv.x * 42.0, vUv.y * 6.0 - time * 3.8)) * 0.4;
      float k = smoothstep(0.42, 0.85, s);
      vec3 c = mix(vec3(0.06, 0.2, 0.24), vec3(0.75, 0.92, 0.98), k * 0.75 + vUv.y * 0.18);
      float a = (0.45 + 0.45 * k) * smoothstep(0.0, 0.05, vUv.y);
      gl_FragColor = vec4(c * 0.85, a);
    }`,
});
/** bọt trắng nơi màn nước và vòi phun rơi xuống mặt hồ */
const foamMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { time: TIME },
  vertexShader: uvVert,
  fragmentShader: `
    uniform float time; varying vec2 vUv;
    ${NOISE_GLSL}
    void main(){
      float f = vn(vec2(vUv.x * 6.0, vUv.y * 4.0 - time * 1.3)) * 0.6 + vn(vec2(vUv.x * 17.0 + time, vUv.y * 9.0 + time * 2.0)) * 0.4;
      float a = smoothstep(0.38, 0.8, f) * pow(1.0 - vUv.y, 1.6) * 0.85;
      gl_FragColor = vec4(vec3(0.72, 0.88, 0.94) * 0.75, a);
    }`,
});
/** tia nước của vòi phun: giọt sáng chạy dọc theo đường vồng */
const jetMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { time: TIME },
  vertexShader: uvVert,
  fragmentShader: `
    uniform float time; varying vec2 vUv;
    ${NOISE_GLSL}
    void main(){
      float s = vn(vec2(vUv.x * 22.0 - time * 9.0, vUv.y * 3.0));
      float a = (0.3 + 0.55 * smoothstep(0.35, 0.8, s)) * smoothstep(0.0, 0.06, vUv.x);
      gl_FragColor = vec4(vec3(0.75, 0.92, 1.0) * 0.9, a);
    }`,
});
/** ngọn lửa bàn lửa: dải sáng cam vàng uốn lượn, cộng sáng để có quầng */
const flameMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: { time: TIME },
  vertexShader: uvVert,
  fragmentShader: `
    uniform float time; varying vec2 vUv;
    ${NOISE_GLSL}
    void main(){
      float n = vn(vec2(vUv.x * 9.0, vUv.y * 3.0 - time * 3.2)) - 0.5;
      float m = vn(vec2(vUv.x * 23.0, vUv.y * 5.0 - time * 5.0)) - 0.5;
      float tongues = 0.55 + 0.45 * sin(vUv.x * 40.0 + n * 6.0);
      float h = smoothstep(1.0, 0.0, vUv.y + n * 0.35 + m * 0.2 + (1.0 - tongues) * 0.4);
      float edge = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
      float k = h * edge;
      vec3 c = mix(vec3(2.6, 0.7, 0.12), vec3(3.4, 2.2, 0.8), smoothstep(0.3, 1.0, k)) * k;
      gl_FragColor = vec4(c, k);
    }`,
});

/* ---------- cây ---------- */
type Bins = Record<"concrete" | "ribbed" | "paver" | "coping" | "wood" | "fabric" | "plain" | "terrain" | "eucBark" | "palmBark" | "shrub" | "euc" | "olive" | "grass" | "frond" | "glow", Bin>;

/** bạch đàn: thân trắng cao hơi uốn, 2-4 cành chĩa lên ở phần trên, tán thưa lá rủ */
function eucalyptus(B: Bins, x: number, y: number, z: number, H: number, seed: number, arch = 0) {
  const r = rng(seed);
  const lean = new THREE.Vector3(r() - 0.5, 0, r() - 0.5).normalize();
  if (arch) lean.set(-0.9, 0, 0.45).normalize();
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const bend = arch ? arch * Math.pow(t, 1.6) : 0.06 * H * t * t + Math.sin(t * 5 + seed) * 0.25;
    pts.push(new THREE.Vector3(x + lean.x * bend, y + H * t * (arch ? 1 - 0.25 * t : 1), z + lean.z * bend));
  }
  const r0 = 0.2 + H * 0.014;
  B.eucBark.add(tube(pts, r0, r0 * 0.35, 9, 2), "#e2ded4", { seed, jitter: 0.04, ao: [y, 2.5] });
  const curve = new THREE.CatmullRomCurve3(pts);
  const limbs = 2 + Math.floor(r() * 3);
  const crowns: THREE.Vector3[] = [pts[6].clone()];
  for (let l = 0; l < limbs; l++) {
    const t = 0.55 + r() * 0.3;
    const p0 = curve.getPointAt(t);
    const a = r() * Math.PI * 2;
    const L = H * (0.18 + r() * 0.15);
    const p2 = p0.clone().add(new THREE.Vector3(Math.cos(a) * L * 0.75, L * 0.8, Math.sin(a) * L * 0.75));
    const p1 = p0.clone().lerp(p2, 0.5).add(new THREE.Vector3(0, -L * 0.08, 0));
    B.eucBark.add(tube([p0, p1, p2], r0 * 0.45 * (1 - t * 0.5), r0 * 0.15, 6, 2), "#ddd8cc", { seed: seed + l });
    crowns.push(p2);
  }
  // thêm vài chùm lá dọc thân phía trên để tán không bị lộ cành trơ
  for (let k = 0; k < 2; k++) crowns.push(curve.getPointAt(0.72 + k * 0.12).add(new THREE.Vector3((r() - 0.5) * 2, 0, (r() - 0.5) * 2)));
  for (const [i, c] of crowns.entries()) {
    const rad: [number, number, number] = [1.9 + H * 0.07, 1.4 + H * 0.05, 1.9 + H * 0.07];
    for (const g of leafCards(c, rad, 70, 1.5 + H * 0.03, r, true)) B.euc.add(g, i % 2 ? "#b6c3a4" : "#a9b898", { seed: seed * 7 + i, jitter: 0.3 });
  }
}

/** ô liu trong bồn: thân xoắn thấp, tán lá bạc nhỏ */
function olive(B: Bins, x: number, y: number, z: number, s: number, seed: number) {
  const r = rng(Math.abs(seed) + 1);
  const top = new THREE.Vector3(x + (r() - 0.5) * 0.4, y + 1.4 * s, z + (r() - 0.5) * 0.4);
  B.plain.add(tube([new THREE.Vector3(x, y, z), new THREE.Vector3(x + 0.12, y + 0.5 * s, z - 0.08), top], 0.09 * s, 0.05 * s, 7, 1), "#5d5448", { seed });
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + r();
    const p = top.clone().add(new THREE.Vector3(Math.cos(a) * 0.5 * s, (0.5 + r() * 0.5) * s, Math.sin(a) * 0.5 * s));
    B.plain.add(tube([top, top.clone().lerp(p, 0.5).add(new THREE.Vector3(0, 0.05, 0)), p], 0.045 * s, 0.02 * s, 5, 1), "#5d5448", { seed: seed + k });
    for (const g of leafCards(p, [0.75 * s, 0.55 * s, 0.75 * s], 40, 0.5 * s, r)) B.olive.add(g, "#a3a896", { seed: seed * 3 + k, jitter: 0.3 });
  }
}

/** cau dầu (cau quạt) mảnh, cao trên đỉnh đồi */
function fanPalm(B: Bins, x: number, y: number, z: number, H: number, seed: number) {
  const r = rng(seed);
  const top = new THREE.Vector3(x + (r() - 0.5) * 1.5, y + H, z + (r() - 0.5) * 1.5);
  B.palmBark.add(tube([new THREE.Vector3(x, y, z), new THREE.Vector3(x, y + H * 0.5, z).lerp(top, 0.3), top], 0.3, 0.17, 7, 1.6), "#8d8a84", { seed });
  // váy lá khô quanh ngọn
  for (const g of leafCards(top.clone().add(new THREE.Vector3(0, -0.9, 0)), [0.5, 0.8, 0.5], 14, 0.9, r, true)) B.frond.add(g, "#6b5a40", { seed, jitter: 0.2 });
  for (let i = 0; i < 16; i++) {
    const az = i * 2.39996;
    const e0 = THREE.MathUtils.lerp(1.0, -0.4, i / 15);
    B.frond.add(frond(top, az, e0, 1.8 + r() * 0.4, 0.55, 0.35), i > 12 ? "#7f7d4a" : "#6f8a48", { seed: seed + i, jitter: 0.15 });
  }
}

function frond(base: THREE.Vector3, az: number, e0: number, L: number, W: number, droop: number) {
  const seg = 8;
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  const dir = new THREE.Vector3(Math.sin(az), 0, Math.cos(az));
  const side = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
  const n = new THREE.Vector3(0, 0.75, 0).addScaledVector(dir, 0.35).normalize();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, s = L * t;
    const cx = base.x + dir.x * s * Math.cos(e0), cy = base.y + s * Math.sin(e0) - (droop * s * s) / L, cz = base.z + dir.z * s * Math.cos(e0);
    const w = W * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.08 + 0.04)), 0.6);
    for (const k of [-1, 0, 1]) {
      pos.push(cx + side.x * w * k, cy - (k ? w * 0.45 : 0), cz + side.z * w * k);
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

/** khóm cỏ trang trí: các thẻ cỏ dựng đứng xoay quanh trục */
function grassClump(B: Bins, x: number, y: number, z: number, rad: number, h: number, n: number, r: () => number, col = "#b4b88c") {
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * rad;
    const hh = h * (0.75 + r() * 0.5);
    const g = new THREE.PlaneGeometry(0.5 + r() * 0.3, hh);
    g.translate(0, hh / 2 - 0.02, 0);
    g.applyMatrix4(at(x + Math.cos(a) * d, y, z + Math.sin(a) * d, r() * Math.PI));
    const nor = g.getAttribute("normal");
    for (let v = 0; v < nor.count; v++) nor.setXYZ(v, Math.cos(a) * 0.5, 0.85, Math.sin(a) * 0.5);
    B.grass.add(g, col, { seed: i, jitter: 0.25 });
  }
}

function shrub(B: Bins, x: number, y: number, z: number, rad: number, r: () => number) {
  const cols = ["#7d955c", "#6c8a52", "#8f9a66", "#5f7d4c", "#94a07c"];
  const c = cols[Math.floor(r() * cols.length)];
  for (const g of leafCards(new THREE.Vector3(x, y + rad * 0.55, z), [rad, rad * 0.75, rad], Math.round(14 + rad * 16), 0.75 + rad * 0.25, r))
    B.shrub.add(g, c, { seed: Math.floor(r() * 1e5), jitter: 0.3 });
}

/* ---------- nội thất ngoài trời ---------- */
/** ghế nằm: khung, nệm ngồi, lưng nghiêng ở đầu +x (đặt bằng ma trận m) */
function lounger(B: Bins, m: THREE.Matrix4, frame: "teak" | "white" | "dark", cushion: string, pillow?: string) {
  const fb = frame === "teak" ? B.wood : B.plain;
  const fc = frame === "teak" ? "#a07a58" : frame === "white" ? "#e8e8e4" : "#2a2b2d";
  fb.add(placed(rbox(1.95, 0.07, 0.72, 0.02).translate(0, 0.27, 0), m), fc);
  for (const [lx, lz] of [[-0.88, -0.3], [-0.88, 0.3], [0.88, -0.3], [0.88, 0.3]]) fb.add(placed(new THREE.BoxGeometry(0.05, 0.25, 0.05).translate(lx, 0.12, lz), m), fc);
  B.fabric.add(placed(rbox(1.32, 0.1, 0.66, 0.04).translate(-0.3, 0.355, 0), m), cushion);
  B.fabric.add(placed(rbox(0.66, 0.1, 0.66, 0.04).rotateZ(0.85).translate(0.6, 0.58, 0), m), cushion);
  if (pillow) B.fabric.add(placed(rbox(0.16, 0.24, 0.44, 0.07).rotateZ(0.85).translate(0.42, 0.6, 0), m), pillow);
}

/** sofa ngoài trời: đế gỗ, nệm trắng, gối xanh; ngồi nhìn về +z cục bộ */
function sofa(B: Bins, m: THREE.Matrix4, len: number) {
  B.wood.add(placed(rbox(len + 0.24, 0.28, 0.92, 0.03).translate(0, 0.17, 0), m), "#9a7352");
  const n = Math.max(1, Math.round(len / 0.8)), w = len / n;
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + w * (i + 0.5);
    B.fabric.add(placed(rbox(w - 0.02, 0.17, 0.8, 0.06).translate(x, 0.39, 0.05), m), "#ebe8e1");
    B.fabric.add(placed(rbox(w - 0.02, 0.5, 0.18, 0.07).rotateX(-0.16).translate(x, 0.7, -0.34), m), "#e6e3db");
  }
  for (const s of [-1, 1]) {
    B.wood.add(placed(rbox(0.12, 0.6, 0.92, 0.03).translate(s * (len / 2 + 0.06), 0.3, 0), m), "#9a7352");
    B.fabric.add(placed(rbox(0.44, 0.4, 0.14, 0.07).rotateX(-0.25).rotateY(s * 0.2).translate(s * (len / 2 - 0.3), 0.68, -0.18), m), "#3e6ea6");
  }
}

/* ---------- dựng cả khu vườn ---------- */
function buildGarden(room: Room) {
  const X = room.x1, XL = room.x0, Z0 = room.z0, Z1 = room.z1;
  HOME.set((XL + X) / 2, 0, (Z0 + Z1) / 2);
  const PX0 = X + 3.2; // mép hồ chính phía nhà
  const PX1 = X + 8.2; // mặt đá đen tầng 1
  const TX2 = X + 13; // mặt đá đen tầng 2
  const WX = X + 19.5; // tường chắn bê tông
  const T1 = 0.85, T2 = 2.0;
  const ZA = Z0 - 12, ZB = Z1 + 19; // hai đầu khu vườn (tường chắn phía trước ở ZB)
  const FZ0 = Z1 + 3.2, FZ1 = Z1 + 8.2, FX0 = XL + 2; // nhánh hồ chạy trước mặt tiền
  const Zm = (Z0 + Z1) / 2; // giữa khung kính bên phải: chỗ đặt các tầng nước
  const zs = Zm - 8; // chân cầu thang dài men tường
  const STEPS = 25, RISE = 0.17, RUN = 0.31;
  const zEnd = zs + STEPS * RUN;
  const FW = 3.5; // chiều cao tường chắn phía trước
  const wallTop = (z: number) => Math.max(3.2, Math.min(3.2 + (z - zs) * 0.55, 9.5, FW + (ZB - z) * 0.55));
  const WZ0 = FZ1 + 2.8, WZ1 = ZB - 0.4, WX0 = XL - 6, WX1 = X - 4.5; // cánh nhà bên kia hồ
  const r = rng(91);

  const ups: Up[] = [];
  const up = (x: number, y: number, z: number, k: number, c = WARM, rad = 9) => ups.push({ p: new THREE.Vector3(x, y, z), k, c, r: rad });

  /* --- đèn (nướng sẵn) --- */
  for (let z = Z0 + 1; z < Z1; z += 3) up(X + 0.4, 1.4, z, 1.3); // ánh đèn gara hắt ra qua kính
  for (let x = XL + 1; x < X; x += 3) up(x, 1.4, Z1 + 0.4, 1.3);
  const lampsR: THREE.Vector3[] = [], lampsF: THREE.Vector3[] = [];
  for (let i = 0; i < 8; i++) {
    const z = Z0 - 6 + i * ((FZ0 - 1 - (Z0 - 6)) / 7);
    lampsR.push(new THREE.Vector3(PX0, -0.45, z));
    up(PX0 + 0.4, -0.05, z, 0.7, POOL, 5);
    up(PX1 - 0.3, -0.05, z, 1.2, POOL, 5);
  }
  for (let i = 0; i < 6; i++) {
    const x = FX0 + 2 + i * ((PX0 - 1 - FX0 - 2) / 5);
    lampsF.push(new THREE.Vector3(x, -0.45, FZ0));
    up(x, -0.05, FZ0 + 0.4, 0.7, POOL, 5);
  }
  const U = { x0: PX1, x1: TX2, z0: Zm - 7, z1: Zm + 1.4, y: 0.78 }; // hồ trên tầng 1
  const S = { x0: PX1, x1: TX2 - 0.4, z0: Zm + 1.8, z1: Zm + 5.4, y: 0.8 }; // bể sục
  const SS = { x0: TX2, x1: X + 16.5, z0: Zm - 6.6, z1: Zm - 3.4, y: 1.95 }; // hồ cạn tầng 2
  const L = { x0: PX1 + 0.7, x1: TX2 - 0.7, z0: Zm - 2.8, z1: Zm + 0.8 }; // hố ngồi trũng
  const LC = new THREE.Vector3((L.x0 + L.x1) / 2, 0.38, (L.z0 + L.z1) / 2);
  for (const z of [U.z0 + 1.5, U.z1 - 1.2]) up(TX2 - 0.3, U.y, z, 1.0, POOL, 4);
  up(S.x1 - 0.3, S.y, (S.z0 + S.z1) / 2, 1.2, POOL, 4);
  up(LC.x, 0.75, LC.z, 2.6, FIRE, 6);
  for (let i = 1; i < STEPS; i += 2) up(X + 18.75, T2 + RISE * i + 0.05, zs + i * RUN - 0.1, 0.35, WARM, 3);
  const sconcesR: number[] = [];
  for (let z = ZA + 2; z < ZB - 1; z += 4.5) if (z < zs - 0.5 || z > zEnd + 2) sconcesR.push(z);
  for (const z of sconcesR) up(WX - 0.3, T2 + 1.75, z, 1.1, WARM, 5);
  const sconcesF: number[] = [];
  for (let x = WX1 + 1.5; x < PX1; x += 4.5) sconcesF.push(x);
  for (const x of sconcesF) up(x, 1.75, ZB - 0.3, 1.1, WARM, 5);
  for (let x = WX0 + 1.5; x < WX1 - 1.6; x += 3) {
    up(x, 2.7, WZ0 + 1.6, 1.0, WARM, 10);
    up(x, 6.0, WZ0 + 2.8, 0.85, WARM, 9);
  }

  /* --- chậu cây ô liu (đèn rọi gốc) --- */
  const planters: { x: number; z: number; y: number; w: number; d: number; tree: "olive" | "grass" | "shrub" }[] = [
    { x: X + 1.4, z: Z0 + 0.6, y: 0, w: 1.4, d: 1.4, tree: "olive" },
    { x: XL + 3, z: Z1 + 1.5, y: 0, w: 1.4, d: 1.4, tree: "olive" },
    { x: X + 17, z: Zm - 1.5, y: T2, w: 1.3, d: 1.3, tree: "olive" },
    { x: X + 17, z: Zm + 3.5, y: T2, w: 1.3, d: 1.3, tree: "olive" },
    { x: X + 15.2, z: Zm + 8.5, y: T2, w: 3, d: 0.9, tree: "grass" },
    { x: X + 10.6, z: Zm + 12, y: T1, w: 3, d: 0.9, tree: "grass" },
    { x: X + 10.6, z: Zm - 11, y: T1, w: 3, d: 0.9, tree: "shrub" },
    { x: WX1 + 3, z: ZB - 1.2, y: 0, w: 4, d: 1, tree: "grass" },
    { x: PX1 - 2.5, z: ZB - 1.2, y: 0, w: 4, d: 1, tree: "shrub" },
  ];
  for (const p of planters) if (p.tree === "olive") up(p.x + 0.4, p.y + 0.9, p.z + 0.3, 2.0, WARM, 4);

  /* --- địa hình: đồi dốc sau tường chắn --- */
  const rough = (x: number, z: number, d: number) => (fbm(x * 0.07, z * 0.07) - 0.5) * 5 * THREE.MathUtils.smoothstep(d, 0, 8);
  const H = (x: number, z: number) => {
    let h = -Infinity;
    if (x >= WX + 0.39) h = Math.max(h, wallTop(Math.min(Math.max(z, ZA), ZB)) - 0.3 + (x - WX - 0.4) * 0.5 + rough(x, z, x - WX - 0.4));
    if (z >= ZB + 0.39) h = Math.max(h, FW - 0.3 + (z - ZB - 0.4) * 0.45 + rough(x, z, z - ZB - 0.4));
    if (z <= ZA + 0.01) h = Math.max(h, 2.2 + (ZA - z) * 0.45 + rough(x, z, ZA - z));
    if (x <= XL - 7.99) h = Math.max(h, 0.6 + (XL - 8 - x) * 0.5 + rough(x, z, XL - 8 - x));
    return h === -Infinity ? 0 : h;
  };
  const B: Bins = {
    concrete: new Bin(ups), ribbed: new Bin(ups), paver: new Bin(ups), coping: new Bin(ups), wood: new Bin(ups), fabric: new Bin(ups),
    plain: new Bin(ups), terrain: new Bin(ups), eucBark: new Bin(ups), palmBark: new Bin(ups), shrub: new Bin(ups), euc: new Bin(ups),
    olive: new Bin(ups), grass: new Bin(ups), frond: new Bin(ups), glow: new Bin(ups),
  };
  const glow = (g: THREE.BufferGeometry, rgb: [number, number, number]) => B.glow.add(g, new THREE.Color(...rgb), { flat: true });
  const LED: [number, number, number] = [3.2, 2.3, 1.4];

  const patches: [number, number, number, number][] = [
    [WX + 0.4, WX + 75, ZA - 45, ZB + 75], // phải
    [XL - 35, WX + 0.4, ZB + 0.4, ZB + 75], // trước
    [X - 6, WX + 0.4, ZA - 45, ZA], // phía sau gara
    [XL - 35, XL - 8, Z1 - 2, ZB + 0.4], // trái
  ];
  for (const [x0, x1, z0, z1] of patches) {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, Math.ceil((x1 - x0) / 1.3), Math.ceil((z1 - z0) / 1.3));
    g.rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) p.setY(i, H(p.getX(i), p.getZ(i)));
    g.computeVertexNormals();
    worldUV(g);
    B.terrain.add(g, "#9aa080", {
      jitter: 0.15,
      tint: (q, c) => {
        const dry = THREE.MathUtils.smoothstep(fbm(q.x * 0.05 + 9, q.z * 0.05), 0.45, 0.75);
        c.lerp(new THREE.Color("#a89a7c"), dry * 0.6);
      },
    });
  }

  /* --- sân hiên, sàn đá các khu --- */
  const paverArea = (x0: number, x1: number, z0: number, z1: number, y = 0) => B.paver.add(box(x0, y - 0.3, z0, x1, y, z1, 1), STONE, { jitter: 0.03 });
  paverArea(X, PX0, ZA, Z1);
  paverArea(XL - 8, PX0, Z1, FZ0);
  paverArea(PX0, PX1, ZA, Z0 - 8);
  paverArea(XL - 8, FX0, FZ0, FZ1);
  paverArea(XL - 8, PX1, FZ1, ZB);
  B.concrete.add(box(XL - 8.4, -0.3, Z1, XL - 8, 0.8, ZB, 1), "#ffffff", { ao: [0, 0.6] });

  /* --- viền đá xám than quanh hồ chính (che luôn dải thành hồ trên mặt nước) --- */
  const cope = (x0: number, z0: number, x1: number, z1: number) => B.coping.add(box(x0, -0.16, z0, x1, 0.025, z1, 1), "#ffffff", { jitter: 0.05 });
  cope(PX0 - 0.35, Z0 - 8.05, PX0 + 0.05, FZ0 - 0.05);
  cope(FX0 - 0.05, FZ0 - 0.35, PX0 + 0.05, FZ0 + 0.05);
  cope(FX0 - 0.35, FZ0 - 0.35, FX0 + 0.05, FZ1 + 0.35);
  cope(FX0 - 0.05, FZ1 - 0.05, PX1, FZ1 + 0.35);
  cope(PX0 - 0.35, Z0 - 8.35, PX1, Z0 - 7.95);

  /* --- tầng 1: mặt đá đen gân sóng, sàn đá, hồ trên, hố ngồi, bể sục --- */
  B.ribbed.add(box(PX1, -1.5, ZA, PX1 + 0.3, T1, ZB, 0.5), "#ffffff", { jitter: 0.04 });
  const t1Top = (z0: number, z1: number) => B.paver.add(box(PX1 + 0.3, T1 - 0.3, z0, TX2, T1, z1, 1), STONE, { jitter: 0.03 });
  t1Top(ZA, U.z0 - 0.4);
  t1Top(S.z1 + 0.4, ZB);
  // gờ đá quanh hồ trên và bể sục
  B.coping.add(box(PX1 + 0.3, 0.3, U.z0 - 0.4, TX2, T1 + 0.03, U.z0), "#ffffff");
  B.coping.add(box(PX1 + 0.3, 0.3, U.z1, TX2, T1 + 0.03, S.z0), "#ffffff");
  B.coping.add(box(PX1 + 0.3, 0.3, S.z1, TX2, T1 + 0.03, S.z1 + 0.4), "#ffffff");
  B.coping.add(box(S.x1, 0.3, S.z0, TX2, T1 + 0.03, S.z1), "#ffffff");
  // hố ngồi trũng giữa mặt nước: thành đá, sàn, băng ghế nệm trắng, bàn lửa
  const lw = 0.22;
  for (const [a, b, c, d] of [[L.x0, L.z0, L.x1, L.z0 + lw], [L.x0, L.z1 - lw, L.x1, L.z1], [L.x0, L.z0, L.x0 + lw, L.z1], [L.x1 - lw, L.z0, L.x1, L.z1]])
    B.coping.add(box(a, 0.2, b, c, 0.92, d, 0.5), "#ffffff");
  B.coping.add(box(L.x0, 0.2, L.z0, L.x1, 0.38, L.z1, 1), "#ffffff");
  const inX0 = L.x0 + lw, inX1 = L.x1 - lw, inZ0 = L.z0 + lw, inZ1 = L.z1 - lw;
  const bench = (x0: number, z0: number, x1: number, z1: number, back: "x0" | "x1" | "z0" | "z1") => {
    B.coping.add(box(x0, 0.38, z0, x1, 0.55, z1, 0.5), "#ffffff");
    B.fabric.add(worldUV(rbox(x1 - x0 - 0.04, 0.13, z1 - z0 - 0.04, 0.05).translate((x0 + x1) / 2, 0.62, (z0 + z1) / 2)), "#ece9e2", { ao: [0.38, 0.4] });
    const along = back === "z0" || back === "z1";
    const len = along ? x1 - x0 : z1 - z0;
    const n = Math.max(1, Math.round(len / 0.75));
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      const bx = along ? x0 + (x1 - x0) * f : back === "x0" ? x0 + 0.1 : x1 - 0.1;
      const bz = along ? (back === "z0" ? z0 + 0.1 : z1 - 0.1) : z0 + (z1 - z0) * f;
      const g = rbox(along ? len / n - 0.04 : 0.16, 0.42, along ? 0.16 : len / n - 0.04, 0.06);
      g.rotateX(back === "z0" ? -0.18 : back === "z1" ? 0.18 : 0).rotateZ(back === "x0" ? 0.18 : back === "x1" ? -0.18 : 0);
      B.fabric.add(worldUV(g.translate(bx, 0.88, bz)), i % 3 === 1 ? "#3e6ea6" : "#e8e5de");
    }
  };
  bench(inX0, inZ0, inX1, inZ0 + 0.55, "z0");
  bench(inX0, inZ1 - 0.55, inX1, inZ1, "z1");
  bench(inX1 - 0.55, inZ0 + 0.55, inX1, inZ1 - 0.55, "x1");
  B.plain.add(worldUV(rbox(1.2, 0.3, 0.6, 0.03).translate(LC.x - 0.2, 0.53, LC.z)), "#26272a");
  glow(box(LC.x - 0.7, 0.68, LC.z - 0.2, LC.x + 0.3, 0.69, LC.z + 0.2), [2.4, 0.9, 0.25]);
  const flames = [0, Math.PI / 3, (2 * Math.PI) / 3].map((a) => new THREE.PlaneGeometry(0.95, 0.42).translate(0, 0.21, 0).applyMatrix4(at(LC.x - 0.2, 0.69, LC.z, a)));
  // vòi phun: dãy miệng phun trên mặt đá, tia nước vồng xuống hồ chính
  const jets: THREE.BufferGeometry[] = [], splash: THREE.BufferGeometry[] = [];
  for (let z = S.z1 + 1; z < S.z1 + 6; z += 1) {
    B.plain.add(box(PX1 - 0.06, 0.6, z - 0.06, PX1, 0.66, z + 0.06), "#1b1b1d");
    const c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(PX1 - 0.05, 0.63, z), new THREE.Vector3(PX1 - 0.5, 0.95, z), new THREE.Vector3(PX1 - 1.05, -0.12, z));
    jets.push(new THREE.TubeGeometry(c, 16, 0.017, 5, false));
    const s = new THREE.CircleGeometry(0.28, 16).rotateX(-Math.PI / 2).translate(PX1 - 1.05, -0.115, z);
    const p = s.getAttribute("position"), uv = s.getAttribute("uv");
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) * 3, Math.hypot(p.getX(i) - (PX1 - 1.05), p.getZ(i) - z) / 0.28);
    splash.push(s);
  }

  /* --- tầng 2: mặt đá đen, sàn, hồ cạn có ghế nằm trong nước, lan can kính --- */
  B.ribbed.add(box(TX2, T1 - 0.3, ZA, TX2 + 0.3, T2, ZB, 0.5), "#ffffff", { jitter: 0.04 });
  const t2Top = (x0: number, x1: number, z0: number, z1: number) => B.paver.add(box(x0, T2 - 0.3, z0, x1, T2, z1, 1), STONE, { jitter: 0.03 });
  t2Top(TX2 + 0.3, WX, ZA, SS.z0 - 0.4);
  t2Top(TX2 + 0.3, WX, SS.z1 + 0.4, ZB);
  t2Top(SS.x1 + 0.4, WX, SS.z0 - 0.4, SS.z1 + 0.4);
  B.coping.add(box(TX2 + 0.3, T2 - 0.3, SS.z0 - 0.4, SS.x1 + 0.4, T2 + 0.03, SS.z0), "#ffffff");
  B.coping.add(box(TX2 + 0.3, T2 - 0.3, SS.z1, SS.x1 + 0.4, T2 + 0.03, SS.z1 + 0.4), "#ffffff");
  B.coping.add(box(SS.x1, T2 - 0.3, SS.z0, SS.x1 + 0.4, T2 + 0.03, SS.z1), "#ffffff");
  for (const z of [SS.z0 + 1.0, SS.z0 + 2.2]) lounger(B, at(X + 15.2, SS.y - 0.22, z), "white", "#f0eee9");
  lounger(B, at(X + 15.4, T2, Zm - 2.2), "dark", "#77797c", "#3e6ea6");
  lounger(B, at(X + 15.4, T2, Zm - 0.9), "dark", "#77797c", "#3e6ea6");
  B.plain.add(worldUV(new THREE.CylinderGeometry(0.22, 0.22, 0.42, 20).translate(X + 14.3, T2 + 0.21, Zm - 1.55)), "#e4e2dc");

  // kính lan can: tấm kính không khung dọc mép tầng 2 (chừa hồ cạn và chỗ cầu thang)
  const glass: THREE.BufferGeometry[] = [];
  const glassRun = (z0: number, z1: number) => {
    for (let z = z0; z < z1 - 0.05; z += 1.5) glass.push(box(TX2 + 0.12, T2, z + 0.01, TX2 + 0.135, T2 + 1.05, Math.min(z + 1.5, z1) - 0.01, 10));
  };
  const stairZ0 = Zm - 9.1, stairZ1 = Zm - 8.1;
  glassRun(ZA, stairZ0);
  glassRun(stairZ1, SS.z0 - 0.4);
  glassRun(SS.z1 + 0.4, ZB);

  /* --- bậc đá: lối đá bước qua hồ chính, bậc trong nước lên tầng 1, bậc lên tầng 2 --- */
  for (let x = PX0 + 0.5; x < X + 6.4; x += 0.95) {
    B.coping.add(box(x, -0.5, stairZ0, x + 0.75, 0.04, stairZ1), "#ffffff");
    glow(box(x + 0.05, -0.04, stairZ0 - 0.012, x + 0.7, -0.02, stairZ0 - 0.002), LED);
  }
  const stairs = (xa: number, xb: number, y0: number, y1: number, n: number) => {
    const run = (xb - xa) / n, rise = (y1 - y0) / n;
    for (let i = 0; i < n; i++) {
      const top = y0 + rise * (i + 1);
      B.coping.add(box(xa + run * i, y0 - 0.4, stairZ0, xb, top, stairZ1, 0.5), "#ffffff");
      glow(box(xa + run * i - 0.012, top - 0.035, stairZ0 + 0.05, xa + run * i - 0.002, top - 0.015, stairZ1 - 0.05), LED);
    }
    for (const z of [stairZ0 + 0.05, stairZ1 - 0.05]) {
      const c = new THREE.LineCurve3(new THREE.Vector3(xa, y0 + 0.95, z), new THREE.Vector3(xb, y1 + 0.95, z));
      B.plain.add(new THREE.TubeGeometry(c, 2, 0.022, 6), "#c9ccd0");
      for (const t of [0.1, 0.9]) B.plain.add(new THREE.CylinderGeometry(0.018, 0.018, 0.95, 6).translate(xa + (xb - xa) * t, y0 + (y1 - y0) * t + 0.47, z), "#c9ccd0");
    }
  };
  stairs(X + 6.6, PX1, 0, T1, 4);
  stairs(X + 11.4, TX2, T1, T2, 6);

  /* --- tường chắn bê tông chạy lên dốc, cầu thang dài men tường, hàng rào nan đen --- */
  const seg = 1.5;
  for (let z = ZA; z < ZB + 0.4 - 0.01; z += seg) {
    const z1 = Math.min(z + seg, ZB + 0.4);
    const top = wallTop((z + z1) / 2);
    B.concrete.add(box(WX, T2 - 0.3, z, WX + 0.4, top, z1, 0.6), CONC, { ao: [T2, 1.0] });
    B.concrete.add(box(WX - 0.03, top, z, WX + 0.43, top + 0.06, z1, 2), "#e6e2da");
  }
  for (let x = XL - 8; x < WX + 0.4 - 0.01; x += 2) B.concrete.add(box(x, -0.3, ZB, Math.min(x + 2, WX), FW, ZB + 0.4, 0.6), CONC, { ao: [0, 1.0] });
  B.concrete.add(box(XL - 8, FW, ZB - 0.03, WX, FW + 0.06, ZB + 0.43, 2), "#e6e2da");
  B.concrete.add(box(X, -0.3, ZA - 0.4, WX + 0.4, 2.5, ZA, 0.6), CONC, { ao: [0, 1.0] });
  // hàng rào nan ngang màu đen, từng tấm 2 m theo bậc của tường
  const fence = (ax: number, az: number, bx: number, bz: number, base: number) => {
    const len = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(-(bz - az), bx - ax);
    const m = at((ax + bx) / 2, base, (az + bz) / 2, yaw);
    for (let k = 0; k < 7; k++) B.plain.add(placed(new THREE.BoxGeometry(len - 0.02, 0.13, 0.03).translate(0, 0.12 + k * 0.19, 0), m), "#1d1e20", { jitter: 0.02 });
    B.plain.add(placed(new THREE.BoxGeometry(0.05, 1.45, 0.05).translate(-len / 2, 0.72, 0), m), "#141416");
  };
  for (let z = ZA; z < ZB - 0.5; z += 2) fence(WX + 0.2, z, WX + 0.2, Math.min(z + 2, ZB), wallTop(z + 1) + 0.06);
  for (let x = XL - 8; x < WX - 0.5; x += 2) fence(x, ZB + 0.2, Math.min(x + 2, WX), ZB + 0.2, FW + 0.06);
  // cầu thang dài: khối bậc đá đặc, LED dưới mũi bậc, lan can kính nghiêng, tay vịn inox
  for (let i = 0; i < STEPS; i++) {
    const zi = zs + i * RUN, top = T2 + RISE * (i + 1);
    B.paver.add(box(X + 18, top - RISE - 0.02, zi, WX, top, zEnd + 1.6, 0.6), STONE, { jitter: 0.03 });
    glow(box(X + 18.05, top - 0.04, zi - 0.012, WX - 0.05, top - 0.02, zi - 0.002), LED);
  }
  const yEnd = T2 + RISE * STEPS;
  {
    const a = new THREE.Vector3(X + 17.98, T2, zs), b = new THREE.Vector3(X + 17.98, T2 + 1.05, zs);
    const c = new THREE.Vector3(X + 17.98, yEnd + 1.05, zEnd), d = new THREE.Vector3(X + 17.98, yEnd, zEnd);
    glass.push(quad(a, d, c, b));
    B.plain.add(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(X + 17.98, T2 + 1.08, zs), new THREE.Vector3(X + 17.98, yEnd + 1.08, zEnd)), 2, 0.025, 6), "#c9ccd0");
    B.plain.add(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(WX - 0.06, T2 + 0.9, zs), new THREE.Vector3(WX - 0.06, yEnd + 0.9, zEnd)), 2, 0.02, 6), "#c9ccd0");
  }
  // đèn tường vuông nhỏ
  for (const z of sconcesR) {
    B.plain.add(box(WX - 0.08, T2 + 1.62, z - 0.09, WX, T2 + 1.88, z + 0.09), "#1c1c1e");
    glow(box(WX - 0.085, T2 + 1.62, z - 0.07, WX - 0.08, T2 + 1.65, z + 0.07), LED);
  }
  for (const x of sconcesF) {
    B.plain.add(box(x - 0.09, 1.62, ZB - 0.08, x + 0.09, 1.88, ZB), "#1c1c1e");
    glow(box(x - 0.07, 1.62, ZB - 0.085, x + 0.07, 1.65, ZB - 0.08), LED);
  }

  /* --- bồn cây --- */
  for (const p of planters) {
    const h = p.tree === "olive" ? 0.75 : 0.55;
    B.concrete.add(box(p.x - p.w / 2, p.y, p.z - p.d / 2, p.x + p.w / 2, p.y + h, p.z + p.d / 2, 0.5), "#e2ddd3", { ao: [p.y, 0.4] });
    B.plain.add(box(p.x - p.w / 2 + 0.05, p.y + h - 0.04, p.z - p.d / 2 + 0.05, p.x + p.w / 2 - 0.05, p.y + h - 0.02, p.z + p.d / 2 - 0.05), "#2a2119");
    const top = p.y + h - 0.02;
    if (p.tree === "olive") olive(B, p.x, top, p.z, 1.1, Math.round(p.x * 13 + p.z * 7));
    else if (p.tree === "grass") for (let k = 0; k < Math.round(p.w / 0.6); k++) grassClump(B, p.x - p.w / 2 + 0.3 + k * 0.6, top, p.z, 0.25, 0.8, 9, r);
    else for (let k = 0; k < Math.round(p.w / 0.9); k++) shrub(B, p.x - p.w / 2 + 0.45 + k * 0.9, top - 0.1, p.z, 0.45, r);
  }

  /* --- sàn gỗ trước cửa trượt, bộ sofa --- */
  const DX0 = DOOR_X - 0.6, DX1 = DOOR_X + 5.6, DZ0 = Z1 + 1.6, DZ1 = Z1 + 6.4;
  B.wood.add(box(DX0, -0.2, DZ0, DX1, 0.1, DZ1, 0.5), "#a48c78", { jitter: 0.04 });
  B.plain.add(box(DX0 + 0.1, -0.2, DZ1 - 0.1, DX1 - 0.1, 0.0, DZ1 + 0.02), "#0e0f10");
  sofa(B, at((DX0 + DX1) / 2, 0.1, DZ1 - 0.62, Math.PI), 3.2);
  sofa(B, at(DX0 + 0.6, 0.1, (DZ0 + DZ1) / 2 + 0.3, Math.PI / 2), 0.85);
  sofa(B, at(DX1 - 0.6, 0.1, (DZ0 + DZ1) / 2 + 0.3, -Math.PI / 2), 0.85);
  B.wood.add(worldUV(rbox(1.2, 0.06, 0.7, 0.02).translate((DX0 + DX1) / 2, 0.47, (DZ0 + DZ1) / 2 + 0.4)), "#7b5a3f");
  B.plain.add(box((DX0 + DX1) / 2 - 0.5, 0.1, (DZ0 + DZ1) / 2 + 0.15, (DX0 + DX1) / 2 + 0.5, 0.44, (DZ0 + DZ1) / 2 + 0.65), "#2c2d2f");

  /* --- cánh nhà bên kia hồ: kính sáng đèn, sàn tầng trên đua ra, cột ốp gỗ --- */
  {
    const cx = (WX0 + WX1) / 2;
    B.wood.add(box(WX0, -0.05, WZ0, WX1, 0.02, WZ1, 1), "#9a8170");
    B.concrete.add(box(WX0, 0, WZ1 - 0.25, WX1, 3.2, WZ1, 1), "#cdbfa9");
    B.concrete.add(box(WX0, 0, WZ0, WX0 + 0.25, 6.6, WZ1, 1), "#cdbfa9");
    B.plain.add(box(WX0, 3.1, WZ0, WX1, 3.2, WZ1, 1), "#b9b0a2");
    for (let x = WX0 + 1.5; x < WX1 - 1.6; x += 3) glow(new THREE.CircleGeometry(0.07, 12).rotateX(Math.PI / 2).translate(x, 3.09, WZ0 + 1.6), [5, 4, 3]);
    for (const [i, x] of [WX0 + 3, cx + 2].entries()) B.plain.add(box(x - 0.9, 1.0, WZ1 - 0.27, x + 0.9, 2.2, WZ1 - 0.25), i ? "#8a4a3a" : "#3c5a7a");
    sofa(B, at(cx - 1, 0.02, WZ1 - 1.8, 0), 3);
    B.plain.add(box(cx - 0.7, 0.02, WZ1 - 3.4, cx + 0.7, 0.4, WZ1 - 2.7), "#d8d2c6");
    // sàn tầng trên đua ra phía hồ, mặt đứng sẫm màu
    B.plain.add(box(WX0, 3.2, WZ0 - 1.8, WX1, 3.7, WZ1, 1), "#3a3836", { jitter: 0.03 });
    B.wood.add(box(WX0, 3.7, WZ0 - 1.8, WX1 - 1.6, 3.72, WZ0 + 1.2, 1), "#9a8170");
    B.concrete.add(box(WX0, 3.7, WZ1 - 0.25, WX1, 6.6, WZ1, 1), "#cdbfa9");
    B.plain.add(box(WX0, 6.5, WZ0 + 1.2, WX1, 6.6, WZ1, 1), "#b9b0a2");
    for (let x = WX0 + 1.5; x < WX1 - 1.6; x += 3) glow(new THREE.CircleGeometry(0.07, 12).rotateX(Math.PI / 2).translate(x, 6.49, WZ0 + 2.6), [5, 4, 3]);
    B.plain.add(box(WX0, 6.6, WZ0 + 0.2, WX1, 7.0, WZ1, 1), "#3a3836", { jitter: 0.03 });
    // cột ốp gỗ cũ, khung kính sẫm
    B.wood.add(box(WX1 - 1.6, 0, WZ0 - 0.3, WX1, 6.6, WZ1, 0.5), "#9c6e4c", { jitter: 0.08 });
    for (let x = WX0 + 0.25; x < WX1 - 1.6; x += 2.4) {
      B.plain.add(box(x - 0.03, 0, WZ0 - 0.03, x + 0.03, 3.2, WZ0 + 0.03), "#1a1a1c");
      B.plain.add(box(x - 0.03, 3.7, WZ0 + 1.17, x + 0.03, 6.5, WZ0 + 1.23), "#1a1a1c");
    }
    glass.push(box(WX0 + 0.25, 0, WZ0 - 0.01, WX1 - 1.6, 3.2, WZ0 + 0.01, 20));
    glass.push(box(WX0 + 0.25, 3.7, WZ0 + 1.19, WX1 - 1.6, 6.5, WZ0 + 1.21, 20));
    glass.push(box(WX0, 3.7, WZ0 - 1.8, WX1 - 1.6, 4.75, WZ0 - 1.78, 20));
    // bàn ăn ngoài trời bên hông nhà
    const tx = WX1 + 4, tz = FZ1 + 5;
    B.wood.add(worldUV(rbox(2.4, 0.06, 1.0, 0.02).translate(tx, 0.74, tz)), "#9a7352");
    for (const [lx, lz] of [[-1.05, -0.4], [-1.05, 0.4], [1.05, -0.4], [1.05, 0.4]]) B.wood.add(box(tx + lx - 0.04, 0, tz + lz - 0.04, tx + lx + 0.04, 0.72, tz + lz + 0.04), "#8a6446");
    for (const s of [-1, 1])
      for (const k of [-0.75, 0, 0.75]) {
        const m = at(tx + k, 0, tz + s * 0.8, s > 0 ? Math.PI : 0);
        B.wood.add(placed(rbox(0.5, 0.05, 0.48, 0.02).translate(0, 0.45, 0), m), "#9a7352");
        B.wood.add(placed(rbox(0.5, 0.42, 0.04, 0.02).translate(0, 0.68, -0.24), m), "#9a7352");
        B.fabric.add(placed(rbox(0.46, 0.06, 0.44, 0.03).translate(0, 0.5, 0.01), m), "#ebe8e1");
      }
  }

  /* --- cây trên đồi: bụi rậm, bạch đàn, cau dầu --- */
  const onHill = (x: number, z: number) => x >= WX + 1 || z >= ZB + 1 || x <= XL - 9 || z <= ZA - 1;
  let n = 0, tries = 0;
  while (n < 420 && tries++ < 6000) {
    const x = WX - 40 + r() * 105, z = ZA - 30 + r() * (ZB - ZA + 75);
    if (!onHill(x, z)) continue;
    const d = Math.hypot(x - HOME.x, z - HOME.z);
    if (d > 85 || r() < d / 140) continue;
    shrub(B, x, H(x, z) - 0.15, z, 0.7 + r() * 1.3, r);
    n++;
  }
  // bụi dày rủ xuống mép tường chắn
  for (let z = ZA; z < ZB; z += 1.6) shrub(B, WX + 1.2 + r() * 0.8, H(WX + 1.6, z) - 0.1, z + r(), 0.8 + r() * 0.6, r);
  for (let x = XL - 7; x < WX; x += 1.8) shrub(B, x + r(), H(x, ZB + 1.6) - 0.1, ZB + 1.3 + r() * 0.8, 0.8 + r() * 0.6, r);
  const trees: [number, number][] = [];
  tries = 0;
  while (trees.length < 26 && tries++ < 4000) {
    const x = WX - 30 + r() * 80, z = ZA - 20 + r() * (ZB - ZA + 50);
    if (!onHill(x, z) || (x < WX + 3 && z < ZB + 3) || trees.some(([a, b]) => Math.hypot(a - x, b - z) < 5.5)) continue;
    if (Math.hypot(x - HOME.x, z - HOME.z) > 70) continue;
    trees.push([x, z]);
    const lit = x < WX + 6 || z < ZB + 6;
    if (lit) up(x - 0.6, H(x, z) + 0.2, z - 0.4, 2.4, WARM, 10);
    eucalyptus(B, x, H(x, z) - 0.2, z, 11 + r() * 8, 500 + trees.length);
  }
  // cây bạch đàn thân vồng lớn vắt qua tường
  up(WX + 2, H(WX + 2.5, Zm + 7) + 0.3, Zm + 7, 4, WARM, 12);
  eucalyptus(B, WX + 2.5, H(WX + 2.5, Zm + 7) - 0.2, Zm + 7, 14, 777, 9);
  for (let i = 0; i < 9; i++) {
    const x = WX + 34 + r() * 22, z = ZA + r() * (ZB - ZA + 30);
    fanPalm(B, x, H(x, z) - 0.2, z, 13 + r() * 7, 900 + i);
  }

  const water: PoolSpec[] = [
    { x0: PX0, x1: PX1, z0: Z0 - 8, z1: FZ0, y: -0.12, depth: 1.5, lamps: lampsR, open: [false, false, false, true] },
    { x0: FX0, x1: PX1, z0: FZ0, z1: FZ1, y: -0.12, depth: 1.5, lamps: lampsF, open: [false, false, false, false] },
    { ...U, depth: 0.55, lamps: [new THREE.Vector3(TX2, U.y - 0.3, U.z0 + 1.5), new THREE.Vector3(TX2, U.y - 0.3, U.z1 - 1.2)] },
    { ...S, depth: 0.9, lamps: [new THREE.Vector3(S.x1, S.y - 0.45, (S.z0 + S.z1) / 2)], foam: 1, wave: 2.4 },
    { ...SS, depth: 0.22, lamps: [] },
  ];
  // màn nước tràn: hồ trên + bể sục xuống hồ chính, hồ cạn xuống hồ trên
  const sheets: THREE.BufferGeometry[] = [], foams: THREE.BufferGeometry[] = [];
  const sheet = (xf: number, z0: number, z1: number, yTop: number, yBot: number) => {
    const w = z1 - z0, h = yTop - yBot;
    const g = new THREE.PlaneGeometry(w, 1, Math.ceil(w * 2), 8);
    const p = g.getAttribute("position"), uv = g.getAttribute("uv");
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + w / 2, t = 0.5 - p.getY(i);
      p.setXYZ(i, xf - 0.03 - 0.28 * Math.sqrt(t) * Math.min(1, h), yTop - t * h, z0 + u);
      uv.setXY(i, u, t);
    }
    sheets.push(g);
    const f = new THREE.PlaneGeometry(w, 0.9).rotateX(-Math.PI / 2);
    const fp = f.getAttribute("position"), fuv = f.getAttribute("uv");
    for (let i = 0; i < fp.count; i++) {
      const u = fp.getX(i) + w / 2, d = fp.getZ(i) + 0.45;
      fp.setXYZ(i, xf - 0.05 - 0.3 * Math.min(1, h) - d, yBot + 0.006, z0 + u);
      fuv.setXY(i, u, d / 0.9);
    }
    foams.push(f);
  };
  sheet(PX1, U.z0, U.z1, T1 + 0.02, -0.12);
  sheet(PX1, S.z0, S.z1, T1 + 0.02, -0.12);
  sheet(TX2, SS.z0, SS.z1, T2 + 0.02, U.y);

  const geos = Object.fromEntries(Object.entries(B).map(([k, b]) => [k, b.geo()])) as Record<keyof Bins, THREE.BufferGeometry>;
  return {
    geos, water, glass: mergeGeometries(glass.map((g) => (g.getAttribute("uv") ? g : worldUV(g)))),
    sheets: mergeGeometries(sheets), foams: mergeGeometries([...foams, ...splash]), jets: mergeGeometries(jets), flames: mergeGeometries(flames),
    center: HOME.clone(),
  };
}

type Data = ReturnType<typeof buildGarden>;
const gardenCache = new Map<string, Data>();

function useMats() {
  return useMemo(() => {
    const T = textures();
    const basic = (map?: THREE.Texture) => new THREE.MeshBasicMaterial({ map: map ?? null, vertexColors: true });
    const leaf = (map: THREE.Texture) => new THREE.MeshBasicMaterial({ map, vertexColors: true, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide });
    return {
      concrete: basic(T.concrete), ribbed: basic(T.ribbed), paver: basic(T.paver), coping: basic(T.coping), wood: basic(T.wood), fabric: basic(T.fabric),
      plain: basic(), terrain: basic(T.scrub), eucBark: basic(T.eucBark), palmBark: basic(T.palmBark),
      shrub: leaf(T.shrubLeaf), euc: leaf(T.eucLeaf), olive: leaf(T.oliveLeaf), grass: leaf(T.grass), frond: leaf(T.frond),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
      glass: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 0.42, 0.48), transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }),
    } satisfies Record<keyof Bins | "glass", THREE.Material>;
  }, []);
}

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
  const mats = useMats();
  const pools = useMemo(() => data.water.map((s) => ({ s, mat: waterMat(s) })), [data]);
  useEffect(() => () => pools.forEach((p) => p.mat.dispose()), [pools]);
  useFrame((_, dt) => void (TIME.value += Math.min(dt, 0.1)));

  return (
    <group>
      <mesh material={skyMat} position={[data.center.x, 0, data.center.z]} renderOrder={-10}>
        <sphereGeometry args={[150, 32, 16]} />
      </mesh>
      {(Object.keys(data.geos) as (keyof Bins)[]).map((k) => (
        <mesh key={k} geometry={data.geos[k]} material={mats[k]} />
      ))}
      {pools.map(({ s, mat }, i) => (
        <mesh key={i} rotation-x={-Math.PI / 2} position={[(s.x0 + s.x1) / 2, s.y, (s.z0 + s.z1) / 2]} material={mat}>
          <planeGeometry args={[s.x1 - s.x0, s.z1 - s.z0]} />
        </mesh>
      ))}
      <mesh geometry={data.sheets} material={sheetMat} renderOrder={2} />
      <mesh geometry={data.foams} material={foamMat} renderOrder={1} />
      <mesh geometry={data.jets} material={jetMat} renderOrder={3} />
      <mesh geometry={data.flames} material={flameMat} renderOrder={4} />
      <mesh geometry={data.glass} material={mats.glass} renderOrder={5} />
    </group>
  );
}
