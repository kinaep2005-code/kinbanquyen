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
  if (size.z > size.x) model.rotation.y = -Math.PI / 2; // xe nằm dọc trục z → xoay cho nằm dọc trục x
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
  return wrap;
}

const isPaint = (mat: THREE.Material) => /paint|body/i.test(mat.name) && !(mat as THREE.MeshStandardMaterial).map;

/**
 * Sơn lại thân xe theo màu người dùng chọn: chỉ đổi vật liệu tên có "paint"/"body" và không có
 * ảnh livery. Mỗi xe một bản sao vật liệu riêng để 2 xe cùng mẫu vẫn khác màu được.
 */
function applyPaint(root: THREE.Object3D, color: string | undefined) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const next = mats.map((mat) => {
      const orig: THREE.Material = mat.userData.paintOriginal ?? mat;
      if (!isPaint(orig)) return mat;
      if (!color) return orig;
      const c = mat.userData.paintOriginal ? mat : orig.clone();
      c.userData.paintOriginal = orig;
      (c as THREE.MeshStandardMaterial).color.set(color);
      return c;
    });
    m.material = Array.isArray(m.material) ? next : next[0];
  });
}

/** Hiện mẫu xe (.glb hoặc .gltf) người dùng nhập; trong lúc tải hoặc nếu lỗi thì hiện xe tự dựng. */
export function ModelCar({ path, flip, paint, fallbackColor }: { path: string; flip: boolean; paint?: string; fallbackColor: string }) {
  const [obj, setObj] = useState<THREE.Object3D | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    loadModel(path)
      .then((gltf) => {
        lightenGlass(gltf.scene);
        if (alive) setObj(normalize(gltf.scene, flip));
      })
      .catch((e) => {
        console.error("Không tải được mẫu xe:", e);
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [path, flip]);

  useEffect(() => {
    if (obj) applyPaint(obj, paint);
  }, [obj, paint]);

  if (!obj || failed) return <Car color={fallbackColor} />;
  return <primitive object={obj} />;
}
