import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { rng } from "../textures";

export { rng };
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/* ---------- ánh sáng chạng vạng ---------- */
export const SUN = V(1, 0.15, 0.35).normalize(); // ráng chiều sau đồi
export const MOON = V(1, 0.68, -0.3).normalize(); // trăng trên đồi, chếch trái khi nhìn từ gara ra
export const MOONC = new THREE.Color(0.075, 0.09, 0.13); // ánh trăng: lạnh, nhẹ
export const AMB = new THREE.Color(0.1, 0.115, 0.165);
export const SKY = new THREE.Color(0.22, 0.26, 0.36);
export const DUSK = new THREE.Color(0.32, 0.19, 0.1);
export const WARM = new THREE.Color(1.0, 0.64, 0.34);
export const POOL = new THREE.Color(0.22, 0.72, 0.95);
export const FIRE = new THREE.Color(1.0, 0.45, 0.15);
export const HAZE = new THREE.Color(0.06, 0.078, 0.13);
export const HOME = V();

/** đèn "nướng" vào đỉnh: p vị trí, k cường độ, r tầm chiếu; dir + cone: đèn rọi hình nón */
export type Up = { p: THREE.Vector3; k: number; c: THREE.Color; r: number; dir?: THREE.Vector3; cone?: number };

/* ---------- nhiễu ---------- */
export function hash2(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
export function vnoise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x: number, y: number) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < 4; i++) {
    s += a * vnoise(x * f, y * f);
    f *= 2.03;
    a *= 0.5;
  }
  return s / 0.94;
}

/* ---------- hình khối ---------- */
/** toạ độ ảnh theo mét thế giới, chiếu theo mặt (sàn: x,z; tường: z,y hoặc x,y) */
export function worldUV(g: THREE.BufferGeometry, off?: [number, number]) {
  const p = g.getAttribute("position"), n = g.getAttribute("normal");
  const uv = new Float32Array(p.count * 2);
  const ou = off?.[0] ?? 0, ov = off?.[1] ?? 0;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (ay >= ax && ay >= az) uv.set([x + ou, z + ov], i * 2);
    else if (ax >= az) uv.set([z + ou, y + ov], i * 2);
    else uv.set([x + ou, y + ov], i * 2);
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

export function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, seg = 0.7) {
  const w = x1 - x0, h = y1 - y0, d = z1 - z0;
  const g = new THREE.BoxGeometry(w, h, d, Math.max(1, Math.ceil(w / seg)), Math.max(1, Math.ceil(h / seg)), Math.max(1, Math.ceil(d / seg)));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return worldUV(g);
}

export const rbox = (w: number, h: number, d: number, rad: number, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(rad, w / 2, h / 2, d / 2));
export const at = (x: number, y: number, z: number, yaw = 0) => new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
export const placed = (g: THREE.BufferGeometry, m: THREE.Matrix4) => worldUV(g.applyMatrix4(m));

/** dựng hình từ danh sách mặt phẳng (mỗi mặt pháp tuyến phẳng riêng) */
class Faces {
  pos: number[] = [];
  idx: number[] = [];
  private n = new THREE.Vector3();
  private e1 = new THREE.Vector3();
  private e2 = new THREE.Vector3();
  nor: number[] = [];
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) {
    this.e1.subVectors(b, a);
    this.e2.subVectors(d, a);
    this.n.crossVectors(this.e1, this.e2).normalize();
    const i = this.pos.length / 3;
    for (const v of [a, b, c, d]) {
      this.pos.push(v.x, v.y, v.z);
      this.nor.push(this.n.x, this.n.y, this.n.z);
    }
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setIndex(this.idx);
    return g;
  }
}

/**
 * Phiến đá vát cạnh: tâm (0,0) mặt trên ở y = 0, dày th, vát bev ở 4 cạnh trên.
 * dip: mặt trên hơi lõm/phồng (m) để ánh sáng không phẳng lì.
 */
export function slabGeo(w: number, d: number, th: number, bev: number, round = 0) {
  const f = new Faces();
  const a = w / 2, b = d / 2, e = Math.min(bev, a * 0.4, b * 0.4);
  const top = (x: number, z: number) => V(x, 0, z);
  const mid = (x: number, z: number) => V(x, -e, z);
  // mặt trên
  f.quad(top(-a + e, b - e), top(a - e, b - e), top(a - e, -b + e), top(-a + e, -b + e));
  // vát (bo tròn thì thêm một nấc)
  const ring = (y0: (x: number, z: number) => THREE.Vector3, i0: number, y1: (x: number, z: number) => THREE.Vector3, i1: number) => {
    const P = (fn: (x: number, z: number) => THREE.Vector3, ins: number) => [fn(-a + ins, b - ins), fn(a - ins, b - ins), fn(a - ins, -b + ins), fn(-a + ins, -b + ins)];
    const A = P(y0, i0), B = P(y1, i1);
    for (let k = 0; k < 4; k++) {
      const k1 = (k + 1) % 4;
      f.quad(B[k], B[k1], A[k1], A[k]);
    }
  };
  if (round) {
    const midR = (x: number, z: number) => V(x, -e * 0.3, z);
    ring(top, e, midR, e * 0.3);
    ring(midR, e * 0.3, (x, z) => V(x, -e, z), 0);
  } else ring(top, e, mid, 0);
  // mặt đứng
  const S = (y: number) => [V(-a, y, b), V(a, y, b), V(a, y, -b), V(-a, y, -b)];
  const A = S(-e), B = S(-th);
  for (let k = 0; k < 4; k++) {
    const k1 = (k + 1) % 4;
    f.quad(B[k], B[k1], A[k1], A[k]);
  }
  return f.geo();
}

/** tứ giác từ 4 đỉnh (a-b-c-d theo vòng) */
export function quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([a, b, c, d].flatMap((v) => [v.x, v.y, v.z]), 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.computeVertexNormals();
  return g;
}

/** ống cong thon dần (thân cây, cành, ống viền nệm); rad(t) cho phép thân phình gốc */
export function tube(pts: THREE.Vector3[], r0: number, r1: number, radial: number, vScale: number, opts: { closed?: boolean; segLen?: number; rad?: (t: number) => number; wobble?: number; seed?: number } = {}) {
  const curve = new THREE.CatmullRomCurve3(pts, !!opts.closed);
  const len = curve.getLength();
  const segs = Math.max(3, Math.ceil(len / (opts.segLen ?? 0.35)));
  const fr = curve.computeFrenetFrames(segs, !!opts.closed);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const P = new THREE.Vector3(), N = new THREE.Vector3();
  const wob = opts.wobble ?? 0, sd = opts.seed ?? 0;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t % 1 === 0 && opts.closed ? 0 : t, P);
    const rad = opts.rad ? opts.rad(t) : r0 + (r1 - r0) * t;
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      N.copy(fr.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(fr.binormals[i], Math.sin(a));
      const rr = rad * (1 + (wob ? (vnoise(j * 0.9 + sd, t * len * 3) - 0.5) * wob : 0));
      pos.push(P.x + N.x * rr, P.y + N.y * rr, P.z + N.z * rr);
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

/** dải hình dải băng dọc một đường cong (lá cỏ, lá thùa): w(t) bề rộng, fold gập giữa lá */
export function ribbon(pts: THREE.Vector3[], side: THREE.Vector3, w: (t: number) => number, segs: number, fold = 0, up?: THREE.Vector3) {
  const curve = new THREE.CatmullRomCurve3(pts);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const P = new THREE.Vector3(), T = new THREE.Vector3(), N = new THREE.Vector3(), Fo = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, P);
    curve.getTangentAt(t, T);
    N.crossVectors(side, T).normalize();
    if (up && N.dot(up) < 0) N.negate();
    const ww = w(t);
    for (const k of [-1, 0, 1]) {
      Fo.copy(P).addScaledVector(side, ww * k).addScaledVector(N, k ? -fold * ww : 0);
      pos.push(Fo.x, Fo.y, Fo.z);
      nor.push(N.x + side.x * k * fold, N.y + side.y * k * fold, N.z + side.z * k * fold);
      uv.push((k + 1) / 2, t);
    }
    if (i < segs) {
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

/* ---------- vật cản cho bóng tối góc khuất (AO bắn tia vào các khối hộp) ---------- */
const CELL = 2;
export class Occluders {
  boxes: THREE.Box3[] = [];
  private grid = new Map<string, number[]>();
  add(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    const b = new THREE.Box3(V(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)), V(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)));
    const id = this.boxes.push(b) - 1;
    for (let i = Math.floor(b.min.x / CELL); i <= Math.floor(b.max.x / CELL); i++)
      for (let k = Math.floor(b.min.z / CELL); k <= Math.floor(b.max.z / CELL); k++) {
        const key = i + "," + k;
        let l = this.grid.get(key);
        if (!l) this.grid.set(key, (l = []));
        l.push(id);
      }
  }
  addBox(b: THREE.Box3) {
    this.add(b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z);
  }
  private seen = new Int32Array(0);
  private stamp = 0;
  near(p: THREE.Vector3, R: number, out: THREE.Box3[]) {
    out.length = 0;
    if (this.seen.length < this.boxes.length) this.seen = new Int32Array(this.boxes.length + 256);
    this.stamp++;
    for (let i = Math.floor((p.x - R) / CELL); i <= Math.floor((p.x + R) / CELL); i++)
      for (let k = Math.floor((p.z - R) / CELL); k <= Math.floor((p.z + R) / CELL); k++) {
        const l = this.grid.get(i + "," + k);
        if (!l) continue;
        for (const id of l) {
          if (this.seen[id] === this.stamp) continue;
          this.seen[id] = this.stamp;
          const b = this.boxes[id];
          if (b.min.x - R > p.x || b.max.x + R < p.x || b.min.z - R > p.z || b.max.z + R < p.z || b.min.y - R > p.y || b.max.y + R < p.y) continue;
          out.push(b);
        }
      }
    return out;
  }
}

// hướng tia AO: phân bố theo cos trên bán cầu quanh +z
const AO_DIRS: THREE.Vector3[] = [];
{
  const N = 14;
  for (let i = 0; i < N; i++) {
    const u = (i + 0.5) / N, a = i * 2.39996;
    const r = Math.sqrt(u);
    AO_DIRS.push(V(Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(1 - u)));
  }
}

function rayBox(o: THREE.Vector3, d: THREE.Vector3, b: THREE.Box3, tMax: number) {
  let t0 = 0, t1 = tMax;
  for (const ax of ["x", "y", "z"] as const) {
    const inv = 1 / d[ax];
    let ta = (b.min[ax] - o[ax]) * inv, tb = (b.max[ax] - o[ax]) * inv;
    if (ta > tb) [ta, tb] = [tb, ta];
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return -1;
  }
  return t0;
}

/* ---------- nướng ánh sáng vào đỉnh ---------- */
export type BakeOpts = {
  /** lệch màu ngẫu nhiên cho cả khối (đá, ván) */
  vary?: number;
  /** lệch màu theo từng đỉnh (lá) */
  jitter?: number;
  seed?: number;
  /** bóng tối theo chiều cao so với mặt sàn: [y sàn, chiều cao] */
  ao?: [number, number];
  /** bắn tia AO vào các khối vật cản (mặc định có) */
  ray?: boolean;
  /** AO riêng theo đỉnh (chùm lá: trong tán tối hơn) */
  aoFn?: (p: THREE.Vector3, n: THREE.Vector3) => number;
  tint?: (p: THREE.Vector3, c: THREE.Color) => void;
  /** vật tự phát sáng: chỉ màu, không nướng */
  flat?: boolean;
  /** độ bóng hướng (0..1): lá, vải nên thấp */
  dirK?: number;
};

const lum = (c: THREE.Color) => c.r * 0.3 + c.g * 0.59 + c.b * 0.11;

type Part = { g: THREE.BufferGeometry; base: THREE.Color; o: BakeOpts };

/** một nhóm hình cùng vật liệu: gom lại, cuối cùng mới nướng (khi đã biết đủ đèn và vật cản) rồi gộp */
export class Bin {
  parts: Part[] = [];
  verts = 0;
  add(g: THREE.BufferGeometry, base: string | THREE.Color, o: BakeOpts = {}) {
    if (!g.getAttribute("uv")) worldUV(g);
    if (!g.index) g = mergeVertices(g);
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal" && k !== "uv") g.deleteAttribute(k);
    this.verts += g.getAttribute("position").count;
    this.parts.push({ g, base: typeof base === "string" ? new THREE.Color(base) : base.clone(), o });
  }
}

export class Baker {
  constructor(public ups: Up[], public occ: Occluders) {}
  private nearB: THREE.Box3[] = [];

  bake(part: Part) {
    const { g, base, o } = part;
    const pos = g.getAttribute("position"), nor = g.getAttribute("normal");
    const n = pos.count;
    const col = new Float32Array(n * 3), light = new Float32Array(n * 3), dir = new Float32Array(n * 4);
    g.computeBoundingBox();
    const bb = g.boundingBox!;
    const near = o.flat ? [] : this.ups.filter((u) => bb.distanceToPoint(u.p) < u.r);
    const r = rng(Math.abs(o.seed ?? 7) + 1);
    const vary = o.vary ? 1 + (r() - 0.5) * 2 * o.vary : 1;
    const hueShift = o.vary ? (r() - 0.5) * o.vary * 0.25 : 0;
    const p = V(), N = V(), d = V(), acc = V(), t1 = V(), t2 = V(), ray = V(), org = V();
    const c = new THREE.Color(), b = new THREE.Color(), L = new THREE.Color(), tmp = new THREE.Color();
    const useRay = !o.flat && o.ray !== false && this.occ.boxes.length > 0;
    const hazeD = 28, hazeF = 110;
    for (let i = 0; i < n; i++) {
      p.fromBufferAttribute(pos, i);
      b.copy(base);
      o.tint?.(p, b);
      let s = vary * (1 + (o.jitter ?? 0) * (r() - 0.5) * 2);
      if (hueShift) b.offsetHSL(hueShift * 0.1, 0, 0);
      c.copy(b).multiplyScalar(s);
      col.set([c.r, c.g, c.b], i * 3);
      if (o.flat) {
        light.set([1, 1, 1], i * 3);
        dir.set([0, 0, 0, 1], i * 4);
        continue;
      }
      N.fromBufferAttribute(nor, i).normalize();
      // AO
      let ao = 1;
      if (o.ao) ao *= 0.45 + 0.55 * THREE.MathUtils.smoothstep(p.y - o.ao[0], 0, o.ao[1]);
      if (o.aoFn) ao *= o.aoFn(p, N);
      // bỏ qua AO tia cho vật ở xa (đồi) để nướng nhanh
      const far = Math.hypot(p.x - HOME.x, p.z - HOME.z) > 45;
      if (useRay && !far) {
        const R = 1.3;
        const boxes = this.occ.near(p, R, this.nearB);
        if (boxes.length) {
          t1.set(Math.abs(N.y) < 0.9 ? 0 : 1, Math.abs(N.y) < 0.9 ? 1 : 0, 0).cross(N).normalize();
          t2.crossVectors(N, t1);
          org.copy(p).addScaledVector(N, 0.012);
          let occl = 0;
          for (const D of AO_DIRS) {
            ray.set(0, 0, 0).addScaledVector(t1, D.x).addScaledVector(t2, D.y).addScaledVector(N, D.z);
            let best = R;
            for (const bx of boxes) {
              const t = rayBox(org, ray, bx, best);
              if (t >= 0 && t < best) best = t;
            }
            if (best < R) occl += Math.pow(1 - best / R, 0.6);
          }
          ao *= 1 - 0.85 * (occl / AO_DIRS.length);
        }
      }
      // trời + ráng chiều
      L.copy(AMB).multiplyScalar(ao);
      const skyK = (0.5 + 0.5 * N.y) * ao;
      L.add(tmp.copy(SKY).multiplyScalar(skyK));
      const duskK = Math.max(0, N.dot(SUN)) * ao;
      L.add(tmp.copy(DUSK).multiplyScalar(duskK));
      // ánh trăng: một hướng, lạnh; mặt quay về trăng sáng bạc nhẹ, có vệt bóng loáng theo trăng
      const moonK = Math.max(0, N.dot(MOON)) * ao;
      L.add(tmp.copy(MOONC).multiplyScalar(moonK));
      let total = lum(L) + 1e-4;
      acc.set(0, lum(SKY) * skyK * 0.6, 0).addScaledVector(SUN, lum(DUSK) * duskK).addScaledVector(MOON, lum(MOONC) * moonK * 1.6);
      const aoL = Math.sqrt(ao);
      for (const u of near) {
        d.subVectors(u.p, p);
        const dist = d.length() || 1e-3;
        if (dist > u.r) continue;
        d.divideScalar(dist);
        const f = Math.max(0, N.dot(d));
        let k = (u.k * (0.12 + 0.88 * f)) / (1 + dist * dist * 0.6);
        k *= THREE.MathUtils.smoothstep(u.r - dist, 0, u.r * 0.4);
        if (u.dir && u.cone !== undefined) {
          const cs = -d.dot(u.dir);
          k *= THREE.MathUtils.smoothstep(cs, u.cone, u.cone + (1 - u.cone) * 0.5);
        }
        k *= aoL;
        if (k < 1e-4) continue;
        L.add(tmp.copy(u.c).multiplyScalar(k));
        const l = lum(u.c) * k;
        total += l;
        acc.addScaledVector(d, l * f);
      }
      // sương mù xa: nướng luôn vào để vật xa mờ dần (shader cộng thêm màu sương)
      const fogK = THREE.MathUtils.smoothstep(Math.hypot(p.x - HOME.x, p.z - HOME.z), hazeD, hazeF) * 0.72;
      L.multiplyScalar(1 - fogK * 0.3);
      light.set([L.r, L.g, L.b], i * 3);
      const strength = Math.min(1, acc.length() / total) * (o.dirK ?? 1);
      if (acc.lengthSq() > 1e-12) acc.normalize().multiplyScalar(strength);
      dir.set([acc.x, acc.y, acc.z, ao], i * 4);
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("bakeLight", new THREE.BufferAttribute(light, 3));
    g.setAttribute("bakeDir", new THREE.BufferAttribute(dir, 4));
    return g;
  }

  /** nướng cả nhóm theo lát thời gian để không làm khựng khung hình */
  async finish(bin: Bin, yieldFn: () => Promise<void>) {
    const out: THREE.BufferGeometry[] = [];
    for (const p of bin.parts) {
      out.push(this.bake(p));
      await yieldFn();
    }
    const g = out.length ? mergeGeometries(out) : new THREE.BufferGeometry();
    for (const p of out) p.dispose();
    bin.parts = [];
    return g;
  }
}

/**
 * tạo hàm nhường luồng: làm một lát rồi nhả cho trình duyệt vẽ khung hình. Lát dài ra theo thời gian
 * một khung hình thật (máy yếu vẽ chậm thì làm nhiều hơn mỗi lát để không kéo dài mãi).
 */
export function slicer(min = 10) {
  let t0 = performance.now(), budget = min;
  return async () => {
    const now = performance.now();
    if (now - t0 < budget) return;
    await new Promise<void>((r) => setTimeout(r, 0));
    const gap = performance.now() - now;
    budget = Math.min(250, Math.max(min, gap * 0.6));
    t0 = performance.now();
  };
}

/** UV ngẫu nhiên cho từng phiến để vân đá không lặp */
export function shiftUV(g: THREE.BufferGeometry, r: () => number, span = 4) {
  const uv = g.getAttribute("uv");
  const du = r() * span, dv = r() * span;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + du, uv.getY(i) + dv);
  return g;
}
