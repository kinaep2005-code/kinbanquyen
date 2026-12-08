import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { DOOR_X, type Room } from "./layout";
import { horizonTexture, lawnTexture, rng, terraceTexture } from "./textures";

/*
 * Sân vườn biệt thự lúc chạng vạng, nhìn qua vách kính: sân hiên lát đá, hồ bơi sáng đèn, hàng rào cây,
 * cây lớn có đèn rọi gốc, lối đi có đèn trụ, đồi và rừng cây xa ở chân trời, trời xanh tím có ráng chiều.
 * Ánh sáng ngoài vườn "nướng" sẵn vào màu đỉnh (không dùng đèn thật) nên gần như không tốn GPU.
 */

const TERRACE = 3.4; // bề rộng sân hiên ngoài vách kính
const LAWN_Y = -0.16;
const SUN = new THREE.Vector3(1, 0.12, -0.45).normalize(); // phía ráng chiều

/* ---------- nướng ánh sáng vào màu đỉnh ---------- */
type Uplight = { p: THREE.Vector3; k: number };
const AMB = new THREE.Color(0.09, 0.105, 0.16);
const SKY = new THREE.Color(0.2, 0.24, 0.34);
const DUSK = new THREE.Color(0.3, 0.17, 0.09);
const WARM = new THREE.Color(1.0, 0.68, 0.38);
const HAZE = new THREE.Color(0.05, 0.065, 0.12);
const HOME = new THREE.Vector3(0, 0, 0); // tâm nhà, đặt lại theo phòng trước khi dựng vườn

function bake(geo: THREE.BufferGeometry, base: THREE.Color, opts: { center?: THREE.Vector3; ups?: Uplight[]; jitter?: number; seed?: number; ao?: number; flowers?: THREE.Color } = {}) {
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
      light.add(c.copy(WARM).multiplyScalar((u.k * (0.25 + 0.75 * facing)) / (1 + dist * dist * 0.35)));
    }
    let ao = 1;
    if (opts.center) ao = 1 - (opts.ao ?? 0.45) * (0.5 - 0.5 * n.dot(d.subVectors(p, opts.center).normalize()));
    const j = 1 + ((opts.jitter ?? 0.18) * (r() - 0.5)) * 2;
    c.copy(opts.flowers && r() < 0.16 ? opts.flowers : base).multiply(light).multiplyScalar(ao * j);
    // xa thì nhạt dần vào màu trời (phối cảnh không khí)
    const far = THREE.MathUtils.smoothstep(Math.hypot(p.x - HOME.x, p.z - HOME.z), 18, 70);
    c.lerp(HAZE, far * 0.85);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return geo;
}

const lin = (hex: string) => new THREE.Color(hex); // THREE.Color đọc mã hex như sRGB rồi đổi sang tuyến tính

/** khối lá: cầu nhiều mặt méo ngẫu nhiên, bóng mượt */
function blob(r: number, detail: number, seed: number, s: [number, number, number] = [1, 1, 1]) {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(r, detail);
  g.deleteAttribute("uv");
  g.deleteAttribute("normal");
  g = mergeVertices(g);
  const pos = g.getAttribute("position");
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const h = Math.sin(v.x * 12.9898 + v.y * 78.233 + v.z * 37.719 + seed) * 43758.5453;
    const k = 1 + ((h - Math.floor(h)) - 0.5) * 0.32;
    pos.setXYZ(i, v.x * k * s[0], v.y * k * s[1], v.z * k * s[2]);
  }
  g.computeVertexNormals();
  return g;
}

function cyl(r0: number, r1: number, h: number, seg = 8) {
  const g = new THREE.CylinderGeometry(r0, r1, h, seg, 1);
  g.deleteAttribute("uv");
  return g;
}

type Tree = { x: number; z: number; kind: "round" | "cypress" | "low"; s: number; lit: boolean; seed: number; far?: boolean };

/** chùm lá vẽ sẵn (nền trong suốt, lá gần trắng để màu đỉnh nhuộm xanh) dán lên các tấm lá nhỏ */
let leafTex: THREE.CanvasTexture | null = null;
export function leafTexture() {
  if (leafTex) return leafTex;
  const r = rng(53);
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const x = c.getContext("2d")!;
  for (let i = 0; i < 260; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * S * 0.42;
    const px = S / 2 + Math.cos(a) * d, py = S / 2 + Math.sin(a) * d;
    const len = 16 + r() * 18;
    x.save();
    x.translate(px, py);
    x.rotate(r() * Math.PI * 2);
    const l = 62 + r() * 38;
    x.fillStyle = `hsl(${85 + r() * 30},${18 + r() * 22}%,${l}%)`;
    x.beginPath();
    x.ellipse(0, 0, len * 0.5, len * 0.2, 0, 0, Math.PI * 2);
    x.fill();
    x.strokeStyle = `hsla(90,20%,${l - 25}%,0.6)`;
    x.lineWidth = 1;
    x.beginPath(); x.moveTo(-len * 0.5, 0); x.lineTo(len * 0.5, 0); x.stroke();
    x.restore();
  }
  leafTex = new THREE.CanvasTexture(c);
  leafTex.colorSpace = THREE.SRGBColorSpace;
  leafTex.anisotropy = 4;
  return leafTex;
}

/**
 * Tán lá: nhiều tấm lá nhỏ xoay ngẫu nhiên trong một khối elip. Pháp tuyến đặt theo hướng từ tâm
 * tán ra ngoài nên ánh sáng nướng vào trông như một khối tròn đầy đặn, không thấy từng tấm phẳng.
 */
/** Các tấm lá (chưa tô màu) trong một khối elip; pháp tuyến hướng từ tâm tán ra ngoài. */
export function leafCards(center: THREE.Vector3, rad: [number, number, number], count: number, size: number, seed: number) {
  const r = rng(seed);
  const out: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    // điểm trong elip, dồn ra gần bề mặt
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

/**
 * Tán lá: nhiều tấm lá nhỏ xoay ngẫu nhiên trong một khối elip. Pháp tuyến đặt theo hướng từ tâm
 * tán ra ngoài nên ánh sáng nướng vào trông như một khối tròn đầy đặn, không thấy từng tấm phẳng.
 */
function crown(out: THREE.BufferGeometry[], center: THREE.Vector3, rad: [number, number, number], count: number, size: number, base: THREE.Color, ups: Uplight[], seed: number, flowers?: THREE.Color) {
  const r = rng(seed + 7);
  leafCards(center, rad, count, size, seed).forEach((g, i) => out.push(bake(g, flowers && r() < 0.18 ? flowers : base, { ups, seed: seed * 31 + i, jitter: 0.35 })));
}

/** Dựng cả rừng cây: thân + lõi tán (một khối), lá (một khối có ảnh lá) → chỉ vài lần vẽ. */
function buildTrees(trees: Tree[]) {
  const leaves: THREE.BufferGeometry[] = [];
  const solid: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4();
  for (const t of trees) {
    const r = rng(t.seed);
    const ups: Uplight[] = t.lit ? [{ p: new THREE.Vector3(t.x + 0.6, 0.1, t.z + 0.4), k: 2.4 }, { p: new THREE.Vector3(t.x - 0.5, 0.1, t.z - 0.5), k: 1.5 }] : [];
    const hue = r();
    const green = lin(t.kind === "cypress" ? "#2c4626" : hue < 0.33 ? "#4a6b32" : hue < 0.66 ? "#3e6232" : "#5a7438");
    const dark = green.clone().multiplyScalar(0.45);
    const detail = t.lit ? 3 : t.far ? 0.6 : 1;
    if (t.kind === "cypress") {
      const h = 5.2 * t.s;
      const c = new THREE.Vector3(t.x, 0.7 + h / 2, t.z);
      solid.push(bake(cyl(0.07 * t.s, 0.12 * t.s, 1.2).applyMatrix4(m.makeTranslation(t.x, 0.6, t.z)), lin("#4a3a2c"), { ups }));
      solid.push(bake(blob(1, 1, t.seed, [0.45 * t.s, h * 0.45, 0.45 * t.s]).applyMatrix4(m.makeTranslation(c.x, c.y, c.z)), dark, { center: c, ups }));
      crown(leaves, c, [0.6 * t.s, h * 0.5, 0.6 * t.s], Math.round(30 * detail), 0.75 * t.s, green, ups, t.seed);
      continue;
    }
    const low = t.kind === "low";
    const th = (low ? 0.6 : 1.5) * t.s;
    const cr = (low ? 1.0 : 2.2) * t.s;
    const c = new THREE.Vector3(t.x, th + cr * 0.8, t.z);
    solid.push(bake(cyl(0.09 * t.s, 0.18 * t.s, th + cr * 0.6, 9).applyMatrix4(m.makeTranslation(t.x, (th + cr * 0.6) / 2, t.z)), lin("#5a4532"), { ups }));
    solid.push(bake(blob(1, 1, t.seed, [cr * 0.78, cr * (low ? 0.5 : 0.62), cr * 0.78]).applyMatrix4(m.makeTranslation(c.x, c.y, c.z)), dark, { center: c, ups }));
    crown(leaves, c, [cr, cr * (low ? 0.62 : 0.82), cr], Math.round((low ? 30 : 56) * detail), (low ? 0.8 : 1.25) * t.s, green, ups, t.seed,
      low && hue > 0.45 ? lin("#e05595") : undefined);
  }
  return { leaves: mergeGeometries(leaves), solid: mergeGeometries(solid.map((g) => (g.index ? g : mergeVertices(g)))) };
}

/** hàng rào cây xén thấp: lõi khối bo + lá phủ ngoài */
function buildHedges(runs: { x0: number; z0: number; x1: number; z1: number; h: number }[], ups: Uplight[]) {
  const leaves: THREE.BufferGeometry[] = [];
  const solid: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4();
  let seed = 5;
  const green = lin("#3a5c2e");
  for (const run of runs) {
    const len = Math.hypot(run.x1 - run.x0, run.z1 - run.z0);
    const n = Math.max(1, Math.round(len / 1.2));
    const yaw = Math.atan2(-(run.z1 - run.z0), run.x1 - run.x0);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const c = new THREE.Vector3(run.x0 + (run.x1 - run.x0) * t, LAWN_Y + run.h / 2, run.z0 + (run.z1 - run.z0) * t);
      const hl = (len / n) * 0.62;
      solid.push(bake(blob(1, 1, seed++, [hl, run.h / 2, 0.42]).applyMatrix4(m.makeRotationY(yaw)).applyMatrix4(m.makeTranslation(c.x, c.y, c.z)), green.clone().multiplyScalar(0.5), { center: c, ups }));
      const part: THREE.BufferGeometry[] = [];
      crown(part, new THREE.Vector3(), [hl * 1.05, run.h * 0.55, 0.5], 22, 0.55, green, [], seed);
      for (const g of part) {
        g.applyMatrix4(m.makeRotationY(yaw)).applyMatrix4(m.makeTranslation(c.x, c.y, c.z));
        leaves.push(bake(g, green, { ups, seed: seed++, jitter: 0.35 }));
      }
    }
  }
  return { leaves: mergeGeometries(leaves), solid: mergeGeometries(solid) };
}

/* ---------- trời chạng vạng ---------- */
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: { sun: { value: new THREE.Vector3(1, 0, -0.45).normalize() } },
  vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform vec3 sun; varying vec3 vDir;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main(){
      vec3 d = normalize(vDir);
      float h = d.y;
      vec3 zen = vec3(0.010, 0.024, 0.070), mid = vec3(0.045, 0.085, 0.20), hor = vec3(0.11, 0.14, 0.27), glow = vec3(1.0, 0.42, 0.16);
      vec3 c = mix(hor, mid, smoothstep(0.0, 0.22, h));
      c = mix(c, zen, smoothstep(0.22, 0.85, h));
      float sa = max(0.0, dot(normalize(vec3(d.x, 0.0, d.z)), sun));
      c += glow * pow(sa, 7.0) * exp(-max(h, 0.0) * 10.0) * 0.9;
      c += vec3(0.4, 0.22, 0.1) * pow(sa, 3.0) * exp(-max(h, 0.0) * 6.0) * 0.3;
      // sao: chỉ ở trên cao, phía xa ráng chiều
      vec2 g = vec2(atan(d.z, d.x) * 120.0, h * 240.0);
      float s = hash(floor(g));
      float star = step(0.9965, s) * smoothstep(0.25, 0.7, h) * (1.0 - pow(sa, 3.0));
      c += vec3(star) * (0.6 + 0.4 * hash(floor(g) + 3.1));
      if (h < 0.0) c = hor * 0.35;
      gl_FragColor = vec4(c, 1.0);
    }`,
});

/* ---------- hồ bơi ---------- */
function poolMat(w: number, d: number) {
  return new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, size: { value: new THREE.Vector2(w, d) } },
    vertexShader: `varying vec2 vP; void main(){ vP = (uv - 0.5); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform float time; uniform vec2 size; varying vec2 vP;
      void main(){
        vec2 p = vP * size;
        float w = sin(p.x * 3.1 + time * 1.2) * sin(p.y * 2.3 - time * 0.9) + 0.6 * sin((p.x + p.y) * 4.7 + time * 1.7);
        float caust = pow(1.0 - abs(sin(p.x * 2.2 + sin(p.y * 1.7 + time) * 1.4 + time * 0.6) * sin(p.y * 2.6 - time * 0.8)), 6.0);
        vec2 e = (size * 0.5 - abs(p));
        float edge = exp(-min(e.x, e.y) * 1.6);
        vec3 deep = vec3(0.012, 0.13, 0.19), lit = vec3(0.06, 0.48, 0.58);
        vec3 c = mix(deep, lit, clamp(0.3 + 0.12 * w + 0.55 * edge, 0.0, 1.0));
        c += vec3(0.25, 0.7, 0.75) * caust * 0.12;
        c += vec3(0.05, 0.07, 0.12) * (0.5 + 0.5 * w) * 0.4;   // trời phản chiếu lăn tăn
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
}

/* ---------- cả khu vườn ---------- */
export function Garden({ room }: { room: Room }) {
  const data = useMemo(() => {
    const r = rng(41);
    const cx = (room.x0 + room.x1) / 2;
    const cz = (room.z0 + room.z1) / 2;
    const tx = room.x1 + TERRACE; // mép ngoài sân hiên bên phải
    const tz = room.z1 + TERRACE; // mép ngoài sân hiên phía trước
    const pool = { x0: tx + 1.2, x1: tx + 5.2, z0: room.z0 + 1.5, z1: room.z1 - 1.0 };
    const hedgeX = pool.x1 + 2.0;

    // đèn trụ sân vườn
    const lamps: { x: number; z: number }[] = [];
    for (let z = tz + 2.5; z < tz + 26; z += 4.2) for (const s of [-1, 1]) lamps.push({ x: DOOR_X + s * 2.25, z });
    for (let z = pool.z0; z <= pool.z1 + 0.01; z += (pool.z1 - pool.z0) / 3) lamps.push({ x: pool.x1 + 1.0, z });

    // cây: vài cây lớn có đèn rọi gốc gần nhà, còn lại rải ngẫu nhiên ra xa
    const trees: Tree[] = [
      { x: hedgeX + 2.6, z: room.z0 + 2.5, kind: "round", s: 1.35, lit: true, seed: 101 },
      { x: hedgeX + 3.2, z: (room.z0 + room.z1) / 2 + 1, kind: "round", s: 1.2, lit: true, seed: 102 },
      { x: hedgeX + 2.4, z: room.z1 - 1.5, kind: "round", s: 1.45, lit: true, seed: 103 },
      { x: DOOR_X - 6.5, z: tz + 5.5, kind: "round", s: 1.3, lit: true, seed: 104 },
      { x: DOOR_X + 7.5, z: tz + 6.5, kind: "round", s: 1.25, lit: true, seed: 105 },
      { x: room.x0 + 1.5, z: tz + 4.5, kind: "round", s: 1.15, lit: true, seed: 106 },
      { x: tx + 3.0, z: tz + 3.0, kind: "low", s: 1.2, lit: true, seed: 107 },
    ];
    for (let z = room.z0 + 1; z < room.z1 + 1; z += 3.2) trees.push({ x: hedgeX + 0.9 + r() * 0.3, z: z + r(), kind: "cypress", s: 0.9 + r() * 0.25, lit: false, seed: 200 + Math.floor(z * 10) });
    let tries = 0;
    while (trees.length < 70 && tries++ < 2000) {
      const x = cx - 45 + r() * 100;
      const z = cz - 30 + r() * 85;
      const outsideRight = x > hedgeX + 5;
      const outsideFront = z > tz + 9;
      if (!outsideRight && !outsideFront) continue;
      if (Math.abs(x - DOOR_X) < 4 && z < tz + 30) continue; // chừa lối đi
      if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 3.6)) continue;
      const k = r();
      trees.push({ x, z, kind: k < 0.22 ? "cypress" : k < 0.36 ? "low" : "round", s: 0.9 + r() * 0.7, lit: false, seed: 300 + trees.length });
    }
    // hàng rừng dày ở xa che kín chân trời phía vườn
    for (let i = 0; i < 46; i++) {
      const a = -0.35 * Math.PI + (i / 45) * Math.PI * 1.35 + (r() - 0.5) * 0.04; // từ phía sau-phải vòng qua trước, sang trái
      const d = 44 + r() * 10;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (x < room.x0 - 6 && z < room.z1 + 6) continue;
      trees.push({ x, z, kind: r() < 0.25 ? "cypress" : "round", s: 1.6 + r() * 0.9, lit: false, seed: 600 + i, far: true });
    }
    HOME.set(cx, 0, cz);
    const built = buildTrees(trees);

    const ups: Uplight[] = lamps.map((l) => ({ p: new THREE.Vector3(l.x, 0.7, l.z), k: 0.8 }));
    const hedges = buildHedges(
      [
        { x0: pool.x1 + 0.6, z0: room.z0 - 0.5, x1: pool.x1 + 0.6, z1: room.z1 + 1.2, h: 0.9 },
        { x0: tx + 0.4, z0: tz + 0.6, x1: DOOR_X + 3.4, z1: tz + 0.6, h: 0.7 },
        { x0: DOOR_X - 3.4, z0: tz + 0.6, x1: room.x0 - 2, z1: tz + 0.6, h: 0.7 },
      ],
      ups,
    );

    const size = 160;
    const lawnLamps = [
      ...lamps.map((l) => ({ ...l, r: 3.2, a: 0.32 })),
      ...trees.filter((t) => t.lit).map((t) => ({ x: t.x, z: t.z, r: 3.8, a: 0.22 })),
      // ánh đèn trong nhà hắt ra qua vách kính
      ...Array.from({ length: 8 }, (_, i) => ({ x: room.x1 + 2, z: room.z0 + ((room.z1 - room.z0) * (i + 0.5)) / 8, r: 5, a: 0.06 })),
    ];
    const lawn = lawnTexture(size, lawnLamps, cx, cz);
    return { cx, cz, tx, tz, pool, lamps, built, hedges, lawn, size, trees };
  }, [room]);

  const { cx, cz, tx, tz, pool } = data;
  const pm = useMemo(() => poolMat(pool.x1 - pool.x0, pool.z1 - pool.z0), [pool]);
  useFrame((_, dt) => void (pm.uniforms.time.value += dt));
  useEffect(() => () => {
    data.built.leaves.dispose();
    data.built.solid.dispose();
    data.hedges.leaves.dispose();
    data.hedges.solid.dispose();
    data.lawn.dispose();
    pm.dispose();
  }, [data, pm]);

  const terrace = useMemo(() => {
    // sân hiên: đá kem, sáng ấm sát vách kính (ánh đèn trong nhà hắt ra), tối dần ra ngoài
    const mk = (w: number, d: number, glassAxis: "x" | "z") => {
      const g = new THREE.PlaneGeometry(w, d, 24, 24);
      const uv = g.getAttribute("uv");
      const col = new Float32Array(uv.count * 3);
      for (let i = 0; i < uv.count; i++) {
        const t = glassAxis === "x" ? uv.getX(i) : 1 - uv.getY(i); // 0 = sát kính
        const k = 0.16 + 0.55 * Math.exp(-t * (glassAxis === "x" ? w : d) * 0.9);
        col.set([k * 1.0, k * 0.86, k * 0.7], i * 3);
      }
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      return g;
    };
    const tex = (w: number, d: number) => {
      const t = terraceTexture().clone();
      t.repeat.set(w / 3, d / 3);
      t.needsUpdate = true;
      return t;
    };
    const rightD = room.z1 - room.z0 + 2; // góc trước-phải thuộc dải sân phía trước
    const frontW = tx - (room.x0 - 2);
    return {
      right: { g: mk(TERRACE, rightD, "x"), t: tex(TERRACE, rightD), pos: [room.x1 + TERRACE / 2, 0, room.z0 - 2 + rightD / 2] as const },
      front: { g: mk(frontW, TERRACE, "z"), t: tex(frontW, TERRACE), pos: [room.x0 - 2 + frontW / 2, 0, room.z1 + TERRACE / 2] as const },
      path: { t: tex(3.4, 26) },
      deck: { t: tex(pool.x1 - pool.x0 + 2.4, pool.z1 - pool.z0 + 2.4) },
    };
  }, [room, tx, tz, pool]);

  const leafMat = useMemo(() => new THREE.MeshBasicMaterial({ map: leafTexture(), alphaTest: 0.4, alphaToCoverage: true, vertexColors: true, side: THREE.DoubleSide }), []);
  const lampHead = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.3, 1.3), toneMapped: false }), []);
  const lampPost = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(0.02, 0.02, 0.022) }), []);
  const upGlow = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3, 1.8), toneMapped: false }), []);
  const poolLight = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 2.6, 3.0), toneMapped: false }), []);
  const stoneDark = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(0.13, 0.12, 0.11) }), []);
  const horizon = useMemo(() => {
    const t = horizonTexture().clone();
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.set(2, 1);
    t.needsUpdate = true;
    return t;
  }, []);
  const poolW = pool.x1 - pool.x0;
  const poolD = pool.z1 - pool.z0;

  return (
    <group>
      <mesh material={skyMat} position={[cx, 0, cz]} renderOrder={-10}>
        <sphereGeometry args={[110, 32, 16]} />
      </mesh>
      <mesh position={[cx, 5, cz]} renderOrder={-9}>
        <cylinderGeometry args={[78, 78, 22, 96, 1, true]} />
        <meshBasicMaterial map={horizon} transparent side={THREE.BackSide} depthWrite={false} color={[0.55, 0.62, 0.8]} />
      </mesh>

      {/* thảm cỏ (thấp hơn nền nhà một bậc) */}
      <mesh rotation-x={-Math.PI / 2} position={[cx, LAWN_Y, cz]}>
        <planeGeometry args={[data.size, data.size]} />
        <meshBasicMaterial map={data.lawn} color={[0.3, 0.36, 0.42]} />
      </mesh>

      {/* sân hiên lát đá ngoài vách kính + thành bậc xuống cỏ */}
      {[terrace.right, terrace.front].map((t, i) => (
        <mesh key={i} geometry={t.g} rotation-x={-Math.PI / 2} position={[t.pos[0], -0.002, t.pos[2]]}>
          <meshBasicMaterial map={t.t} vertexColors />
        </mesh>
      ))}
      <mesh material={stoneDark} position={[tx, LAWN_Y / 2, (room.z0 - 2 + tz) / 2]}><boxGeometry args={[0.04, -LAWN_Y, tz - room.z0 + 2]} /></mesh>
      <mesh material={stoneDark} position={[(room.x0 - 2 + tx) / 2, LAWN_Y / 2, tz]}><boxGeometry args={[tx - room.x0 + 2, -LAWN_Y, 0.04]} /></mesh>

      {/* lối đi lát đá từ cửa trượt ra vườn */}
      <mesh rotation-x={-Math.PI / 2} position={[DOOR_X, LAWN_Y + 0.01, tz + 13]}>
        <planeGeometry args={[3.4, 26]} />
        <meshBasicMaterial map={terrace.path.t} color={[0.32, 0.29, 0.25]} />
      </mesh>

      {/* hồ bơi: sàn đá quanh hồ, mặt nước, đèn dưới nước */}
      <mesh rotation-x={-Math.PI / 2} position={[(pool.x0 + pool.x1) / 2, LAWN_Y + 0.012, (pool.z0 + pool.z1) / 2]}>
        <planeGeometry args={[poolW + 2.4, poolD + 2.4]} />
        <meshBasicMaterial map={terrace.deck.t} color={[0.36, 0.33, 0.3]} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[(pool.x0 + pool.x1) / 2, LAWN_Y + 0.02, (pool.z0 + pool.z1) / 2]} material={pm}>
        <planeGeometry args={[poolW, poolD]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} material={stoneDark} position={[(pool.x0 + pool.x1) / 2 + (s * (poolW + 0.2)) / 2, LAWN_Y + 0.05, (pool.z0 + pool.z1) / 2]}>
          <boxGeometry args={[0.2, 0.08, poolD + 0.4]} />
        </mesh>
      ))}
      {Array.from({ length: 6 }, (_, i) => (
        <mesh key={i} material={poolLight} position={[pool.x0 + 0.02, LAWN_Y + 0.01, pool.z0 + ((i + 0.5) * poolD) / 6]} rotation-y={Math.PI / 2}>
          <circleGeometry args={[0.09, 16]} />
        </mesh>
      ))}

      {/* cây, hàng rào cây */}
      <mesh geometry={data.built.solid}><meshBasicMaterial vertexColors /></mesh>
      <mesh geometry={data.hedges.solid}><meshBasicMaterial vertexColors /></mesh>
      <mesh geometry={data.built.leaves} material={leafMat} />
      <mesh geometry={data.hedges.leaves} material={leafMat} />

      {/* đèn trụ và đèn rọi gốc cây */}
      {data.lamps.map((l, i) => (
        <group key={i} position={[l.x, LAWN_Y, l.z]}>
          <mesh material={lampPost} position-y={0.35}><cylinderGeometry args={[0.06, 0.07, 0.7, 12]} /></mesh>
          <mesh material={lampHead} position-y={0.62}><cylinderGeometry args={[0.062, 0.062, 0.08, 12]} /></mesh>
        </group>
      ))}
      {data.trees.filter((t) => t.lit).map((t, i) => (
        <mesh key={i} material={upGlow} position={[t.x + 0.6, LAWN_Y + 0.02, t.z + 0.4]} rotation-x={-Math.PI / 2}>
          <circleGeometry args={[0.07, 12]} />
        </mesh>
      ))}
    </group>
  );
}
