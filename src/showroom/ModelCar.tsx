import { useEffect, useState } from "react";
import * as THREE from "three";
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
class FrontView {
  cells = new Map<number, { iy: number; iz: number; x: number }>();
  constructor(private res: number, private head: boolean) {}
  private mark(iy: number, iz: number, x: number) {
    const k = (iy + 4096) * 8192 + (iz + 4096);
    const c = this.cells.get(k);
    if (!c) this.cells.set(k, { iy, iz, x });
    else if (this.head ? x > c.x : x < c.x) c.x = x;
  }
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) {
    const r = this.res;
    const x = this.head ? Math.max(a.x, b.x, c.x) : Math.min(a.x, b.x, c.x);
    for (const p of [a, b, c]) this.mark(Math.floor(p.y / r), Math.floor(p.z / r), x);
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
    const core = new Map<number, { iy: number; iz: number; x: number }>();
    for (const [k, c] of this.cells) {
      if (this.cells.has(K(c.iy + 1, c.iz)) && this.cells.has(K(c.iy - 1, c.iz)) && this.cells.has(K(c.iy, c.iz + 1)) && this.cells.has(K(c.iy, c.iz - 1)))
        core.set(k, c);
    }
    const largest = (cells: Map<number, { iy: number; iz: number; x: number }>) => {
      const seen = new Set<number>();
      const best: { iy: number; iz: number; x: number }[][] = [[], []];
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
      const keep = new Map<number, { iy: number; iz: number; x: number }>();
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

/**
 * Tìm cụm đèn trên mẫu xe, theo thứ tự tin cậy:
 * 1. mảnh có tên rõ là đèn pha / đèn hậu (HEADLIGHT_LENS_LEFT, TailLight…);
 * 2. mảnh có tên giống đèn (LightGlass, MAT_Lights…), bỏ phần chỉ toàn màu đỏ khi tìm đèn pha;
 * 3. chỗ thật sự phát sáng trên texture phát sáng (trắng = đèn pha, đỏ = đèn hậu).
 * Chiếu mặt đèn lên mặt phẳng nhìn thẳng từ trước / sau xe, lấy cụm liền nhau lớn nhất mỗi bên
 * rồi lấy tâm khung bao của cụm đó. Không tìm thấy thì ước lượng theo khung xe.
 */
function findLights(model: THREE.Object3D, size: THREE.Vector3): LightSpots {
  const L = size.x / 2;
  const front = L - size.x * 0.22;
  const res = size.x * 0.0045; // ~2 cm với xe dài 4,5 m
  const mk = () => ({ head: new FrontView(res, true), tail: new FrontView(res, false) });
  const tiers = { named: mk(), loose: mk(), glow: mk() };
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  const uv = new THREE.Vector2();
  model.updateMatrixWorld(true);

  model.traverse((o) => {
    const m = o as THREE.Mesh;
    const geo = m.geometry as THREE.BufferGeometry | undefined;
    if (!m.isMesh || !geo?.attributes.position) return;
    const mats = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[];
    const meshNames = `${m.name} ${m.parent?.name ?? ""}`;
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
    const step = Math.max(1, Math.floor(triCount / 60000));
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
      if ((kind === "head" && isHead) || (kind === "tail" && isTail)) tiers.named[kind].tri(A, B, C);
      if (isLight && !(kind === "head" && red && !white)) tiers.loose[kind].tri(A, B, C);
      if ((kind === "head" && white) || (kind === "tail" && red)) tiers.glow[kind].tri(A, B, C);
    }
  });

  type Found = { p: THREE.Vector3; size: number } | null;
  const pick = (kind: "head" | "tail"): Found[] => {
    for (const name of ["named", "loose", "glow"] as const) {
      const cl = tiers[name][kind].clusters(name === "named");
      // cụm to bất thường (cả mảng đầu xe dùng chung vật liệu "lights"): bỏ, thử cách sau
      const ok = cl.map((c) => (c && c.w < size.z * 0.42 && c.h < size.y * 0.4 ? { p: c.p, size: Math.max(c.w, c.h) } : null));
      if (ok[0] || ok[1]) return ok;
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
function glowMaterials(model: THREE.Object3D): GlowMat[] {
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
      if (!c) out.set(x, (c = s.clone()));
      return c;
    };
    m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
  });
  return [...out.values()].map((mat) => ({ mat, base: mat.emissiveIntensity }));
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
      m.castShadow = false;
      m.receiveShadow = false;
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
  wrap.userData.lights = findLights(model, wrap.userData.size);
  wrap.userData.glow = glowMaterials(model);
  return wrap;
}

/** Hiện mẫu xe (.glb hoặc .gltf) người dùng nhập; trong lúc tải hoặc nếu lỗi thì hiện xe tự dựng. */
export function ModelCar({ path, flip, fallbackColor, onSize }: {
  path: string;
  flip: boolean;
  fallbackColor: string;
  /** báo kích thước xe và vị trí cụm đèn (sau khi chuẩn hóa) để đặt đèn pha, đèn hậu cho đúng chỗ */
  onSize?: (info: { size: THREE.Vector3; lights: LightSpots; glow: GlowMat[] } | null) => void;
}) {
  const [obj, setObj] = useState<THREE.Object3D | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    loadModel(path)
      .then((gltf) => {
        lightenGlass(gltf.scene);
        if (!alive) return;
        const o = normalize(gltf.scene, flip);
        setObj(o);
        onSize?.({ size: o.userData.size, lights: o.userData.lights, glow: o.userData.glow });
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
