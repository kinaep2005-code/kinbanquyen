import { useEffect, useState } from "react";
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { convertFileSrc } from "@tauri-apps/api/core";
import { Car } from "./Car";

/** Chiều dài chuẩn (bằng xe tự dựng) để mọi mẫu xe nhập vào đều vừa bục. */
const TARGET_LENGTH = 4.5;

let loader: GLTFLoader | null = null;
function getLoader() {
  if (loader) return loader;
  const draco = new DRACOLoader();
  draco.setDecoderPath("/draco/"); // file giải nén đi kèm app, không cần mạng
  loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader;
}

const cache = new Map<string, Promise<GLTF>>();
function loadModel(url: string) {
  let p = cache.get(url);
  if (!p) {
    p = getLoader().loadAsync(url);
    cache.set(url, p);
    p.catch(() => cache.delete(url));
  }
  return p;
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

/** Hiện mẫu xe .glb người dùng nhập; trong lúc tải hoặc nếu lỗi thì hiện xe tự dựng. */
export function ModelCar({ path, flip, fallbackColor }: { path: string; flip: boolean; fallbackColor: string }) {
  const [obj, setObj] = useState<THREE.Object3D | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    const url = /^(https?:|data:|blob:|\/)/.test(path) ? path : convertFileSrc(path);
    loadModel(url)
      .then((gltf) => alive && setObj(normalize(gltf.scene, flip)))
      .catch((e) => {
        console.error("Không tải được mẫu xe:", e);
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [path, flip]);

  if (!obj || failed) return <Car color={fallbackColor} />;
  return <primitive object={obj} />;
}
