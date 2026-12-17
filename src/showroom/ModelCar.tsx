import { useEffect, useState } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { DETAIL_LAYER } from "./garage/layout";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { convertFileSrc } from "@tauri-apps/api/core";
import { Car } from "./Car";

/** Chiều dài chuẩn (bằng xe tự dựng) để mọi mẫu xe nhập vào đều vừa bục. */
const TARGET_LENGTH = 4.5;

let draco: DRACOLoader | null = null;
function getDraco() {
  if (!draco) {
    draco = new DRACOLoader();
    draco.setDecoderPath("/draco/"); // file giải nén đi kèm app, không cần mạng
  }
  return draco;
}

const isFsPath = (p: string) => !/^(https?:|data:|blob:|\/)/.test(p);

/**
 * Mỗi mẫu xe một loader riêng. Với file trên máy (glTF kèm scene.bin + textures/), đường dẫn
 * kiểu asset://... gói cả thư mục vào một đoạn, nên phải tự nối lại đường dẫn cho các file phụ.
 */
function makeLoader(path: string, mainUrl: string) {
  const manager = new THREE.LoadingManager();
  if (isFsPath(path)) {
    const sep = path.includes("\\") ? "\\" : "/";
    const dir = path.slice(0, path.lastIndexOf(sep));
    const base = THREE.LoaderUtils.extractUrlBase(mainUrl);
    manager.setURLModifier((url) => {
      if (url === mainUrl || !url.startsWith(base)) return url;
      const rel = decodeURIComponent(url.slice(base.length));
      return convertFileSrc(dir + sep + rel.split("/").join(sep));
    });
  }
  const l = new GLTFLoader(manager);
  l.setDRACOLoader(getDraco());
  l.setMeshoptDecoder(MeshoptDecoder);
  return l;
}

const cache = new Map<string, Promise<GLTF>>();
function loadModel(path: string) {
  let p = cache.get(path);
  if (!p) {
    const url = isFsPath(path) ? convertFileSrc(path) : path;
    p = makeLoader(path, url).loadAsync(url);
    cache.set(path, p);
    p.catch(() => cache.delete(path));
  }
  return p;
}

/** Kính kiểu "transmission" rất tốn GPU; đổi sang kính trong suốt thường cho showroom mượt. */
function lightenGlass(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      const pm = mat as THREE.MeshPhysicalMaterial;
      if (pm.transmission > 0) {
        pm.transmission = 0;
        pm.transparent = true;
        pm.opacity = Math.min(pm.opacity, 0.35);
        pm.depthWrite = false;
        pm.roughness = Math.min(pm.roughness, 0.08);
        pm.needsUpdate = true;
      }
    }
  });
}

/** Vị trí cụm đèn pha (trái, phải) và đèn hậu (trái, phải) trong hệ tọa độ xe đã chuẩn hóa. */
export type LightSpots = {
  head: THREE.Vector3[];
  tail: THREE.Vector3[];
  /** cỡ cụm đèn pha / đèn hậu (đường kính gần đúng) để quầng sáng vừa với đèn */
  headSize: number;
  tailSize: number;
  found: boolean;
};

const LIGHT_NAME = /light|lamp|\bled|drl|lens|xenon|bulb|blinker|indicator|scheinwerfer/i;
const NOT_LIGHT = /bucket|interior|cabin|dash|mirror|window|brake_?disc|tire|wheel/i;
const HEAD_NAME = /head_?light|headlamp|front_?light|front_?lamp|scheinwerfer|xenon|drl/i;
const TAIL_NAME = /tail_?light|taillamp|rear_?light|rear_?lamp|brake_?light|stop_?light|outer_?red/i;
/** phần bên trong cụm đèn (chóa, vỏ, bóng LED) — thường là một mảnh lớn có texture chi tiết */
const INNER_NAME = /bucket|housing|reflector|projector/i;
const cellKey = (iy: number, iz: number) => (iy + 4096) * 8192 + (iz + 4096);

function pct(a: number[], p: number) {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
}

type Pixels = { w: number; h: number; data: Uint8ClampedArray } | null;
const pixelCache = new WeakMap<THREE.Texture, Pixels>();
/** Đọc điểm ảnh của texture (thu nhỏ còn tối đa 512 px) để biết chỗ nào trên mẫu xe phát sáng. */
function pixels(t: THREE.Texture): Pixels {
  if (pixelCache.has(t)) return pixelCache.get(t)!;
  let r: Pixels = null;
  try {
    const img = t.image as CanvasImageSource & { width: number; height: number };
    if (img?.width && img?.height) {
      const w = Math.min(512, img.width);
      const h = Math.min(512, img.height);
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0, w, h);
      r = { w, h, data: ctx.getImageData(0, 0, w, h).data };
    }
  } catch {
    r = null;
  }
  pixelCache.set(t, r);
  return r;
}

/**
 * Ảnh chiếu nhìn thẳng vào đầu xe (hoặc đuôi xe), chia ô ~2 cm: tô các ô bị mặt đèn che,
 * mỗi ô nhớ điểm nhô ra xa nhất theo chiều dọc xe. Nhờ tô theo mặt (không theo đỉnh) nên
 * cụm đèn nào nhìn to thì nặng ký hơn, không bị lệch về chỗ có nhiều chi tiết nhỏ.
 */
type Cell = { k: number; iy: number; iz: number; x: number };
/** Một mặt tam giác của mẫu xe: mảnh nào, 3 đỉnh nào, rơi vào những ô nào của ảnh chiếu. */
type TriRef = { mesh: THREE.Mesh; i: [number, number, number]; keys: [number, number, number] };

class FrontView {
  cells = new Map<number, Cell>();
  refs: TriRef[] = [];
  constructor(private res: number, private head: boolean) {}
  private mark(iy: number, iz: number, x: number) {
    const k = (iy + 4096) * 8192 + (iz + 4096);
    const c = this.cells.get(k);
    if (!c) this.cells.set(k, { k, iy, iz, x });
    else if (this.head ? x > c.x : x < c.x) c.x = x;
    return k;
  }
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, ref?: Omit<TriRef, "keys">) {
    const r = this.res;
    const x = this.head ? Math.max(a.x, b.x, c.x) : Math.min(a.x, b.x, c.x);
    const keys = [a, b, c].map((p) => this.mark(Math.floor(p.y / r), Math.floor(p.z / r), x)) as TriRef["keys"];
    if (ref) this.refs.push({ ...ref, keys });
    const y0 = Math.floor(Math.min(a.y, b.y, c.y) / r), y1 = Math.floor(Math.max(a.y, b.y, c.y) / r);
    const z0 = Math.floor(Math.min(a.z, b.z, c.z) / r), z1 = Math.floor(Math.max(a.z, b.z, c.z) / r);
    if ((y1 - y0 + 1) * (z1 - z0 + 1) > 4000) return; // mặt quá to: chắc không phải đèn
    const d = (b.z - a.z) * (c.y - a.y) - (c.z - a.z) * (b.y - a.y);
    if (Math.abs(d) < 1e-12) return; // mặt nằm nghiêng hẳn, nhìn từ trước chỉ là một đường
    for (let iy = y0; iy <= y1; iy++)
      for (let iz = z0; iz <= z1; iz++) {
        const py = (iy + 0.5) * r, pz = (iz + 0.5) * r;
        const u = ((b.z - pz) * (c.y - py) - (c.z - pz) * (b.y - py)) / d;
        const v = ((c.z - pz) * (a.y - py) - (a.z - pz) * (c.y - py)) / d;
        if (u >= 0 && v >= 0 && u + v <= 1) this.mark(iy, iz, x);
      }
  }
  /**
   * Cụm liền nhau lớn nhất ở mỗi bên xe (trái: z > 0, phải: z < 0). Trước khi gom cụm, gọt mỏng
   * viền một ô để cắt các cầu nối mảnh (đèn pha dính với đèn gầm / xi-nhan qua một dải hẹp),
   * gom xong thì đắp lại viền.
   */
  clusters(all = false) {
    const K = (iy: number, iz: number) => (iy + 4096) * 8192 + (iz + 4096);
    const core = new Map<number, Cell>();
    for (const [k, c] of this.cells) {
      if (this.cells.has(K(c.iy + 1, c.iz)) && this.cells.has(K(c.iy - 1, c.iz)) && this.cells.has(K(c.iy, c.iz + 1)) && this.cells.has(K(c.iy, c.iz - 1)))
        core.set(k, c);
    }
    const largest = (cells: Map<number, Cell>) => {
      const seen = new Set<number>();
      const best: Cell[][] = [[], []];
      for (const [k0, c0] of cells) {
        if (seen.has(k0)) continue;
        seen.add(k0);
        const group = [c0];
        for (let i = 0; i < group.length; i++) {
          const g = group[i];
          for (let dy = -1; dy <= 1; dy++)
            for (let dz = -1; dz <= 1; dz++) {
              const k = K(g.iy + dy, g.iz + dz);
              const n = cells.get(k);
              if (n && !seen.has(k)) {
                seen.add(k);
                group.push(n);
              }
            }
        }
        const side = c0.iz >= 0 ? 0 : 1;
        if (group.length > best[side].length) best[side] = group;
      }
      return best;
    };
    const thin = largest(core);
    const full = largest(this.cells);
    const best = [0, 1].map((side) => {
      // mảnh có tên rõ là đèn pha: lấy hết, kể cả các mảnh rời (kính đèn cong, nhìn từ trước bị đứt đoạn)
      if (all) return [...this.cells.values()].filter((c) => (c.iz >= 0 ? 0 : 1) === side);
      if (thin[side].length < 4) return full[side];
      // đắp lại viền: các ô gốc nằm sát cụm đã gọt
      const keep = new Map<number, Cell>();
      for (const c of thin[side])
        for (let dy = -1; dy <= 1; dy++)
          for (let dz = -1; dz <= 1; dz++) {
            const k = K(c.iy + dy, c.iz + dz);
            const n = this.cells.get(k);
            if (n) keep.set(k, n);
          }
      return [...keep.values()];
    });
    const r = this.res;
    return best.map((g) => {
      if (g.length < 6) return null;
      const ys = g.map((c) => c.iy), zs = g.map((c) => c.iz);
      const y0 = Math.min(...ys), y1 = Math.max(...ys) + 1;
      const z0 = Math.min(...zs), z1 = Math.max(...zs) + 1;
      return {
        p: new THREE.Vector3(pct(g.map((c) => c.x), this.head ? 0.85 : 0.15), ((y0 + y1) / 2) * r, ((z0 + z1) / 2) * r),
        h: (y1 - y0) * r,
        w: (z1 - z0) * r,
        keys: new Set(g.map((c) => c.k)),
      };
    });
  }
}

/** Màu texture tại một điểm UV: 1 = phát sáng trắng (đèn pha), 2 = đỏ (đèn hậu), 0 = tối / màu khác. paint = texture màu sơn: chỉ xét đỏ. */
function texelKind(px: NonNullable<Pixels>, t: THREE.Texture, color: THREE.Color, gain: number, uv: THREE.Vector2, paint = false) {
  uv.applyMatrix3(t.matrix);
  const u = uv.x - Math.floor(uv.x);
  const w = uv.y - Math.floor(uv.y);
  const k = (Math.min(px.h - 1, Math.floor(w * px.h)) * px.w + Math.min(px.w - 1, Math.floor(u * px.w))) * 4;
  const r = (px.data[k] / 255) * color.r * gain;
  const g = (px.data[k + 1] / 255) * color.g * gain;
  const b = (px.data[k + 2] / 255) * color.b * gain;
  if (paint) return r > 0.2 && g < r * 0.45 && b < r * 0.5 ? 2 : 0; // màu sơn: chỉ phân biệt đỏ rõ rệt
  if (Math.max(r, g, b) < 0.3) return 0;
  if (g < r * 0.55 && b < r * 0.6) return 2;
  if (g > r * 0.6 && b > r * 0.5) return 1;
  return 0;
}

const maskCache = new Map<string, THREE.Texture | null>();
/**
 * Mặt nạ phát sáng lấy từ texture bên trong cụm đèn: chỉ các chi tiết trắng tinh (bóng LED, dải DRL)
 * sáng mạnh, chóa đèn xám sáng nhẹ, vỏ đen giữ tối. Đèn hậu: các chi tiết đỏ (dải LED đỏ) sáng.
 */
function glowMask(t: THREE.Texture, kind: "head" | "tail") {
  const key = `${t.uuid}|${kind}`;
  if (maskCache.has(key)) return maskCache.get(key)!;
  const px = pixels(t);
  let out: THREE.Texture | null = null;
  if (px) {
    const c = document.createElement("canvas");
    c.width = px.w;
    c.height = px.h;
    const ctx = c.getContext("2d")!;
    const img = ctx.createImageData(px.w, px.h);
    const ss = (a: number, b: number, x: number) => {
      const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return k * k * (3 - 2 * k);
    };
    for (let i = 0; i < px.data.length; i += 4) {
      const r = px.data[i] / 255, g = px.data[i + 1] / 255, b = px.data[i + 2] / 255;
      const lo = Math.min(r, g, b), hi = Math.max(r, g, b);
      const white = ss(0.86, 0.97, lo);
      let v: number;
      if (kind === "head") {
        const chrome = ss(0.5, 0.8, lo) * (1 - ss(0.05, 0.25, hi - lo)); // xám trung tính
        v = Math.max(white, chrome * 0.1);
      } else {
        // dải LED đỏ tươi sáng hẳn; lòng đèn đỏ sẫm chỉ ửng nhẹ; chi tiết trắng (ống LED) thành LED đỏ
        const redness = Math.min(1, Math.max(0, (r - Math.max(g, b)) * 2.2));
        const led = redness * ss(0.4, 0.7, r);
        const deep = redness * ss(0.12, 0.3, r) * 0.14;
        v = Math.max(led, deep, ss(0.84, 0.95, lo) * 0.85);
      }
      const o = Math.round(v * 255);
      img.data[i] = img.data[i + 1] = img.data[i + 2] = o;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    out = new THREE.CanvasTexture(c);
    out.flipY = t.flipY;
    out.wrapS = t.wrapS;
    out.wrapT = t.wrapT;
    out.repeat.copy(t.repeat);
    out.offset.copy(t.offset);
    out.rotation = t.rotation;
    out.center.copy(t.center);
    out.channel = t.channel;
    out.colorSpace = THREE.NoColorSpace;
  }
  maskCache.set(key, out);
  return out;
}

/**
 * Tìm cụm đèn trên mẫu xe, theo thứ tự tin cậy:
 * 1. mảnh có tên rõ là đèn pha / đèn hậu (HEADLIGHT_LENS_LEFT, TailLight…);
 * 2. mảnh có tên giống đèn (LightGlass, MAT_Lights…), bỏ phần chỉ toàn màu đỏ khi tìm đèn pha;
 * 3. chỗ thật sự phát sáng trên texture phát sáng (trắng = đèn pha, đỏ = đèn hậu).
 * Chiếu mặt đèn lên mặt phẳng nhìn thẳng từ trước / sau xe, lấy cụm liền nhau lớn nhất mỗi bên
 * rồi lấy tâm khung bao của cụm đó. Không tìm thấy thì ước lượng theo khung xe.
 */
/**
 * Lớp sáng phủ đúng lên các mặt của cụm đèn trên mẫu xe (gắn vào chính mảnh đèn đó): khi bật đèn,
 * lớp này cộng thêm ánh sáng theo màu texture của đèn, nên chỗ bóng LED / mặt phản quang sáng rực còn
 * vỏ đèn tối vẫn tối. Không có gì đặt bên ngoài xe.
 */
function addOverlay(tris: Omit<TriRef, "keys">[], kind: "head" | "tail", opt: { gain?: number; mask?: boolean } = {}) {
  const byMesh = new Map<THREE.Mesh, number[]>();
  for (const t of tris) {
    let a = byMesh.get(t.mesh);
    if (!a) byMesh.set(t.mesh, (a = []));
    a.push(...t.i);
  }
  for (const [mesh, index] of byMesh) {
    const src = mesh.geometry as THREE.BufferGeometry;
    const g = new THREE.BufferGeometry();
    for (const name of ["position", "normal", "uv", "uv1"]) if (src.attributes[name]) g.setAttribute(name, src.attributes[name]);
    g.setIndex(index);
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.MeshStandardMaterial[];
    const srcMap = mats.find((x) => x?.map)?.map ?? null;
    const map = opt.mask && srcMap ? glowMask(srcMap, kind) : srcMap;
    // đèn hậu: tô đỏ đè lên chi tiết (không cộng), để ống LED trắng thành LED đỏ thẫm thay vì hồng
    const paint = opt.mask && kind === "tail";
    const color = opt.mask
      ? kind === "head" ? new THREE.Color(2.6, 2.75, 3.1) : new THREE.Color(1.5, 0.05, 0.07)
      : kind === "head" ? (map ? new THREE.Color(2.3, 2.4, 2.7) : new THREE.Color(0.9, 0.95, 1.05)) : map ? new THREE.Color(2.4, 0.18, 0.22) : new THREE.Color(0.9, 0.04, 0.07);
    color.multiplyScalar(opt.gain ?? 1);
    const mat = new THREE.MeshBasicMaterial({
      map: paint ? null : map,
      alphaMap: paint ? map : null,
      color,
      transparent: true,
      opacity: 0,
      blending: paint ? THREE.NormalBlending : THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
      toneMapped: false,
    });
    const o = new THREE.Mesh(g, mat);
    o.name = `cockpit-${kind}-glow`;
    o.userData.lightOverlay = kind;
    o.renderOrder = 20; // vẽ sau kính đèn trong suốt
    o.visible = false;
    o.raycast = () => {}; // không bắt chuột
    mesh.add(o);
  }
}

function findLights(model: THREE.Object3D, size: THREE.Vector3): LightSpots {
  const L = size.x / 2;
  const front = L - size.x * 0.22;
  const res = size.x * 0.0045; // ~2 cm với xe dài 4,5 m
  const mk = () => ({ head: new FrontView(res, true), tail: new FrontView(res, false) });
  const tiers = { named: mk(), loose: mk(), glow: mk() };
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  const uv = new THREE.Vector2();
  /** các mặt bên trong cụm đèn (chóa, bóng LED) có texture: dùng khi mảnh đèn tìm được chỉ là kính trơn */
  const inner: (Omit<TriRef, "keys"> & { kind: "head" | "tail"; x: number; key: number })[] = [];
  model.updateMatrixWorld(true);

  model.traverse((o) => {
    const m = o as THREE.Mesh;
    const geo = m.geometry as THREE.BufferGeometry | undefined;
    if (!m.isMesh || !geo?.attributes.position) return;
    const mats = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[];
    const meshNames = `${m.name} ${m.parent?.name ?? ""}`;
    if (INNER_NAME.test(meshNames) && mats.some((x) => x?.map)) {
      const pos = geo.attributes.position;
      const idx = geo.index;
      const n = idx ? idx.count / 3 : pos.count / 3;
      for (let t = 0; t < n; t++) {
        const i0 = idx ? idx.getX(t * 3) : t * 3, i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
        A.fromBufferAttribute(pos, i0).applyMatrix4(m.matrixWorld);
        B.fromBufferAttribute(pos, i1).applyMatrix4(m.matrixWorld);
        C.fromBufferAttribute(pos, i2).applyMatrix4(m.matrixWorld);
        const cx = (A.x + B.x + C.x) / 3, cy = (A.y + B.y + C.y) / 3, cz = (A.z + B.z + C.z) / 3;
        const kind = cx > front ? "head" : cx < -front ? "tail" : null;
        if (kind) inner.push({ mesh: m, i: [i0, i1, i2], kind, x: cx, key: cellKey(Math.floor(cy / res), Math.floor(cz / res)) });
      }
    }
    if (NOT_LIGHT.test(meshNames)) return;
    const names = `${meshNames} ${mats.map((x) => x?.name ?? "").join(" ")}`;
    const isHead = HEAD_NAME.test(meshNames);
    const isTail = TAIL_NAME.test(meshNames);
    const isLight = LIGHT_NAME.test(names);
    const em = mats.find((x) => x?.emissiveMap && x.emissive && x.emissive.r + x.emissive.g + x.emissive.b > 0.3);
    const px = em ? pixels(em.emissiveMap!) : null;
    const ch = em?.emissiveMap!.channel;
    const uvAttr = em ? (geo.attributes[ch ? `uv${ch}` : "uv"] as THREE.BufferAttribute | undefined) : undefined;
    const tex = px && uvAttr ? em!.emissiveMap! : null;
    if (!isHead && !isTail && !isLight && !tex) return;
    tex?.updateMatrix();
    // màu sơn của mảnh đèn: mặt kính / nhựa đỏ là đèn hậu, đèn xi-nhan đỏ… không phải đèn pha
    const base = mats.find((x) => x?.map)?.map ?? null;
    const basePx = base && isLight ? pixels(base) : null;
    const baseUv = base ? (geo.attributes[base.channel ? `uv${base.channel}` : "uv"] as THREE.BufferAttribute | undefined) : undefined;
    const baseColor = mats.find((x) => x?.map)?.color ?? new THREE.Color(1, 1, 1);
    base?.updateMatrix();

    const pos = geo.attributes.position;
    const idx = geo.index;
    const triCount = idx ? idx.count / 3 : pos.count / 3;
    const step = Math.max(1, Math.floor(triCount / 150000));
    for (let t = 0; t < triCount; t += step) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      A.fromBufferAttribute(pos, i0).applyMatrix4(m.matrixWorld);
      B.fromBufferAttribute(pos, i1).applyMatrix4(m.matrixWorld);
      C.fromBufferAttribute(pos, i2).applyMatrix4(m.matrixWorld);
      const cx = (A.x + B.x + C.x) / 3;
      const cz = (A.z + B.z + C.z) / 3;
      if (Math.abs(cz) < size.z * 0.12) continue; // bỏ phần giữa (logo, đèn phanh trên cao…)
      const kind = cx > front ? "head" : cx < -front ? "tail" : null;
      if (!kind) continue;
      // màu phát sáng của mặt này (lấy mẫu ở 3 đỉnh)
      let white = false, red = false;
      let redPaint = 0;
      for (const i of [i0, i1, i2]) {
        if (tex) {
          const k = texelKind(px!, tex, em!.emissive, em!.emissiveIntensity, uv.fromBufferAttribute(uvAttr!, i));
          if (k === 1) white = true;
          else if (k === 2) red = true;
        }
        if (basePx && baseUv && texelKind(basePx, base!, baseColor, 1, uv.fromBufferAttribute(baseUv, i), true) === 2) redPaint++;
      }
      if (redPaint === 3) red = true;
      const ref = { mesh: m, i: [i0, i1, i2] as [number, number, number] };
      if ((kind === "head" && isHead) || (kind === "tail" && isTail)) tiers.named[kind].tri(A, B, C, ref);
      if (isLight && !(kind === "head" && red && !white)) tiers.loose[kind].tri(A, B, C, ref);
      if ((kind === "head" && white) || (kind === "tail" && red)) tiers.glow[kind].tri(A, B, C, ref);
    }
  });

  type Found = { p: THREE.Vector3; size: number } | null;
  const pick = (kind: "head" | "tail"): Found[] => {
    for (const name of ["named", "loose", "glow"] as const) {
      const view = tiers[name][kind];
      const cl = view.clusters(name === "named");
      // cụm to bất thường (cả mảng đầu xe dùng chung vật liệu "lights"): bỏ, thử cách sau
      const good = cl.map((c) => (c && c.w < size.z * 0.42 && c.h < size.y * 0.4 ? c : null));
      if (good[0] || good[1]) {
        const keys = new Set<number>();
        good.forEach((c) => c?.keys.forEach((k) => keys.add(k)));
        const tris = view.refs.filter((t) => keys.has(t.keys[0]) || keys.has(t.keys[1]) || keys.has(t.keys[2]));
        // mảnh tìm được chỉ là kính trơn (không texture): phủ sáng cả mặt kính sẽ thành một mảng trắng/đỏ
        // phẳng lì. Khi đó cho các chi tiết bên trong đèn (bóng LED, dải DRL trên texture) phát sáng,
        // kính đèn pha chỉ ửng nhẹ.
        const plain = !tris.some((t) => (Array.isArray(t.mesh.material) ? t.mesh.material : [t.mesh.material]).some((x) => (x as THREE.MeshStandardMaterial)?.map));
        const depth = size.x * 0.09;
        const xs = good.filter(Boolean).map((c) => c!.p.x);
        const near = (x: number) => xs.some((cx) => Math.abs(x - cx) < depth);
        const inside = plain ? inner.filter((t) => t.kind === kind && keys.has(t.key) && near(t.x)) : [];
        if (inside.length >= 30) {
          // đèn hậu: kính (thường là kính khói / đỏ sẫm) giữ nguyên, ửng đều cả mặt kính trông như một mảng đỏ bầm
          if (kind === "head") addOverlay(tris, kind, { gain: 0.18 });
          addOverlay(inside, kind, { mask: true });
        } else addOverlay(tris, kind);
        return good.map((c) => (c ? { p: c.p, size: Math.max(c.w, c.h) } : null));
      }
    }
    return [null, null];
  };
  const est = (head: boolean, z: number) => ({
    p: new THREE.Vector3(head ? L : -L, size.y * (head ? 0.42 : 0.56), z * size.z * 0.33),
    size: size.z * 0.18,
  });
  // một bên tìm được, bên kia không: lấy đối xứng qua giữa xe
  const both = (f: Found[], head: boolean) => [
    f[0] ?? (f[1] ? { p: new THREE.Vector3(f[1].p.x, f[1].p.y, -f[1].p.z), size: f[1].size } : est(head, 1)),
    f[1] ?? (f[0] ? { p: new THREE.Vector3(f[0].p.x, f[0].p.y, -f[0].p.z), size: f[0].size } : est(head, -1)),
  ];
  const hf = pick("head");
  const head = both(hf, true);
  const tail = both(pick("tail"), false);
  const clampSize = (s: number) => THREE.MathUtils.clamp(s, size.z * 0.06, size.z * 0.3);
  return {
    head: head.map((h) => h.p),
    tail: tail.map((h) => h.p),
    headSize: clampSize((head[0].size + head[1].size) / 2),
    tailSize: clampSize((tail[0].size + tail[1].size) / 2),
    found: !!(hf[0] || hf[1]),
  };
}

/** Vật liệu đèn tự phát sáng của mẫu xe và độ sáng gốc của nó. */
export type GlowMat = { mat: THREE.MeshStandardMaterial; base: number };

/**
 * Vật liệu đèn có phát sáng (đèn pha, đèn hậu trên texture): tách riêng cho từng xe trưng bày để
 * khi bật đèn chỉ chính cụm đèn của xe đó sáng lên, đúng hình dạng đèn thật.
 */
function glowMaterials(model: THREE.Object3D) {
  const out = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const names = `${m.name} ${m.parent?.name ?? ""}`;
    if (NOT_LIGHT.test(names)) return;
    const swap = (x: THREE.Material) => {
      const s = x as THREE.MeshStandardMaterial;
      if (!s?.emissive || s.emissive.r + s.emissive.g + s.emissive.b < 0.3) return x;
      if (!s.emissiveMap && !LIGHT_NAME.test(`${names} ${s.name}`)) return x;
      let c = out.get(x);
      if (!c) {
        out.set(x, (c = s.clone()));
        c.userData.glowBase = c.emissiveIntensity; // đánh dấu: mỗi xe trưng bày sẽ có bản riêng
      }
      return c;
    };
    m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
  });
}

/**
 * Đưa mẫu xe về chuẩn: thân xe nằm dọc trục x, dài TARGET_LENGTH, tâm ở giữa, bánh chạm y = 0.
 * Mẫu xe tải trên mạng mỗi cái một kiểu (đơn vị cm/m, nằm dọc trục z…), bước này làm cho chúng đồng đều.
 */
function normalize(src: THREE.Object3D, flip: boolean) {
  const model = src.clone(true);
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      // đèn rọi trần đổ bóng xe lên bục và lên chính thân xe (hốc bánh, gầm, cánh gió)
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });
  const wrap = new THREE.Group();
  wrap.add(model);
  let box = new THREE.Box3().setFromObject(model);
  let size = box.getSize(new THREE.Vector3());
  // glTF quy ước đầu xe hướng +z; xe tự dựng hướng +x → xoay +90° để đầu xe cùng hướng
  if (size.z > size.x) model.rotation.y = Math.PI / 2;
  if (flip) model.rotation.y += Math.PI;
  model.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(model);
  size = box.getSize(new THREE.Vector3());
  const scale = TARGET_LENGTH / Math.max(size.x, 0.0001);
  model.scale.multiplyScalar(scale);
  model.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= box.min.y;
  wrap.userData.size = box.getSize(new THREE.Vector3());
  // bản nhẹ cho ảnh phản chiếu dưới sàn: mảnh nhỏ (ốc, logo, nút trong khoang lái…) chỉ camera chính vẽ,
  // ảnh phản chiếu (mờ, nhỏ) bỏ qua — đỡ hẳn số hình phải vẽ thêm mỗi khung
  model.updateMatrixWorld(true);
  const sph = new THREE.Sphere();
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    sph.copy(m.geometry.boundingSphere!).applyMatrix4(m.matrixWorld);
    if (sph.radius < TARGET_LENGTH * 0.035) m.layers.set(DETAIL_LAYER);
  });
  wrap.userData.lights = findLights(model, wrap.userData.size);
  glowMaterials(model);
  return wrap;
}

/** Lớp sáng phủ trên đèn của một xe trưng bày. */
export type LightOverlay = { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; kind: "head" | "tail" };
/** albedo: độ sáng màu sơn thân xe sau khi đã hạ về mức sơn thật (tuyến tính 0..PAINT_CAP) */
export type CarInfo = { size: THREE.Vector3; lights: LightSpots; glow: GlowMat[]; overlays: LightOverlay[]; albedo: number };

/**
 * Độ sáng màu sơn tối đa (tuyến tính). Texture xe trắng thường trắng tinh (~0.75), sáng hơn sơn trắng thật,
 * nên dưới dàn đèn showroom thân xe cháy thành một mảng trắng bệt. Hạ màu gốc xuống mức này chỉ làm dịu
 * độ trắng của sơn về mức sơn thật; hình dáng, vệt phản chiếu và độ bóng vẫn giữ.
 */
export const PAINT_CAP = 0.34;

/**
 * Bản sao của mẫu xe đã chuẩn hóa cho một bục trưng bày. Hình học và ảnh dùng chung (nhẹ), vật liệu
 * thì mỗi xe một bản.
 */
function instance(template: THREE.Object3D) {
  const o = template.clone(true);
  const albedo: number = template.userData.albedo ?? 0;
  const paint = albedo > PAINT_CAP ? PAINT_CAP / albedo : 1;
  const copies = new Map<THREE.Material, THREE.Material>();
  const glow: GlowMat[] = [];
  const overlays: LightOverlay[] = [];
  o.traverse((x) => {
    const m = x as THREE.Mesh;
    if (!m.isMesh) return;
    if (m.userData.lightOverlay) {
      const mat = (m.material as THREE.MeshBasicMaterial).clone();
      m.material = mat;
      overlays.push({ mesh: m, mat, kind: m.userData.lightOverlay });
      return;
    }
    // mỗi xe một bộ vật liệu riêng (ảnh dùng chung): đèn của xe này, độ phản chiếu khi được rọi
    // hay đang tối, đều không ảnh hưởng xe khác dùng cùng mẫu
    const swap = (mat: THREE.Material) => {
      if (!mat) return mat;
      let c = copies.get(mat);
      if (!c) {
        copies.set(mat, (c = mat.clone()));
        // cả vật liệu "kim loại": nhiều mẫu xe để sơn trắng metalness 0,6–1, màu trắng thành độ phản chiếu
        // gần 100% như crôm trắng — sơn/crôm thật chỉ phản chiếu khoảng một nửa
        const sm = c as THREE.MeshStandardMaterial;
        if (paint < 1 && sm.color) sm.color.multiplyScalar(paint);
        if (mat.userData.glowBase) glow.push({ mat: c as THREE.MeshStandardMaterial, base: mat.userData.glowBase });
      }
      return c;
    };
    m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
  });
  const info: CarInfo = { size: template.userData.size, lights: template.userData.lights, glow, overlays, albedo: Math.min(albedo || 0.2, PAINT_CAP) };
  return { o, info };
}

/**
 * Hàng đợi xử lý mẫu xe: lúc mở app có nhiều xe cùng tải, xử lý lần lượt từng xe (xe đang chọn / gần
 * nhất trước) và nghỉ giữa các xe để giao diện không bị khựng.
 */
const templates = new Map<string, Promise<THREE.Object3D>>();
const queue: { prio: number; run: () => void }[] = [];
let busy = false;
function pump() {
  if (busy || !queue.length) return;
  queue.sort((a, b) => a.prio - b.prio);
  busy = true;
  const job = queue.shift()!;
  job.run();
}
function done() {
  busy = false;
  // nhường một khung hình cho giao diện rồi mới làm xe tiếp theo
  requestAnimationFrame(() => setTimeout(pump, 0));
}
function getTemplate(path: string, flip: boolean, prio: number) {
  const key = `${path}|${flip}`;
  let p = templates.get(key);
  if (!p) {
    p = new Promise<THREE.Object3D>((resolve, reject) => {
      queue.push({
        prio,
        run: () =>
          loadModel(path)
            .then((gltf) => {
              lightenGlass(gltf.scene);
              resolve(normalize(gltf.scene, flip));
            })
            .catch(reject)
            .finally(done),
      });
      pump();
    });
    templates.set(key, p);
    p.catch(() => templates.delete(key));
  }
  return p;
}

/**
 * Đo độ sáng màu xe như mắt nhìn thấy: vẽ xe (chỉ màu gốc, không ánh sáng) từ vài góc vào một ảnh nhỏ
 * rồi lấy trung bình. Chỉ tính mặt nhìn thấy được từ ngoài, nên nội thất tối hay chi tiết khuất không làm lệch.
 */
function measureAlbedo(gl: THREE.WebGLRenderer, template: THREE.Object3D) {
  if (typeof template.userData.albedo === "number") return;
  const N = 48;
  const rt = new THREE.WebGLRenderTarget(N, N);
  const scene = new THREE.Scene();
  const o = template.clone(true);
  const made: THREE.Material[] = [];
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  made.push(hidden);
  o.traverse((x) => {
    const m = x as THREE.Mesh;
    if (!m.isMesh) return;
    if (m.userData.lightOverlay) return void (m.visible = false);
    const conv = (mat: THREE.Material) => {
      const s = mat as THREE.MeshPhysicalMaterial;
      if (!s || (s.transparent && s.opacity < 0.7) || (s.transmission ?? 0) > 0.3) return hidden;
      const b = new THREE.MeshBasicMaterial({ color: s.color ?? 0xffffff, map: s.map ?? null, side: s.side, alphaTest: s.alphaTest || 0 });
      made.push(b);
      return b;
    };
    m.material = Array.isArray(m.material) ? m.material.map(conv) : conv(m.material);
  });
  scene.add(o);
  const size = (template.userData.size as THREE.Vector3) ?? new THREE.Vector3(4.5, 1.3, 1.9);
  const c = new THREE.Vector3(0, size.y / 2, 0);
  const cam = new THREE.PerspectiveCamera(26, 1, 0.5, 60);
  const prevTarget = gl.getRenderTarget();
  const prevClear = gl.getClearColor(new THREE.Color());
  const prevAlpha = gl.getClearAlpha();
  const buf = new Uint8Array(N * N * 4);
  const lum: number[] = [];
  try {
    gl.setClearColor(0x000000, 0);
    for (const d of [[0.7, 0.55, 1], [-0.7, 0.55, -1], [0.05, 1, 0.02], [1, 0.25, 0.1], [0, 0.3, 1]]) {
      cam.position.copy(c).addScaledVector(new THREE.Vector3(...d).normalize(), 14);
      cam.lookAt(c);
      gl.setRenderTarget(rt);
      gl.clear();
      gl.render(scene, cam);
      gl.readRenderTargetPixels(rt, 0, 0, N, N, buf);
      for (let i = 0; i < buf.length; i += 4) {
        if (buf[i + 3] < 128) continue;
        lum.push((0.2126 * buf[i] + 0.7152 * buf[i + 1] + 0.0722 * buf[i + 2]) / 255);
      }
    }
  } catch {
    /* không đo được: dùng mức trung bình */
  } finally {
    gl.setRenderTarget(prevTarget);
    gl.setClearColor(prevClear, prevAlpha);
    rt.dispose();
    for (const m of made) m.dispose();
  }
  // lấy mức sáng của phần lớn thân xe (bách phân vị 75), không lấy trung bình: lốp, cánh gió, khung đen
  // không được kéo xe trắng thành "xám" mà đèn vẫn rọi mạnh
  lum.sort((x, y) => x - y);
  template.userData.albedo = lum.length > 200 ? lum[Math.floor(lum.length * 0.75)] : 0.3;
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/**
 * Đưa texture của xe lên card đồ họa trước, mỗi khung hình vài cái, thay vì dồn hết vào khung hình
 * đầu tiên xe hiện ra (nguyên nhân chính làm app khựng lúc mới mở).
 */
async function warmTextures(gl: THREE.WebGLRenderer, o: THREE.Object3D, alive: () => boolean) {
  const seen = new Set<THREE.Texture>();
  o.traverse((x) => {
    const m = x as THREE.Mesh;
    if (!m.isMesh) return;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material])
      for (const v of Object.values(mat ?? {})) if ((v as THREE.Texture)?.isTexture) seen.add(v as THREE.Texture);
  });
  let n = 0;
  for (const t of seen) {
    if (!alive()) return;
    gl.initTexture(t);
    if (++n % 2 === 0) await nextFrame();
  }
}

/** Hiện mẫu xe (.glb hoặc .gltf) người dùng nhập; trong lúc tải hoặc nếu lỗi thì hiện xe tự dựng. */
export function ModelCar({ path, flip, fallbackColor, onSize, priority = 0 }: {
  path: string;
  flip: boolean;
  fallbackColor: string;
  /** báo kích thước xe, vị trí cụm đèn và lớp sáng của đèn (sau khi chuẩn hóa) */
  onSize?: (info: CarInfo | null) => void;
  /** số nhỏ tải trước (xe đang chọn = 0) */
  priority?: number;
}) {
  const [obj, setObj] = useState<THREE.Object3D | null>(null);
  const [failed, setFailed] = useState(false);
  const { gl, camera, scene } = useThree();

  useEffect(() => {
    let alive = true;
    setFailed(false);
    getTemplate(path, flip, priority)
      .then(async (t) => {
        if (!alive) return;
        measureAlbedo(gl, t);
        const { o, info } = instance(t);
        // biên dịch shader trước khi đưa lên cảnh (không chặn khung hình), tránh giật khi xe hiện ra
        try {
          await gl.compileAsync(o, camera, scene);
        } catch {
          /* trình duyệt không hỗ trợ biên dịch nền: bỏ qua */
        }
        if (!alive) return;
        await warmTextures(gl, o, () => alive);
        if (!alive) return;
        setObj(o);
        onSize?.(info);
      })
      .catch((e) => {
        console.error("Không tải được mẫu xe:", e);
        if (alive) setFailed(true);
        onSize?.(null);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, flip]);

  if (!obj || failed) return <Car color={fallbackColor} />;
  return <primitive object={obj} />;
}
