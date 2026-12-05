import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

/**
 * Màn mở đầu khi mở app (~4,4 giây): gara tối, cửa cuốn đóng → nổ máy, đèn pha trong gara chớp sáng,
 * ánh sáng lọt qua khe cửa → cửa cuốn kéo lên lộ chiếc xe đang bật đèn → camera lùi ra, đèn trần
 * showroom bật lần lượt từng dãy, chữ KINBANQUYEN hiện lên.
 */
export const INTRO = {
  engineAt: 0.3, // nổ máy
  doorFrom: 1.15, // cửa bắt đầu kéo lên
  doorTo: 2.55, // cửa lên hết
  cameraBack: 2.35, // camera bắt đầu lùi về chỗ cũ
  clunks: [2.55, 2.85, 3.15], // đèn trần bật từng dãy
  end: 4.4,
};

const smooth = (x: number) => {
  const t = THREE.MathUtils.clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

/** Độ cao mép dưới cửa cuốn (0 = đóng sát sàn). Lúc đầu hé 6 cm cho ánh đèn lọt ra. */
export function introDoor(t: number) {
  const k = smooth((t - INTRO.doorFrom) / (INTRO.doorTo - INTRO.doorFrom));
  // kéo lên hơi khựng lúc đầu như mô-tơ cửa cuốn thật
  return 0.06 + (0.35 * k + 0.65 * k * k) * 6.2;
}

/** Đèn trong phòng 0..1: tối hẳn, rồi bật từng dãy (mỗi dãy sáng bừng rồi dịu lại một chút). */
export function introRoom(t: number) {
  let k = 0.02;
  INTRO.clunks.forEach((at, i) => {
    if (t >= at) {
      const step = (i + 1) / INTRO.clunks.length;
      const flash = Math.max(0, 1 - (t - at) / 0.18) * 0.12;
      k = Math.max(k, step + flash);
    }
  });
  return Math.min(1.1, k);
}

/** Đèn xe 0..1: chớp một cái lúc nổ máy rồi sáng hẳn, cửa mở xong thì dịu dần. */
export function introLights(t: number) {
  const s = t - INTRO.engineAt;
  if (s < 0.25) return 0;
  if (s < 0.34) return 1;
  if (s < 0.48) return 0.1;
  if (t < 3.3) return Math.min(1, 0.1 + 0.9 * ((s - 0.48) / 0.4));
  return Math.max(0, 1 - (t - 3.3) / 1.1);
}

let doorTex: THREE.CanvasTexture | null = null;
/** Lá cửa cuốn: các nan kim loại ngang, mỗi nan có gờ sáng ở trên và rãnh tối ở dưới. */
function doorTexture() {
  if (!doorTex) {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 256;
    const ctx = c.getContext("2d")!;
    const slats = 8;
    const h = c.height / slats;
    for (let i = 0; i < slats; i++) {
      const y = i * h;
      const g = ctx.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, "#9aa0a8");
      g.addColorStop(0.12, "#d5d9de");
      g.addColorStop(0.45, "#7d838b");
      g.addColorStop(0.82, "#5b6068");
      g.addColorStop(1, "#202226");
      ctx.fillStyle = g;
      ctx.fillRect(0, y, c.width, h);
    }
    doorTex = new THREE.CanvasTexture(c);
    doorTex.colorSpace = THREE.SRGBColorSpace;
    doorTex.wrapS = doorTex.wrapT = THREE.RepeatWrapping;
    doorTex.repeat.set(10, 7);
    doorTex.anisotropy = 8;
  }
  return doorTex;
}

let leakTex: THREE.CanvasTexture | null = null;
/** Vệt sáng hắt ra sàn qua khe cửa: sáng ở mép cửa, nhạt dần về phía camera. */
function leakTexture() {
  if (!leakTex) {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext("2d")!;
    const g = ctx.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, "rgba(220,232,255,1)");
    g.addColorStop(0.25, "rgba(190,210,255,0.45)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 64);
    // hai bên mép mờ dần
    const s = ctx.createLinearGradient(0, 0, 256, 0);
    s.addColorStop(0, "rgba(0,0,0,1)");
    s.addColorStop(0.2, "rgba(0,0,0,0)");
    s.addColorStop(0.8, "rgba(0,0,0,0)");
    s.addColorStop(1, "rgba(0,0,0,1)");
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = s;
    ctx.fillRect(0, 0, 256, 64);
    leakTex = new THREE.CanvasTexture(c);
    leakTex.colorSpace = THREE.SRGBColorSpace;
  }
  return leakTex;
}

/**
 * Cửa cuốn gara trước xe đang chọn. `at`: thời điểm bắt đầu intro (performance.now), null = đang đợi
 * (cửa đóng). `lights`: độ sáng đèn xe hiện tại, để vệt sáng qua khe cửa chớp theo đèn pha.
 */
export function GarageDoor({ at, z, lights }: { at: React.RefObject<number | null>; z: number; lights: React.RefObject<number> }) {
  const door = useRef<THREE.Group>(null!);
  const leak = useRef<THREE.MeshBasicMaterial>(null!);
  const mat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: doorTexture(),
        metalness: 0.55,
        roughness: 0.5,
        emissive: new THREE.Color("#30343b"),
        emissiveMap: doorTexture(),
        emissiveIntensity: 0.8,
      }),
    [],
  );
  useFrame(() => {
    const t = at.current === null ? 0 : (performance.now() - at.current) / 1000;
    const y = introDoor(t);
    door.current.position.y = y;
    door.current.visible = y < 6;
    // khe cửa càng hé, ánh đèn hắt ra càng rộng; mở cao rồi thì tắt vệt sáng (đã thấy thẳng đèn xe)
    const open = THREE.MathUtils.clamp(1 - (y - 0.06) / 1.2, 0, 1);
    leak.current.opacity = Math.min(1, lights.current * 1.2) * open;
  });
  return (
    <group>
      <group ref={door}>
        {/* lá cửa: mép dưới ở y = 0 của nhóm */}
        <mesh material={mat} position={[0, 3.2, z]}>
          <planeGeometry args={[16, 6.4]} />
        </mesh>
        {/* thanh đáy cửa */}
        <mesh position={[0, 0.05, z + 0.03]}>
          <boxGeometry args={[16, 0.1, 0.06]} />
          <meshStandardMaterial color="#2a2c31" metalness={0.8} roughness={0.35} />
        </mesh>
      </group>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.006, z + 0.9]} renderOrder={30}>
        <planeGeometry args={[7, 1.8]} />
        <meshBasicMaterial ref={leak} map={leakTexture()} transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
    </group>
  );
}
