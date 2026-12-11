import * as THREE from "three";
import type { GardenData } from "./build";
import type { BinName } from "./kit";
import { HOME } from "./core";
import { modelMaterialKeys } from "./models";
import type { PoolSpec } from "./water";

/*
 * Lưu sẵn biệt thự đã dựng (hình khối + ánh sáng đã nướng) vào bộ nhớ của app (IndexedDB). Lần mở app
 * đầu tiên dựng mất vài giây; từ lần sau đọc lại luôn. Mỗi phiên bản app một bản lưu riêng (mã dựng có thể
 * đã đổi), chỉ giữ một bản mới nhất. Lỗi gì (hết chỗ, bị chặn) thì thôi, cứ dựng lại như thường.
 */

const DB = "cockpit-cache";
const STORE = "garden";

/* thuộc tính hình khối được nén khi lưu (bản gốc ~350 MB, quá lớn): vị trí/toạ độ ảnh → số nguyên 16 bit trong
 * hộp bao, pháp tuyến/hướng sáng → 8 bit, màu → 8 bit, ánh sáng nướng → số thực 16 bit. Đọc ra giải nén lại Float32. */
type SAttr =
  | { n: string; s: number; z: boolean; k: "raw"; d: ArrayLike<number> }
  | { n: string; s: number; z: boolean; k: "q16"; d: Uint16Array; lo: number[]; hi: number[] }
  | { n: string; s: number; z: boolean; k: "i8"; d: Int8Array }
  | { n: string; s: number; z: boolean; k: "u8"; d: Uint8Array }
  | { n: string; s: number; z: boolean; k: "f16"; d: Uint16Array };
type SGeo = { a: SAttr[]; i?: ArrayLike<number>; bs?: number[] };
type GeoRef = number; // số thứ tự bản ghi hình khối
type Meta = {
  key: string;
  count: number;
  geos: Record<string, GeoRef>;
  glass: GeoRef;
  water: { spec: Omit<PoolSpec, "lamps"> & { lamps: number[][] }; geo: GeoRef }[];
  sheets: GeoRef;
  jets: GeoRef;
  flames: GeoRef;
  particles: GeoRef;
  probe: number[];
  bmin: number[];
  bmax: number[];
  center: number[];
  shelters: [number, number, number, number][];
  solids?: Float32Array;
  walls?: Float32Array;
  models: { geo: GeoRef; mat: string }[];
};

// số thực 16 bit (half float)
const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
function toHalf(v: number) {
  f32[0] = v;
  const x = u32[0];
  const sign = (x >>> 16) & 0x8000;
  let e = ((x >>> 23) & 0xff) - 112;
  let m = x & 0x7fffff;
  if (e <= 0) {
    if (e < -10) return sign;
    m = (m | 0x800000) >>> (1 - e);
    return sign | ((m + 0x1000) >>> 13);
  }
  if (e >= 31) return sign | 0x7bff; // tràn: kẹp ở số lớn nhất
  const h = sign | (e << 10) | (m >>> 13);
  return (m & 0x1000) && (h & 0x7fff) < 0x7bff ? h + 1 : h;
}
function fromHalf(h: number) {
  const s = h & 0x8000 ? -1 : 1;
  const e = (h >>> 10) & 0x1f;
  const m = h & 0x3ff;
  if (e === 0) return s * m * 5.960464477539063e-8;
  return s * (1 + m / 1024) * 2 ** (e - 15);
}

function encodeAttr(n: string, d: ArrayLike<number>, s: number, z: boolean): SAttr {
  if (!(d instanceof Float32Array) || z) return { n, s, z, k: "raw", d };
  const len = d.length;
  if (n === "normal" || n === "bakeDir") {
    const o = new Int8Array(len);
    for (let i = 0; i < len; i++) o[i] = Math.round(Math.max(-1, Math.min(1, d[i])) * 127);
    return { n, s, z, k: "i8", d: o };
  }
  if (n === "color") {
    let ok = true;
    for (let i = 0; i < len && ok; i++) ok = d[i] >= 0 && d[i] <= 1;
    if (ok) {
      const o = new Uint8Array(len);
      for (let i = 0; i < len; i++) o[i] = Math.round(d[i] * 255);
      return { n, s, z, k: "u8", d: o };
    }
  }
  if (n === "color" || n === "bakeLight") {
    const o = new Uint16Array(len);
    for (let i = 0; i < len; i++) o[i] = toHalf(d[i]);
    return { n, s, z, k: "f16", d: o };
  }
  if (n === "position" || n === "uv") {
    const lo = new Array(s).fill(Infinity), hi = new Array(s).fill(-Infinity);
    for (let i = 0; i < len; i++) {
      const c = i % s;
      if (d[i] < lo[c]) lo[c] = d[i];
      if (d[i] > hi[c]) hi[c] = d[i];
    }
    // bước lượng tử: vị trí ≤ ~3 mm, toạ độ ảnh ≤ 1/1000 ô ảnh; không đạt thì giữ nguyên
    const limit = n === "position" ? 0.003 : 0.001;
    if (len && lo.every((l, c) => isFinite(l) && (hi[c] - l) / 65535 <= limit)) {
      const o = new Uint16Array(len);
      for (let i = 0; i < len; i++) {
        const c = i % s, r = hi[c] - lo[c];
        o[i] = r > 0 ? Math.round(((d[i] - lo[c]) / r) * 65535) : 0;
      }
      return { n, s, z, k: "q16", d: o, lo, hi };
    }
  }
  return { n, s, z, k: "raw", d };
}

function decodeAttr(a: SAttr): THREE.TypedArray {
  if (a.k === "raw") return a.d as THREE.TypedArray;
  const len = a.d.length;
  const o = new Float32Array(len);
  if (a.k === "i8") for (let i = 0; i < len; i++) o[i] = Math.max(-1, a.d[i] / 127);
  else if (a.k === "u8") for (let i = 0; i < len; i++) o[i] = a.d[i] / 255;
  else if (a.k === "f16") for (let i = 0; i < len; i++) o[i] = fromHalf(a.d[i]);
  else {
    const { lo, hi, s } = { lo: a.lo, hi: a.hi, s: a.s };
    for (let i = 0; i < len; i++) {
      const c = i % s;
      o[i] = lo[c] + (a.d[i] / 65535) * (hi[c] - lo[c]);
    }
  }
  if (a.n === "normal") {
    // chuẩn hoá lại pháp tuyến sau khi nén 8 bit
    for (let i = 0; i + 2 < len; i += 3) {
      const l = Math.hypot(o[i], o[i + 1], o[i + 2]) || 1;
      o[i] /= l; o[i + 1] /= l; o[i + 2] /= l;
    }
  }
  return o;
}

function packGeo(g: THREE.BufferGeometry): SGeo {
  const a: SAttr[] = [];
  for (const [n, attr] of Object.entries(g.attributes)) {
    if ((attr as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) {
      const src = attr as THREE.InterleavedBufferAttribute;
      const d = new Float32Array(src.count * src.itemSize);
      for (let i = 0; i < src.count; i++) for (let c = 0; c < src.itemSize; c++) d[i * src.itemSize + c] = src.getComponent(i, c);
      a.push(encodeAttr(n, d, src.itemSize, src.normalized));
    } else {
      const b = attr as THREE.BufferAttribute;
      a.push(encodeAttr(n, b.array, b.itemSize, b.normalized));
    }
  }
  const bs = g.boundingSphere ? [...g.boundingSphere.center.toArray(), g.boundingSphere.radius] : undefined;
  return { a, i: g.index?.array, bs };
}

function unpackGeo(s: SGeo) {
  const g = new THREE.BufferGeometry();
  for (const a of s.a) g.setAttribute(a.n, new THREE.BufferAttribute(decodeAttr(a), a.s, a.z));
  if (s.i) g.setIndex(new THREE.BufferAttribute(s.i as THREE.TypedArray, 1));
  if (s.bs) g.boundingSphere = new THREE.Sphere(new THREE.Vector3(s.bs[0], s.bs[1], s.bs[2]), s.bs[3]);
  return g;
}

const v3 = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2]);

function openDb() {
  return new Promise<IDBDatabase>((ok, fail) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}

const req = <T,>(r: IDBRequest<T>) =>
  new Promise<T>((ok, fail) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
const done = (tx: IDBTransaction) =>
  new Promise<void>((ok, fail) => {
    tx.oncomplete = () => ok();
    tx.onerror = () => fail(tx.error);
    tx.onabort = () => fail(tx.error);
  });
const pause = () => new Promise<void>((r) => setTimeout(r, 16));

export async function loadGardenCache(key: string): Promise<GardenData | null> {
  try {
    const db = await openDb();
    const st = db.transaction(STORE, "readonly").objectStore(STORE);
    const meta = (await req(st.get("meta"))) as Meta | undefined;
    if (!meta || meta.key !== key) {
      db.close();
      return null;
    }
    const raw = (await Promise.all(Array.from({ length: meta.count }, (_, i) => req(st.get(`g${i}`))))) as (SGeo | undefined)[];
    db.close();
    if (raw.some((g) => !g)) return null;
    const G = (r: GeoRef) => unpackGeo(raw[r]!);
    const { byKey } = await modelMaterialKeys();
    const models: GardenData["models"] = [];
    for (const m of meta.models) {
      const mat = byKey.get(m.mat);
      if (!mat) return null; // mẫu nội thất đổi → dựng lại
      models.push({ geo: G(m.geo), mat });
    }
    const geos = {} as Record<BinName, THREE.BufferGeometry>;
    for (const [k, r] of Object.entries(meta.geos)) geos[k as BinName] = G(r);
    HOME.copy(v3(meta.center));
    return {
      geos,
      glass: G(meta.glass),
      water: meta.water.map((w) => ({ spec: { ...w.spec, lamps: w.spec.lamps.map(v3) }, geo: G(w.geo) })),
      sheets: G(meta.sheets),
      jets: G(meta.jets),
      flames: G(meta.flames),
      particles: G(meta.particles),
      probe: v3(meta.probe),
      bmin: v3(meta.bmin),
      bmax: v3(meta.bmax),
      center: v3(meta.center),
      shelters: meta.shelters,
      solids: meta.solids ?? new Float32Array(0),
      walls: meta.walls ?? new Float32Array(0),
      models,
    };
  } catch (e) {
    console.warn("Không đọc được biệt thự lưu sẵn", e);
    return null;
  }
}

/** lưu dần từng khối hình (mỗi khối một lần ghi, nghỉ giữa các lần) để không làm khựng khung hình */
export async function saveGardenCache(key: string, d: GardenData) {
  try {
    const { byMat } = await modelMaterialKeys();
    const list: THREE.BufferGeometry[] = [];
    const ref = (g: THREE.BufferGeometry) => list.push(g) - 1;
    const models: Meta["models"] = [];
    for (const m of d.models) {
      const k = byMat.get(m.mat);
      if (!k) return;
      models.push({ geo: ref(m.geo), mat: k });
    }
    const geos: Record<string, GeoRef> = {};
    for (const [k, g] of Object.entries(d.geos)) geos[k] = ref(g);
    const meta: Meta = {
      key,
      count: 0,
      geos,
      glass: ref(d.glass),
      water: d.water.map((w) => ({ spec: { ...w.spec, lamps: w.spec.lamps.map((v) => v.toArray()) }, geo: ref(w.geo) })),
      sheets: ref(d.sheets),
      jets: ref(d.jets),
      flames: ref(d.flames),
      particles: ref(d.particles),
      probe: d.probe.toArray(),
      bmin: d.bmin.toArray(),
      bmax: d.bmax.toArray(),
      center: d.center.toArray(),
      shelters: d.shelters,
      solids: d.solids,
      walls: d.walls,
      models,
    };
    meta.count = list.length;
    const db = await openDb();
    let tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).clear(); // chỉ giữ một bản mới nhất; "meta" ghi sau cùng = bản lưu đã đủ
    await done(tx);
    // ghi theo từng mẻ ~8 MB (mỗi mẻ một lần ghi), nghỉ giữa các mẻ
    let bytes = 0;
    let batch: [string, SGeo][] = [];
    let batchBytes = 0;
    const flush = async () => {
      if (!batch.length) return;
      const t = db.transaction(STORE, "readwrite");
      const st = t.objectStore(STORE);
      for (const [k, v] of batch) st.put(v, k);
      batch = [];
      batchBytes = 0;
      await done(t);
      await pause();
    };
    for (let i = 0; i < list.length; i++) {
      const p = packGeo(list[i]);
      let n = 0;
      for (const a of p.a) n += (a.d as unknown as ArrayBufferView).byteLength ?? 0;
      bytes += n;
      batch.push([`g${i}`, p]);
      batchBytes += n;
      if (batchBytes > 8 << 20) await flush();
    }
    await flush();
    tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(meta, "meta");
    await done(tx);
    db.close();
    console.info(`[biệt thự] đã lưu sẵn ${Math.round(bytes / 1048576)} MB`);
  } catch (e) {
    console.warn("Không lưu được biệt thự", e);
  }
}

/** khoá bản lưu: đổi phiên bản app hoặc kích thước gara thì dựng lại */
export const gardenCacheKey = (roomKey: string) => `${__APP_VERSION__}|${roomKey}`;
