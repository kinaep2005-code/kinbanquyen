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
export type LightSpots = { head: THREE.Vector3[]; tail: THREE.Vector3[]; found: boolean };

const LIGHT_NAME = /light|lamp|\bled|drl|lens|xenon|bulb|blinker|indicator|scheinwerfer/i;
const NOT_LIGHT = /bucket|interior|cabin|dash|mirror|window|brake_?disc/i;

function median(a: number[]) {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}
function pct(a: number[], p: number) {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
}

/**
 * Tìm cụm đèn trên mẫu xe: lấy các mảnh có tên (mesh/vật liệu) giống đèn hoặc vật liệu tự phát sáng,
 * gom đỉnh ở 22% đầu xe / đuôi xe, chia trái/phải rồi lấy điểm giữa của từng cụm.
 * Không tìm thấy thì ước lượng theo khung xe.
 */
function findLights(model: THREE.Object3D, size: THREE.Vector3): LightSpots {
  const L = size.x / 2;
  const front = L - size.x * 0.22;
  const pts = { hl: [] as THREE.Vector3[], hr: [] as THREE.Vector3[], tl: [] as THREE.Vector3[], tr: [] as THREE.Vector3[] };
  const v = new THREE.Vector3();
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry?.attributes.position) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const names = `${m.name} ${m.parent?.name ?? ""} ${mats.map((x) => x?.name ?? "").join(" ")}`;
    const glowing = mats.some((x) => {
      const s = x as THREE.MeshStandardMaterial;
      return !!s.emissive && (s.emissive.r + s.emissive.g + s.emissive.b > 0.6 || !!s.emissiveMap);
    });
    if (!(LIGHT_NAME.test(names) || glowing) || NOT_LIGHT.test(names)) return;
    const pos = m.geometry.attributes.position;
    const step = Math.max(1, Math.floor(pos.count / 6000));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      if (Math.abs(v.z) < size.z * 0.12) continue; // bỏ phần giữa (logo, đèn phanh trên cao…)
      if (v.x > front) (v.z > 0 ? pts.hl : pts.hr).push(v.clone());
      else if (v.x < -front) (v.z > 0 ? pts.tl : pts.tr).push(v.clone());
    }
  });
  const spot = (arr: THREE.Vector3[], head: boolean, z: number) => {
    if (arr.length < 12) {
      return new THREE.Vector3(head ? L : -L, size.y * (head ? 0.42 : 0.56), z * size.z * 0.33);
    }
    const xs = arr.map((p) => p.x);
    return new THREE.Vector3(head ? pct(xs, 0.9) : pct(xs, 0.1), median(arr.map((p) => p.y)), median(arr.map((p) => p.z)));
  };
  const found = pts.hl.length >= 12 && pts.hr.length >= 12;
  return {
    head: [spot(pts.hl, true, 1), spot(pts.hr, true, -1)],
    tail: [spot(pts.tl, false, 1), spot(pts.tr, false, -1)],
    found,
  };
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
  return wrap;
}

/** Hiện mẫu xe (.glb hoặc .gltf) người dùng nhập; trong lúc tải hoặc nếu lỗi thì hiện xe tự dựng. */
export function ModelCar({ path, flip, fallbackColor, onSize }: {
  path: string;
  flip: boolean;
  fallbackColor: string;
  /** báo kích thước xe và vị trí cụm đèn (sau khi chuẩn hóa) để đặt đèn pha, đèn hậu cho đúng chỗ */
  onSize?: (info: { size: THREE.Vector3; lights: LightSpots } | null) => void;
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
        onSize?.({ size: o.userData.size, lights: o.userData.lights });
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
