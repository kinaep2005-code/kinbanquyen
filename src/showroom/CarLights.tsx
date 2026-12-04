import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { GlowMat } from "./ModelCar";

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

function glow(inner: string, mid: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(0.25, mid);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let tex: { head: THREE.Texture; tail: THREE.Texture; pool: THREE.Texture } | null = null;
function textures() {
  if (!tex) {
    // vũng sáng đèn pha trên sàn: dài về phía trước, sáng ở gần đầu xe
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
    const pool = new THREE.CanvasTexture(c);
    pool.colorSpace = THREE.SRGBColorSpace;
    tex = {
      head: glow("rgba(255,255,255,1)", "rgba(190,215,255,0.55)"),
      tail: glow("rgba(255,120,120,1)", "rgba(255,10,30,0.6)"),
      pool,
    };
  }
  return tex;
}

/** Luồng sáng đèn pha (hình nón mờ), cùng kiểu shader với đèn rọi trên trần. */
function beamMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uStrength: { value: 0 } },
    vertexShader: `
      varying float vA; varying vec3 vN; varying vec3 vView;
      void main() {
        vA = 1.0 - uv.y;                          // 0 ở bóng đèn → 1 ở cuối luồng sáng
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uStrength;
      varying float vA; varying vec3 vN; varying vec3 vView;
      void main() {
        float facing = abs(dot(normalize(vN), normalize(vView)));
        float a = pow(facing, 2.0) * pow(1.0 - vA, 1.6) * smoothstep(0.0, 0.06, vA);
        gl_FragColor = vec4(vec3(0.82, 0.88, 1.0) * a * uStrength, 1.0);
      }`,
  });
}

/**
 * Đèn pha + đèn hậu cho mọi loại xe (xe tự dựng hay mẫu .glb): đặt theo kích thước xe, đầu xe hướng +x,
 * bánh chạm y = 0. Gồm quầng sáng ở bóng đèn, luồng sáng hắt ra trước, vũng sáng trên sàn và một đèn
 * thật chiếu sáng sàn/bục phía trước.
 */
export function CarLights({ spots, level, floorY, glow }: { spots: Spots; level: React.RefObject<number>; floorY: number; glow?: GlowMat[] }) {
  const t = textures();
  const L = Math.max(spots.head[0].x, spots.head[1].x);
  const headY = (spots.head[0].y + spots.head[1].y) / 2;
  const mats = useMemo(
    () => ({
      head: new THREE.SpriteMaterial({ map: t.head, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0, toneMapped: false }),
      tail: new THREE.SpriteMaterial({ map: t.tail, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0, toneMapped: false }),
      pool: new THREE.MeshBasicMaterial({ map: t.pool, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0, toneMapped: false }),
      beam: beamMaterial(),
    }),
    [t],
  );
  const beamGeo = useMemo(() => {
    const g = new THREE.ConeGeometry(1.1, 5.5, 32, 1, true);
    g.translate(0, -2.75, 0); // đỉnh nón ở gốc, thân nón kéo dài về -y
    return g;
  }, []);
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
    mats.head.opacity = Math.min(1, k);
    mats.tail.opacity = Math.min(1, k * 1.1);
    mats.pool.opacity = Math.min(1, k) * 0.5;
    mats.beam.uniforms.uStrength.value = k * 0.32;
    spot.intensity = 48 * k;
    // chính cụm đèn trên mẫu xe sáng lên (đúng hình dạng đèn thật)
    if (glow) for (const g of glow) g.mat.emissiveIntensity = g.base * (1 + 3 * Math.min(1.2, k));
  });
  useEffect(() => () => glow?.forEach((g) => (g.mat.emissiveIntensity = g.base)), [glow]);

  return (
    <group visible={true}>
      <primitive object={target} />
      <primitive object={spot} />
      {spots.head.map((p, i) => (
        <group key={`h${i}`}>
          {/* quầng sáng vừa cỡ cụm đèn, đặt nhô ra trước mặt đèn một chút để không bị thân xe che */}
          <sprite material={mats.head} position={[p.x + 0.06, p.y, p.z]} scale={spots.headSize * 1.9} renderOrder={6} />
          <sprite material={mats.head} position={[p.x + 0.07, p.y, p.z]} scale={spots.headSize * 0.7} renderOrder={6} />
          {/* luồng sáng: xoay nón cho thân nón hướng ra trước (+x), chúi xuống một chút */}
          <mesh geometry={beamGeo} material={mats.beam} position={[p.x, p.y, p.z]} rotation-z={Math.PI / 2 - 0.1} renderOrder={5} />
        </group>
      ))}
      {spots.tail.map((p, i) => (
        <sprite key={`t${i}`} material={mats.tail} position={[p.x - 0.05, p.y, p.z]} scale={spots.tailSize * 1.8} renderOrder={6} />
      ))}
      <mesh material={mats.pool} rotation-x={-Math.PI / 2} position={[L + 3.2, floorY + 0.01, 0]} renderOrder={4}>
        <planeGeometry args={[7, 3.4]} />
      </mesh>
    </group>
  );
}
