import { useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

/** Kích thước xe chuẩn (xe tự dựng): dài, cao, rộng — mẫu xe nhập vào báo kích thước thật của nó. */
export const DEFAULT_CAR_SIZE = new THREE.Vector3(4.5, 1.3, 1.9);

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
export function CarLights({ size, level, floorY }: { size: THREE.Vector3; level: React.RefObject<number>; floorY: number }) {
  const t = textures();
  const L = size.x / 2;
  const headY = Math.max(0.35, size.y * 0.42);
  const tailY = Math.max(0.45, size.y * 0.56);
  const zs = [size.z * 0.33, -size.z * 0.33];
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
  });

  return (
    <group visible={true}>
      <primitive object={target} />
      <primitive object={spot} />
      {zs.map((z) => (
        <group key={z}>
          <sprite material={mats.head} position={[L + 0.03, headY, z]} scale={1.3} renderOrder={6} />
          <sprite material={mats.head} position={[L + 0.04, headY, z]} scale={0.42} renderOrder={6} />
          <sprite material={mats.tail} position={[-L - 0.03, tailY, z]} scale={0.95} renderOrder={6} />
          {/* luồng sáng: xoay nón cho thân nón hướng ra trước (+x), chúi xuống một chút */}
          <mesh geometry={beamGeo} material={mats.beam} position={[L, headY, z]} rotation-z={Math.PI / 2 - 0.1} renderOrder={5} />
        </group>
      ))}
      <mesh material={mats.pool} rotation-x={-Math.PI / 2} position={[L + 3.2, floorY + 0.01, 0]} renderOrder={4}>
        <planeGeometry args={[7, 3.4]} />
      </mesh>
    </group>
  );
}
