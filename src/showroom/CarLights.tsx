import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { GlowMat, LightOverlay } from "./ModelCar";

/** Kích thước xe chuẩn (xe tự dựng): dài, cao, rộng — mẫu xe nhập vào báo kích thước thật của nó. */
export const DEFAULT_CAR_SIZE = new THREE.Vector3(4.5, 1.3, 1.9);

/** Cụm đèn của xe tự dựng (đúng chỗ các khối đèn trong Car.tsx). */
export const DEFAULT_LIGHTS = {
  head: [new THREE.Vector3(2.22, 0.56, 0.58), new THREE.Vector3(2.22, 0.56, -0.58)],
  tail: [new THREE.Vector3(-2.29, 0.74, 0.62), new THREE.Vector3(-2.29, 0.74, -0.62)],
  headSize: 0.26,
  tailSize: 0.24,
};
type Spots = { head: THREE.Vector3[]; tail: THREE.Vector3[]; headSize: number; tailSize: number };

/**
 * Nhịp "khởi động" khi bấm CHƠI, khớp với tiếng pô M4 (đề 0–1,2 s, gầm 1,2–1,8 s, rồ thêm 2,7–3 s).
 * lights: độ sáng đèn xe 0..1 (chớp 1 cái như đèn chạy ngày rồi sáng hẳn).
 * shake: độ rung của xe/camera 0..1.
 */
export function launchCurve(t: number) {
  let lights: number;
  if (t < 0.25) lights = 0;
  else if (t < 0.34) lights = 1;
  else if (t < 0.48) lights = 0.08;
  else if (t < 0.95) lights = 0.08 + 0.92 * ((t - 0.48) / 0.47) ** 0.6;
  else lights = 1;
  let shake = 0.1;
  if (t > 0.1 && t < 1.2) shake = 0.3;
  else if (t >= 1.2 && t < 1.9) shake = 1 - (t - 1.2) * 0.9;
  else if (t >= 2.7 && t < 3.05) shake = 0.6;
  // gầm máy thì đèn sáng bừng lên một chút
  if (t >= 1.2 && t < 1.8) lights *= 1.15;
  return { lights, shake };
}

let poolTex: THREE.Texture | null = null;
/** Vũng sáng đèn pha trên sàn: dài về phía trước, sáng ở gần đầu xe. */
function poolTexture() {
  if (!poolTex) {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext("2d")!;
    const g = ctx.createRadialGradient(40, 64, 0, 40, 64, 220);
    g.addColorStop(0, "rgba(225,235,255,0.9)");
    g.addColorStop(0.4, "rgba(200,215,255,0.35)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 128);
    poolTex = new THREE.CanvasTexture(c);
    poolTex.colorSpace = THREE.SRGBColorSpace;
  }
  return poolTex;
}

/**
 * Bật đèn xe: chính các cụm đèn trên mẫu xe sáng lên (lớp sáng phủ đúng mặt đèn + vật liệu phát sáng
 * của đèn sáng hơn), cộng một đèn thật chiếu xuống sàn và vũng sáng trước đầu xe. Không vẽ quầng sáng
 * hay luồng sáng nào lơ lửng bên ngoài xe.
 */
export function CarLights({ spots, level, floorY, glow, overlays }: {
  spots: Spots;
  level: React.RefObject<number>;
  floorY: number;
  glow?: GlowMat[];
  overlays?: LightOverlay[];
}) {
  const L = Math.max(spots.head[0].x, spots.head[1].x);
  const headY = (spots.head[0].y + spots.head[1].y) / 2;
  const pool = useMemo(
    () => new THREE.MeshBasicMaterial({ map: poolTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0, toneMapped: false }),
    [],
  );
  const target = useMemo(() => {
    const o = new THREE.Object3D();
    o.position.set(L + 6, floorY, 0);
    return o;
  }, [L, floorY]);
  const spot = useMemo(() => {
    const s = new THREE.SpotLight("#e8eeff", 0, 16, 0.62, 0.75, 1.4);
    s.position.set(L - 0.1, headY, 0);
    s.target = target;
    return s;
  }, [L, headY, target]);

  useFrame(() => {
    const k = level.current;
    pool.opacity = Math.min(1, k) * 0.5;
    spot.intensity = 48 * k;
    if (glow) for (const g of glow) g.mat.emissiveIntensity = g.base * (1 + 3 * Math.min(1.2, k));
    if (overlays)
      for (const o of overlays) {
        o.mat.opacity = Math.min(1, o.kind === "head" ? k : k * 1.1);
        o.mesh.visible = k > 0.004;
      }
  });
  useEffect(
    () => () => {
      glow?.forEach((g) => (g.mat.emissiveIntensity = g.base));
      overlays?.forEach((o) => {
        o.mat.opacity = 0;
        o.mesh.visible = false;
      });
    },
    [glow, overlays],
  );

  return (
    <group>
      <primitive object={target} />
      <primitive object={spot} />
      <mesh material={pool} rotation-x={-Math.PI / 2} position={[L + 3.2, floorY + 0.01, 0]} renderOrder={4}>
        <planeGeometry args={[7, 3.4]} />
      </mesh>
    </group>
  );
}
