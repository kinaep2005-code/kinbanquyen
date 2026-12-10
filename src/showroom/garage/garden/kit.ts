import * as THREE from "three";
import { Bin, Occluders, type Up } from "./core";
import type { ModelBins, ModelId } from "./models";

/** các nhóm vật liệu của khu vườn (mỗi nhóm gộp thành một lần vẽ) */
export const BIN_NAMES = [
  "limestone", "granite", "ribbed", "concrete", "oak", "paint", "teak", "teakDark", "fabric", "plain", "gloss", "metal", "dark",
  "terrain", "mulch", "pebbles", "eucBark", "oliveBark",
  "euc", "shrubA", "shrubB", "shrubC", "olive", "box", "frond", "blade", "glow",
] as const;
export type BinName = (typeof BIN_NAMES)[number];
export type Bins = Record<BinName, Bin>;

/** bộ đồ nghề dựng vườn: các nhóm hình, đèn nướng, vật cản AO, kính */
export type Kit = {
  B: Bins;
  ups: Up[];
  occ: Occluders;
  glass: THREE.BufferGeometry[];
  r: () => number;
  /** mẫu nội thất đã nạp và các nhóm hình theo vật liệu của mẫu */
  models: Map<ModelId, { parts: { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial }[]; size: THREE.Vector3 }>;
  modelBins: ModelBins;
};

export function makeBins(): Bins {
  return Object.fromEntries(BIN_NAMES.map((k) => [k, new Bin()])) as Bins;
}
