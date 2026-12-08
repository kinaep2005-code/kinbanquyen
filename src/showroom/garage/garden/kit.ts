import * as THREE from "three";
import { Bin, Occluders, type Up } from "./core";

/** các nhóm vật liệu của khu vườn (mỗi nhóm gộp thành một lần vẽ) */
export const BIN_NAMES = [
  "limestone", "granite", "ribbed", "concrete", "teak", "teakDark", "fabric", "plain", "gloss", "metal", "dark",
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
};

export function makeBins(): Bins {
  return Object.fromEntries(BIN_NAMES.map((k) => [k, new Bin()])) as Bins;
}
