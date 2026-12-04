import { useMemo } from "react";
import * as THREE from "three";

/**
 * Xe coupe thể thao dựng bằng code (không dùng mẫu xe của hãng nào).
 * Đơn vị ~ mét, đầu xe hướng về +x, tâm xe ở gốc tọa độ, bánh chạm y = 0.
 */

const W = 1.62; // bề ngang thân (chưa tính bo cạnh)

function bodyShape() {
  const s = new THREE.Shape();
  s.moveTo(-2.18, 0.3);
  s.lineTo(-2.22, 0.6);
  s.quadraticCurveTo(-2.22, 0.86, -1.92, 0.9); // đuôi vểnh
  s.lineTo(-1.25, 0.93);
  s.lineTo(0.8, 0.9); // đường vai
  s.quadraticCurveTo(1.55, 0.82, 2.02, 0.63); // nắp capo
  s.quadraticCurveTo(2.3, 0.53, 2.22, 0.36); // mũi xe
  s.lineTo(2.08, 0.28);
  s.lineTo(-2.18, 0.3);
  return s;
}

function cabinShape() {
  const s = new THREE.Shape();
  s.moveTo(-1.42, 0.86);
  s.quadraticCurveTo(-0.95, 1.06, -0.38, 1.2); // kính sau
  s.quadraticCurveTo(0.05, 1.25, 0.32, 1.18); // nóc
  s.quadraticCurveTo(0.62, 1.05, 1.0, 0.86); // kính chắn gió
  s.lineTo(-1.42, 0.86);
  return s;
}

type Geos = {
  body: THREE.BufferGeometry;
  cabin: THREE.BufferGeometry;
  tire: THREE.BufferGeometry;
  rim: THREE.BufferGeometry;
  hub: THREE.BufferGeometry;
  caliper: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  tail: THREE.BufferGeometry;
  skirt: THREE.BufferGeometry;
};

let geos: Geos | null = null;
function getGeos(): Geos {
  if (geos) return geos;
  const body = new THREE.ExtrudeGeometry(bodyShape(), {
    depth: W, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.1, bevelSegments: 6, curveSegments: 24,
  });
  body.translate(0, 0, -W / 2);
  const cabin = new THREE.ExtrudeGeometry(cabinShape(), {
    depth: 1.14, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.06, bevelSegments: 5, curveSegments: 20,
  });
  cabin.translate(0, 0, -0.57);
  const tire = new THREE.CylinderGeometry(0.36, 0.36, 0.3, 40);
  tire.rotateX(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(0.255, 0.255, 0.31, 10); // 10 cạnh → trông như vành nhiều chấu
  rim.rotateX(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(0.07, 0.07, 0.32, 16);
  hub.rotateX(Math.PI / 2);
  const caliper = new THREE.BoxGeometry(0.16, 0.12, 0.08);
  const head = new THREE.BoxGeometry(0.06, 0.07, 0.42);
  const tail = new THREE.BoxGeometry(0.05, 0.05, 1.7);
  const skirt = new THREE.BoxGeometry(2.3, 0.08, 1.86);
  geos = { body, cabin, tire, rim, hub, caliper, head, tail, skirt };
  return geos;
}

const WHEELS: [number, number][] = [
  [1.38, 0.86], [1.38, -0.86], [-1.36, 0.88], [-1.36, -0.88],
];

export function Car({ color }: { color: string }) {
  const g = getGeos();
  const paint = useMemo(
    () => new THREE.MeshPhysicalMaterial({ color, metalness: 0.55, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.05 }),
    [color],
  );
  const shared = useMemo(
    () => ({
      glass: new THREE.MeshPhysicalMaterial({ color: "#06080b", metalness: 0.9, roughness: 0.04, clearcoat: 1 }),
      tire: new THREE.MeshStandardMaterial({ color: "#0d0d0f", roughness: 0.92 }),
      rim: new THREE.MeshStandardMaterial({ color: "#c7cad0", metalness: 1, roughness: 0.22 }),
      dark: new THREE.MeshStandardMaterial({ color: "#16171a", metalness: 0.6, roughness: 0.5 }),
      caliper: new THREE.MeshStandardMaterial({ color: "#d4001a", roughness: 0.4 }),
      head: new THREE.MeshBasicMaterial({ color: "#f4f7ff", toneMapped: false }),
      tail: new THREE.MeshBasicMaterial({ color: "#ff1028", toneMapped: false }),
    }),
    [],
  );

  return (
    <group>
      <mesh geometry={g.body} material={paint} />
      <mesh geometry={g.cabin} material={shared.glass} />
      <mesh geometry={g.skirt} material={shared.dark} position={[0, 0.3, 0]} />
      {WHEELS.map(([x, z]) => (
        <group key={`${x}${z}`} position={[x, 0.36, z]}>
          <mesh geometry={g.tire} material={shared.tire} />
          <mesh geometry={g.rim} material={shared.rim} />
          <mesh geometry={g.hub} material={shared.dark} />
          <mesh geometry={g.caliper} material={shared.caliper} position={[0.12, 0.1, z > 0 ? -0.06 : 0.06]} />
        </group>
      ))}
      {[0.58, -0.58].map((z) => (
        <mesh key={z} geometry={g.head} material={shared.head} position={[2.2, 0.56, z]} rotation-y={z > 0 ? -0.25 : 0.25} />
      ))}
      <mesh geometry={g.tail} material={shared.tail} position={[-2.27, 0.74, 0]} />
    </group>
  );
}

/** Bảng màu sơn chọn được cho từng xe. */
export const CAR_COLORS: { id: string; label: string; hex: string }[] = [
  { id: "red", label: "Đỏ", hex: "#b80d1f" },
  { id: "yellow", label: "Vàng", hex: "#e9b400" },
  { id: "chalk", label: "Trắng phấn", hex: "#d6d4cc" },
  { id: "black", label: "Đen", hex: "#121214" },
  { id: "blue", label: "Xanh dương", hex: "#1c3a8a" },
  { id: "teal", label: "Xanh ngọc", hex: "#1693b8" },
  { id: "green", label: "Xanh rêu", hex: "#2f6b3e" },
  { id: "orange", label: "Cam", hex: "#e2550c" },
  { id: "silver", label: "Bạc", hex: "#a9adb4" },
  { id: "purple", label: "Tím", hex: "#4f2380" },
];

export function defaultCarColor(seed: string) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CAR_COLORS[h % CAR_COLORS.length].hex;
}
