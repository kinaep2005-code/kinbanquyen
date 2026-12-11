import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Bin, at } from "./core";
import type { Kit } from "./kit";

/*
 * Nội thất mẫu thật (Poly Haven, giấy phép CC0 – dùng tự do): ghế bành, ghế lounge, bàn trà, bàn ăn ngoài
 * trời, đèn thả, chậu cây, gối… Mỗi mẫu được nạp một lần, đặt vào vườn / trong nhà rồi nướng ánh sáng như
 * mọi vật khác (đèn vườn, đèn trong nhà, bóng che), dùng ảnh màu / pháp tuyến / độ nhám của chính mẫu.
 */
export const MODEL_IDS = [
  "mid_century_lounge_chair", "modern_arm_chair_01", "coffee_table_round_01", "modern_coffee_table_01",
  "modern_ceiling_lamp_01", "outdoor_table_chair_set_01", "side_table_01", "potted_plant_02", "potted_plant_04",
  "dining_chair_02", "Ottoman_01", "throw_pillows_01", "sofa_02", "dining_table", "potted_plant_01", "bar_chair_round_01",
  "modern_wooden_cabinet", "ceramic_vase_01", "ceramic_vase_02", "ceramic_vase_03", "marble_bust_01", "chess_set",
  "modern_coffee_table_02", "desk_lamp_arm_01", "small_wooden_table_01", "drawer_cabinet", "fancy_picture_frame_01",
] as const;
export type ModelId = (typeof MODEL_IDS)[number];

type Part = { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial };
type Model = { parts: Part[]; size: THREE.Vector3 };
const cache = new Map<ModelId, Promise<Model>>();

function loadOne(id: ModelId): Promise<Model> {
  let p = cache.get(id);
  if (!p) {
    p = new GLTFLoader().loadAsync(`/models/${id}/${id}.gltf`).then((g) => {
      g.scene.updateMatrixWorld(true);
      const parts: Part[] = [];
      g.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
        for (const k of Object.keys(geo.attributes)) if (k !== "position" && k !== "normal" && k !== "uv") geo.deleteAttribute(k);
        parts.push({ geo, mat: m.material as THREE.MeshStandardMaterial });
      });
      // gốc mẫu: giữa đáy
      const box = new THREE.Box3();
      for (const q of parts) {
        q.geo.computeBoundingBox();
        box.union(q.geo.boundingBox!);
      }
      const c = box.getCenter(new THREE.Vector3());
      for (const q of parts) q.geo.translate(-c.x, -box.min.y, -c.z);
      return { parts, size: box.getSize(new THREE.Vector3()) };
    });
    cache.set(id, p);
  }
  return p;
}

/** nạp sẵn mọi mẫu (song song) trước khi dựng vườn */
export async function loadModels() {
  const out = new Map<ModelId, Model>();
  await Promise.all(MODEL_IDS.map(async (id) => out.set(id, await loadOne(id).catch((e) => {
    console.warn("Không nạp được mẫu", id, e);
    return { parts: [], size: new THREE.Vector3() };
  }))));
  return out;
}

export type ModelBins = Map<THREE.Material, { bin: Bin; mat: THREE.MeshStandardMaterial }>;

/** đặt một mẫu: gốc ở giữa đáy, quay quanh trục đứng; trả về kích thước sau khi co giãn */
export function place(k: Kit, id: ModelId, x: number, y: number, z: number, yaw = 0, s = 1) {
  const m = k.models.get(id);
  if (!m || !m.parts.length) return null;
  const M = at(x, y, z, yaw).multiply(new THREE.Matrix4().makeScale(s, s, s));
  for (const q of m.parts) {
    let e = k.modelBins.get(q.mat);
    if (!e) k.modelBins.set(q.mat, (e = { bin: new Bin(), mat: q.mat }));
    e.bin.add(q.geo.clone().applyMatrix4(M), "#ffffff", { seed: Math.floor(k.r() * 1e6), dirK: 0.6, ray: false });
  }
  // vật cản cho bóng che (AO) quanh chân đồ đạc
  const hx = (m.size.x * s) / 2, hz = (m.size.z * s) / 2;
  const c = Math.abs(Math.cos(yaw)), sn = Math.abs(Math.sin(yaw));
  const ex = hx * c + hz * sn, ez = hx * sn + hz * c;
  k.occ.add(x - ex, y, z - ez, x + ex, y + m.size.y * s, z + ez);
  return m.size.clone().multiplyScalar(s);
}

/**
 * Tên cố định cho từng vật liệu của mẫu ("tên mẫu#thứ tự phần"), để bản biệt thự lưu sẵn tìm lại đúng
 * vật liệu gốc (ảnh màu, pháp tuyến…) khi đọc lên ở lần mở app sau.
 */
export async function modelMaterialKeys() {
  const byMat = new Map<THREE.Material, string>();
  const byKey = new Map<string, THREE.MeshStandardMaterial>();
  const all = await loadModels();
  for (const [id, m] of all)
    m.parts.forEach((q, i) => {
      const key = `${id}#${i}`;
      byKey.set(key, q.mat);
      if (!byMat.has(q.mat)) byMat.set(q.mat, key);
    });
  return { byMat, byKey };
}
