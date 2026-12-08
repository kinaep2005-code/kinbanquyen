import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { ContactShadows, MeshReflectorMaterial, RoundedBox } from "@react-three/drei";
import * as THREE from "three";
import { useDim, useLamp } from "./dim";
import { CEIL, DOOR_X, PLINTH_H, PLINTH_R, POD_H, POD_R, RED, SCREEN_R, SCREEN_Y0, SCREEN_Y1, type Room, type Spot } from "./layout";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { leafCards, leafTexture } from "./Garden";
import { artTexture, brushedTexture, canvasTex, glassSheen, groutTexture, tileTexture, treadBump, treadTexture, walnutTexture } from "./textures";

/** bầu trời đen: vật liệu chỉ nhận đèn thật, không ăn màu các tấm sáng ảo */
export const blackEnv = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 4;
  const t = new THREE.CubeTexture([c, c, c, c, c, c]);
  t.needsUpdate = true;
  return t;
})();

const mid = (r: Room) => ({ cx: (r.x0 + r.x1) / 2, cz: (r.z0 + r.z1) / 2, w: r.x1 - r.x0, d: r.z1 - r.z0 });

/* ---------- sàn: gương đen, phản chiếu mạnh ở góc xiên, yếu khi nhìn thẳng xuống ---------- */
export function Floor({ room, onClick }: { room: Room; onClick?: () => void }) {
  const { cx, cz, w, d } = mid(room);
  const tile = useMemo(() => {
    const t = tileTexture().clone();
    t.repeat.set(w / 4, d / 4);
    t.needsUpdate = true;
    return t;
  }, [w, d]);
  const grout = useMemo(() => {
    const t = groutTexture().clone();
    t.repeat.set(w / 4, d / 4);
    t.needsUpdate = true;
    return t;
  }, [w, d]);
  const ref = useRef<THREE.MeshStandardMaterial>(null!);
  useEffect(() => {
    const m = ref.current;
    const orig = Object.getPrototypeOf(m).onBeforeCompile as (s: THREE.WebGLProgramParametersWithUniforms, r: THREE.WebGLRenderer) => void;
    m.onBeforeCompile = (s, r) => {
      orig.call(m, s, r);
      s.fragmentShader = s.fragmentShader.replace(
        "diffuseColor.rgb = diffuseColor.rgb * ((1.0 - min(1.0, mirror)) + newMerge.rgb * mixStrength);",
        `float fres = pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 2.2);
         diffuseColor.rgb = diffuseColor.rgb * ((1.0 - min(1.0, mirror)) + newMerge.rgb * mixStrength * mix(0.22, 1.25, fres));`,
      );
    };
    m.customProgramCacheKey = () => "fresnel-floor";
    m.needsUpdate = true;
  }, []);
  return (
    <>
      <mesh rotation-x={-Math.PI / 2} position={[cx, 0, cz]} onClick={(e) => e.delta < 6 && onClick?.()}>
        <planeGeometry args={[w, d]} />
        <MeshReflectorMaterial ref={ref as never} map={tile} envMap={blackEnv} blur={[6, 3]} resolution={1024} mixBlur={0.05} mixStrength={26}
          roughness={0.15} metalness={0} depthScale={0} mirror={0} color="#ffffff" />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[cx, 0.003, cz]} renderOrder={1}>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial color="#6d7178" roughness={0.9} alphaMap={grout} transparent opacity={0.55} depthWrite={false} />
      </mesh>
    </>
  );
}

/* ---------- trần trắng, đĩa trần treo trên bục có đèn hắt, khe sáng, đèn âm trần ---------- */
export function downlights(room: Room) {
  const out: [number, number][] = [];
  for (let x = room.x0 + 2; x <= room.x1 - 1.99; x += 3) out.push([x, room.z0 + 0.6]);
  for (let x = room.x0 + 2; x <= room.x1 - 1.99; x += 3) out.push([x, room.z1 - 1.4]);
  for (let z = room.z0 + 3; z <= room.z1 - 3; z += 3) out.push([room.x0 + 1.4, z]);
  return out;
}

export function Ceiling({ room }: { room: Room }) {
  const { cx, cz, w, d } = mid(room);
  const disc = 4.7;
  const plaster = useRef<THREE.MeshStandardMaterial>(null!);
  const discMat = useRef<THREE.MeshStandardMaterial>(null!);
  useDim((k) => {
    plaster.current.emissiveIntensity = 0.3 * k;
    discMat.current.emissiveIntensity = 0.28 * k;
  });
  const cove = useLamp([2.4, 2.3, 2.1], { transparent: true, opacity: 0.55 });
  const edge = useLamp([5, 4.8, 4.4]);
  const slot = useLamp([4, 3.9, 3.6]);
  const dot = useLamp([7, 6.8, 6.2]);
  const dl = useMemo(() => downlights(room), [room]);
  return (
    <>
      <mesh rotation-x={Math.PI / 2} position={[cx, CEIL, cz]}>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial ref={plaster} color="#f1efeb" emissive="#e9e6e0" emissiveIntensity={0.3} roughness={0.95} />
      </mesh>
      <group position={[0, CEIL - 0.28, 0]}>
        <mesh>
          <cylinderGeometry args={[disc, disc, 0.16, 128]} />
          <meshStandardMaterial ref={discMat} color="#f4f2ee" emissive="#efece6" emissiveIntensity={0.28} roughness={0.9} />
        </mesh>
        <mesh position-y={0.27} rotation-x={Math.PI / 2} material={cove}><ringGeometry args={[disc - 0.05, disc + 0.55, 128]} /></mesh>
        <mesh position-y={-0.081} rotation-x={Math.PI / 2} material={edge}><ringGeometry args={[disc - 0.03, disc, 128]} /></mesh>
      </group>
      {[-8.4, 8.4].map((x) => (
        <mesh key={x} position={[x, CEIL - 0.004, cz]} rotation-x={Math.PI / 2} material={slot}><planeGeometry args={[0.05, d - 4]} /></mesh>
      ))}
      {dl.map(([x, z], i) => (
        <mesh key={i} position={[x, CEIL - 0.004, z]} rotation-x={Math.PI / 2} material={dot}><circleGeometry args={[0.06, 20]} /></mesh>
      ))}
    </>
  );
}

/* ---------- cụm đèn rọi trên trần, chiếu vào từng xe ---------- */
function Cluster({ pos, aim, heads = 3 }: { pos: [number, number, number]; aim: THREE.Vector3; heads?: number }) {
  const lens = useLamp([9, 8.6, 7.8]);
  const yaw = Math.atan2(aim.x - pos[0], aim.z - pos[2]);
  const w = heads * 0.24 + 0.06;
  return (
    <group position={pos} rotation-y={yaw}>
      <mesh position-y={0.002}><boxGeometry args={[w + 0.04, 0.02, 0.32]} /><meshStandardMaterial color="#0c0c0e" roughness={0.5} /></mesh>
      {Array.from({ length: heads }, (_, i) => (
        <group key={i} position={[-w / 2 + 0.15 + i * 0.24, -0.01, 0]} rotation-x={-0.35}>
          <mesh><cylinderGeometry args={[0.085, 0.085, 0.06, 28]} /><meshStandardMaterial color="#141416" metalness={0.6} roughness={0.35} /></mesh>
          <mesh position-y={-0.031} rotation-x={Math.PI / 2} material={lens}><circleGeometry args={[0.05, 24]} /></mesh>
        </group>
      ))}
    </group>
  );
}

function Rig({ pos, aim, power }: { pos: [number, number, number]; aim: THREE.Vector3; power: number }) {
  const light = useRef<THREE.SpotLight>(null!);
  useEffect(() => {
    light.current.target.position.copy(aim);
    light.current.target.updateMatrixWorld();
  }, [aim]);
  useDim((k) => void (light.current.intensity = power * k), [power]);
  return (
    <>
      <Cluster pos={pos} aim={aim} />
      <spotLight ref={light} position={pos} angle={0.42} penumbra={0.75} intensity={power} distance={14} decay={1.5} color="#fff6ea" />
    </>
  );
}

/** 4 cụm quanh bục giữa; các xe khác 2 cụm mỗi xe (nhiều xe thì 1 cụm để card đồ họa đỡ nặng). */
export function CarSpots({ spots }: { spots: Spot[] }) {
  const rigs = useMemo(() => {
    const out: { pos: [number, number, number]; aim: THREE.Vector3; power: number }[] = [];
    const others = spots.length - 1;
    spots.forEach((s, i) => {
      const aim = new THREE.Vector3(s.x, 0.6, s.z);
      if (s.main) {
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
          out.push({ pos: [s.x + Math.sin(a) * 2.6, CEIL - 0.37, s.z + Math.cos(a) * 2.6], aim, power: 34 });
        }
        return;
      }
      if (i > 12) return;
      const dir = new THREE.Vector3(-s.x, 0, 2).normalize();
      const sides = others > 6 ? [0] : [-1, 1];
      for (const sd of sides) {
        const side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(sd * 1.5);
        out.push({ pos: [s.x + dir.x * 2.1 + side.x, CEIL - 0.01, s.z + dir.z * 2.1 + side.z], aim, power: sides.length === 1 ? 62 : 40 });
      }
    });
    return out;
  }, [spots]);
  return (
    <>
      {rigs.map((r, i) => <Rig key={i} {...r} />)}
    </>
  );
}

/* ---------- tường gỗ óc chó bên trái, tường đá phía sau ---------- */
export function SolidWalls({ room }: { room: Room }) {
  const { cx, cz, w, d } = mid(room);
  const walnut = useMemo(() => {
    const t = walnutTexture().clone();
    t.repeat.set(d / 4, 1);
    t.needsUpdate = true;
    return t;
  }, [d]);
  const strip = useLamp([3.2, 2.2, 1.2]);
  const art = useMemo(() => [artTexture(["#e9e4da", "#b9472f", "#d8a25a"]), artTexture(["#e6e2da", "#2d4a6b", "#9fb3c3"])], []);
  const artLamp = useLamp([2.6, 2.2, 1.7]);
  return (
    <>
      <mesh position={[room.x0, CEIL / 2, cz]} rotation-y={Math.PI / 2}>
        <planeGeometry args={[d, CEIL]} />
        <meshStandardMaterial map={walnut} roughness={0.55} metalness={0.05} />
      </mesh>
      {[0.03, CEIL - 0.03].map((y) => (
        <mesh key={y} position={[room.x0 + 0.02, y, cz]} rotation-y={Math.PI / 2} material={strip}><planeGeometry args={[d, 0.05]} /></mesh>
      ))}
      {/* hai bức tranh trên vách gỗ, có đèn hắt phía trên */}
      {art.map((t, i) => {
        const z = room.z1 - 8.2 - i * 2.6;
        return (
          <group key={i} position={[room.x0 + 0.06, 1.95, z]} rotation-y={Math.PI / 2}>
            <mesh position-z={-0.02}><boxGeometry args={[1.72, 2.25, 0.04]} /><meshStandardMaterial color="#d9cdb6" metalness={0.7} roughness={0.35} /></mesh>
            <mesh position-z={0.002}><planeGeometry args={[1.6, 2.13]} /><meshStandardMaterial map={t} roughness={0.8} /></mesh>
            <mesh position={[0, 1.3, 0.12]} material={artLamp}><boxGeometry args={[0.9, 0.02, 0.02]} /></mesh>
          </group>
        );
      })}
      <mesh position={[cx, CEIL / 2, room.z0]}>
        <planeGeometry args={[w, CEIL]} />
        <meshStandardMaterial color="#17181b" roughness={0.4} metalness={0.2} />
      </mesh>
    </>
  );
}

/* ---------- vách kính kịch trần nhìn ra vườn, khung nhôm đồng sẫm mảnh, cửa kính trượt ---------- */
const frameMat = new THREE.MeshStandardMaterial({ color: "#1d1b19", metalness: 0.85, roughness: 0.32 });
const brassMat = new THREE.MeshStandardMaterial({ color: "#b8955c", metalness: 1, roughness: 0.25 });
const TRANSOM = 3.3;

function useGlassMats() {
  return useMemo(() => {
    const glass = new THREE.MeshPhysicalMaterial({
      color: "#9fb4bd", transparent: true, opacity: 0.12, roughness: 0.03, metalness: 0, envMapIntensity: 1.3,
      depthWrite: false, side: THREE.DoubleSide, specularIntensity: 1, ior: 1.5,
    });
    const sheen = new THREE.MeshBasicMaterial({ map: glassSheen(), transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    return { glass, sheen };
  }, []);
}

/** Một tấm kính (có vệt phản quang) trong khung hình chữ nhật. */
function Pane({ w, h, x = 0, y, z = 0, frame = 0.05 }: { w: number; h: number; x?: number; y: number; z?: number; frame?: number }) {
  const { glass, sheen } = useGlassMats();
  return (
    <group position={[x, y, z]}>
      <mesh material={glass}><planeGeometry args={[w, h]} /></mesh>
      <mesh material={sheen} position-z={0.004}><planeGeometry args={[w, h]} /></mesh>
      {frame > 0 && (
        <>
          {[-1, 1].map((s) => <mesh key={`v${s}`} material={frameMat} position-x={s * (w / 2 - frame / 2)}><boxGeometry args={[frame, h, 0.06]} /></mesh>)}
          {[-1, 1].map((s) => <mesh key={`h${s}`} material={frameMat} position-y={s * (h / 2 - frame / 2)}><boxGeometry args={[w, frame, 0.06]} /></mesh>)}
        </>
      )}
    </group>
  );
}

/** Cửa kính trượt 2 cánh: một cánh cố định ray ngoài, cánh kia ray trong đang hé mở. */
function SlidingDoor({ width, open }: { width: number; open: number }) {
  const leaf = width / 2 + 0.04;
  const h = TRANSOM - 0.08;
  const handle = (x: number, z: number) => (
    <group position={[x, 1.15, z]}>
      <mesh material={brassMat}><cylinderGeometry args={[0.016, 0.016, 1.5, 16]} /></mesh>
      {[-0.6, 0.6].map((y) => (
        <mesh key={y} material={brassMat} position={[0, y, -Math.sign(z) * 0.035]} rotation-x={Math.PI / 2}><cylinderGeometry args={[0.009, 0.009, 0.07, 10]} /></mesh>
      ))}
    </group>
  );
  return (
    <group>
      {/* ray trượt dưới sàn */}
      <mesh material={frameMat} position={[0, 0.012, 0]}><boxGeometry args={[width + 0.2, 0.024, 0.2]} /></mesh>
      <group position={[-width / 4, 0, -0.045]}>
        <Pane w={leaf} h={h} y={h / 2 + 0.03} frame={0.07} />
        {handle(leaf / 2 - 0.12, -0.05)}
      </group>
      <group position={[width / 4 - open, 0, 0.045]}>
        <Pane w={leaf} h={h} y={h / 2 + 0.03} frame={0.07} />
        {handle(-leaf / 2 + 0.12, 0.05)}
      </group>
    </group>
  );
}

/**
 * Một dãy vách kính từ điểm a tới b (toạ độ x, z). Trong hệ toạ độ riêng: trục x chạy dọc vách,
 * +z hướng vào trong phòng. door: vị trí giữa cửa trượt tính từ đầu a (m) và bề rộng cửa.
 */
function GlassRun({ a, b, door }: { a: [number, number]; b: [number, number]; door?: { at: number; width: number; open: number } }) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
  const cove = useLamp([3.4, 2.6, 1.7]);
  // các khoang kính, chừa chỗ cho cửa trượt
  const bays = useMemo(() => {
    const cuts: [number, number][] = [];
    const d0 = door ? door.at - door.width / 2 : L;
    const d1 = door ? door.at + door.width / 2 : L;
    const split = (s: number, e: number) => {
      const n = Math.max(1, Math.round((e - s) / 2.4));
      for (let i = 0; i < n; i++) cuts.push([s + ((e - s) * i) / n, s + ((e - s) * (i + 1)) / n]);
    };
    if (d0 > 0.3) split(0, d0);
    if (door && L - d1 > 0.3) split(d1, L);
    return cuts;
  }, [L, door]);
  return (
    <group position={[a[0], 0, a[1]]} rotation-y={yaw}>
      {/* bậu dưới, đầu trên, đố ngang */}
      <mesh material={frameMat} position={[L / 2, 0.04, 0]}><boxGeometry args={[L, 0.08, 0.2]} /></mesh>
      <mesh material={frameMat} position={[L / 2, CEIL - 0.07, 0]}><boxGeometry args={[L, 0.14, 0.24]} /></mesh>
      <mesh material={frameMat} position={[L / 2, TRANSOM, 0]}><boxGeometry args={[L, 0.06, 0.12]} /></mesh>
      {bays.map(([s, e], i) => (
        <group key={i}>
          <Pane w={e - s} h={TRANSOM - 0.08} x={(s + e) / 2} y={(TRANSOM + 0.08) / 2} frame={0} />
          <Pane w={e - s} h={CEIL - 0.14 - TRANSOM - 0.03} x={(s + e) / 2} y={(TRANSOM + CEIL - 0.14) / 2} frame={0} />
          {/* đố đứng: bản mỏng nhưng sâu, kiểu khung thép mảnh của biệt thự */}
          <mesh material={frameMat} position={[e, CEIL / 2, 0]}><boxGeometry args={[0.05, CEIL, 0.16]} /></mesh>
        </group>
      ))}
      <mesh material={frameMat} position={[0, CEIL / 2, 0]}><boxGeometry args={[0.08, CEIL, 0.18]} /></mesh>
      {door && (
        <>
          <group position-x={door.at}><SlidingDoor width={door.width} open={door.open} /></group>
          <Pane w={door.width} h={CEIL - 0.14 - TRANSOM - 0.03} x={door.at} y={(TRANSOM + CEIL - 0.14) / 2} frame={0} />
          {[-1, 1].map((s) => (
            <mesh key={s} material={frameMat} position={[door.at + (s * door.width) / 2, CEIL / 2, 0]}><boxGeometry args={[0.09, CEIL, 0.2]} /></mesh>
          ))}
        </>
      )}
      {/* hốc rèm âm trần có đèn hắt ấm chạy dọc vách kính */}
      <mesh position={[L / 2, CEIL - 0.01, 0.42]} rotation-x={Math.PI / 2}><planeGeometry args={[L, 0.5]} /><meshStandardMaterial color="#0d0d0e" roughness={1} /></mesh>
      <mesh position={[L / 2, CEIL - 0.012, 0.66]} rotation-x={Math.PI / 2} material={cove}><planeGeometry args={[L, 0.03]} /></mesh>
    </group>
  );
}

export function Glazing({ room }: { room: Room }) {
  return (
    <>
      <GlassRun a={[room.x1, room.z0]} b={[room.x1, room.z1]} />
      {/* mặt tiền: dãy kính chạy từ phải sang trái, cửa trượt ra sân ở x = DOOR_X */}
      <GlassRun a={[room.x1, room.z1]} b={[room.x0, room.z1]} door={{ at: room.x1 - DOOR_X, width: 5.2, open: 1.25 }} />
    </>
  );
}

/* ---------- màn hình LED cong sau bục, chiếu ảnh nền game đang chọn ---------- */
const SCREEN_W = 3072;
const SCREEN_H = 628; // đúng tỉ lệ cung màn hình (~4,9 : 1)

/** Ảnh nền game → khung màn hình: ảnh đặt giữa, hai bên là chính ảnh đó phóng to làm mờ. */
export function screenTexture(src: THREE.Texture) {
  const img = src.image as HTMLCanvasElement;
  return canvasTex(SCREEN_W, SCREEN_H, (x) => {
    x.fillStyle = "#05060a";
    x.fillRect(0, 0, SCREEN_W, SCREEN_H);
    const cover = Math.max(SCREEN_W / img.width, SCREEN_H / img.height) * 1.15;
    x.filter = "blur(28px) brightness(0.5) saturate(1.15)";
    x.drawImage(img, (SCREEN_W - img.width * cover) / 2, (SCREEN_H - img.height * cover) / 2, img.width * cover, img.height * cover);
    x.filter = "none";
    const h = SCREEN_H;
    const w = (img.width / img.height) * h;
    x.drawImage(img, (SCREEN_W - w) / 2, 0, w, h);
  });
}

const screenVert = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const screenFrag = /* glsl */ `
  uniform sampler2D mapA; uniform sampler2D mapB; uniform float mixv; uniform float time; uniform float k; uniform vec2 res; varying vec2 vUv;
  void main(){
    vec2 uv = vec2(1.0 - vUv.x, vUv.y);           // nhìn từ trong ra: lật ngang
    vec3 c = mix(texture2D(mapA, uv).rgb, texture2D(mapB, uv).rgb, mixv);
    c = pow(c, vec3(2.2));                          // sRGB -> linear
    vec2 p = uv * res;                              // lưới điểm LED, mờ dần khi ở xa để không bị nhiễu
    vec2 f = abs(fract(p) - 0.5);
    float cell = smoothstep(0.5, 0.36, max(f.x, f.y));
    float far = clamp(1.0 - fwidth(p.x) * 1.4, 0.0, 1.0);
    c *= mix(1.0, 0.55 + 0.45 * cell, far);
    float s = exp(-pow((uv.x - fract(time * 0.035) * 1.4 + 0.2) * 9.0, 2.0));
    c += c * s * 0.6;                               // vệt sáng chạy ngang
    gl_FragColor = vec4(c * 1.3 * k, 1.0);
  }`;

export function LedScreen({ texture }: { texture: THREE.Texture | null }) {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { mapA: { value: null }, mapB: { value: null }, mixv: { value: 1 }, time: { value: 0 }, k: { value: 1 }, res: { value: new THREE.Vector2(1400, 290) } },
        vertexShader: screenVert, fragmentShader: screenFrag, side: THREE.BackSide, toneMapped: false,
      }),
    [],
  );
  const shown = useRef<THREE.Texture | null>(null);
  const screen = useRef<THREE.Mesh>(null!);
  useEffect(() => {
    if (!texture || texture === shown.current) return;
    // chuyển mờ từ ảnh đang hiện sang ảnh mới
    mat.uniforms.mapA.value = shown.current ?? texture;
    mat.uniforms.mapB.value = texture;
    mat.uniforms.mixv.value = shown.current ? 0 : 1;
    shown.current = texture;
  }, [texture, mat]);
  useDim((k) => void (mat.uniforms.k.value = Math.max(0.04, k)), [mat]);
  useFrame((_, dt) => {
    mat.uniforms.time.value += dt;
    mat.uniforms.mixv.value = Math.min(1, mat.uniforms.mixv.value + dt * 1.6);
    screen.current.visible = !!mat.uniforms.mapB.value;
  });
  const span = (112 * Math.PI) / 180;
  const start = Math.PI - span / 2;
  const h = SCREEN_Y1 - SCREEN_Y0;
  return (
    <group>
      <mesh ref={screen} position-y={SCREEN_Y0 + h / 2} material={mat} visible={false}>
        <cylinderGeometry args={[SCREEN_R, SCREEN_R, h, 160, 1, true, start, span]} />
      </mesh>
      {/* khi chưa có ảnh: mặt màn hình đen */}
      <mesh position-y={SCREEN_Y0 + h / 2}>
        <cylinderGeometry args={[SCREEN_R + 0.01, SCREEN_R + 0.01, h, 160, 1, true, start, span]} />
        <meshStandardMaterial color="#050506" roughness={0.3} side={THREE.BackSide} />
      </mesh>
      {[SCREEN_Y1 + 0.04, SCREEN_Y0 - 0.04].map((y, i) => (
        <mesh key={i} position-y={y}>
          <cylinderGeometry args={[SCREEN_R + 0.03, SCREEN_R + 0.03, 0.08, 160, 1, true, start - 0.004, span + 0.008]} />
          <meshStandardMaterial color="#0b0b0d" metalness={0.6} roughness={0.3} side={THREE.DoubleSide} />
        </mesh>
      ))}
      <mesh position-y={(SCREEN_Y0 - 0.08) / 2}>
        <cylinderGeometry args={[SCREEN_R + 0.18, SCREEN_R + 0.18, SCREEN_Y0 - 0.08, 160, 1, true, start - 0.01, span + 0.02]} />
        <meshStandardMaterial color="#0d0d10" metalness={0.4} roughness={0.18} envMap={blackEnv} side={THREE.DoubleSide} />
      </mesh>
      <mesh position-y={SCREEN_Y0 - 0.08} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[SCREEN_R - 0.02, SCREEN_R + 0.18, 160, 1, start - 0.01 - Math.PI / 2, span + 0.02]} />
        <meshStandardMaterial color="#0d0d10" metalness={0.4} roughness={0.2} envMap={blackEnv} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

/* ---------- bục trung tâm và bệ xe ---------- */
export function Podium({ shadowKey }: { shadowKey: string }) {
  const under = useLamp([2.2, 2.1, 2]);
  const ring = useLamp([RED.r * 2.2, RED.g * 2.2, RED.b * 2.2]);
  return (
    <group>
      <mesh position-y={POD_H / 2}>
        <cylinderGeometry args={[POD_R, POD_R + 0.04, POD_H, 160]} />
        <meshStandardMaterial attach="material-0" map={brushedTexture()} color="#c3c7cd" metalness={1} roughness={0.32} />
        <meshStandardMaterial attach="material-1" map={treadTexture()} bumpMap={treadBump()} bumpScale={1.6} metalness={0.9} roughness={0.36} />
        <meshStandardMaterial attach="material-2" color="#222" />
      </mesh>
      <mesh position-y={POD_H + 0.001} rotation-x={-Math.PI / 2}><ringGeometry args={[POD_R - 0.09, POD_R, 160]} /><meshStandardMaterial color="#e3e6ea" metalness={1} roughness={0.12} /></mesh>
      <mesh position-y={POD_H + 0.002} rotation-x={-Math.PI / 2} material={ring}><ringGeometry args={[POD_R - 0.13, POD_R - 0.115, 160]} /></mesh>
      <mesh position-y={0.006} rotation-x={-Math.PI / 2} material={under}><ringGeometry args={[POD_R + 0.02, POD_R + 0.06, 160]} /></mesh>
      <ContactShadows key={shadowKey} position={[0, POD_H + 0.004, 0]} scale={POD_R * 2} resolution={512} blur={2.2} opacity={0.85} far={1.2} frames={1} />
    </group>
  );
}

/** Bệ xe thấp; vòng sáng dưới chân sáng hơn khi rê chuột / đang chọn. */
export function Plinth({ glow }: { glow: React.RefObject<number> }) {
  const ring = useLamp([2.6, 2.4, 2.1]);
  const accent = useMemo(() => new THREE.MeshBasicMaterial({ color: RED.clone().multiplyScalar(2.4), toneMapped: false, transparent: true, opacity: 0 }), []);
  useFrame(() => {
    accent.opacity = glow.current;
  });
  return (
    <group>
      <mesh position-y={PLINTH_H / 2}><cylinderGeometry args={[PLINTH_R, PLINTH_R + 0.03, PLINTH_H, 128]} /><meshStandardMaterial color="#141518" metalness={0.1} roughness={0.3} envMap={blackEnv} /></mesh>
      <mesh position-y={0.006} rotation-x={-Math.PI / 2} material={ring}><ringGeometry args={[PLINTH_R + 0.04, PLINTH_R + 0.08, 128]} /></mesh>
      <mesh position-y={PLINTH_H + 0.002} rotation-x={-Math.PI / 2} material={accent}><ringGeometry args={[PLINTH_R - 0.12, PLINTH_R - 0.1, 128]} /></mesh>
    </group>
  );
}

/* ---------- góc tiếp khách: sofa da, bàn đá, đèn cây, thảm ---------- */
export function Lounge({ room }: { room: Room }) {
  const leather = <meshStandardMaterial color="#6b3d22" roughness={0.5} metalness={0} />;
  const shade = useLamp([2.2, 1.6, 1.0]);
  const lamp = useRef<THREE.PointLight>(null!);
  useDim((k) => void (lamp.current.intensity = 2.6 * k));
  return (
    <group position={[room.x0 + 3.6, 0, room.z1 - 3.4]} rotation-y={2.45}>
      <mesh position-y={0.006} rotation-x={-Math.PI / 2}><planeGeometry args={[4.6, 3.4]} /><meshStandardMaterial color="#2c2a28" roughness={0.95} /></mesh>
      <group position={[0, 0, -0.9]}>
        <RoundedBox args={[2.6, 0.42, 0.95]} radius={0.06} position-y={0.21}>{leather}</RoundedBox>
        <RoundedBox args={[2.6, 0.5, 0.22]} radius={0.06} position={[0, 0.62, -0.37]}>{leather}</RoundedBox>
        {[-1.36, 1.36].map((x) => <RoundedBox key={x} args={[0.16, 0.58, 0.95]} radius={0.05} position={[x, 0.29, 0]}>{leather}</RoundedBox>)}
      </group>
      <group position={[0, 0, 0.55]}>
        <mesh position-y={0.36}><cylinderGeometry args={[0.55, 0.55, 0.04, 64]} /><meshStandardMaterial color="#e8e6e1" roughness={0.18} /></mesh>
        <mesh position-y={0.17}><cylinderGeometry args={[0.07, 0.18, 0.34, 32]} /><meshStandardMaterial color="#b08d57" metalness={1} roughness={0.28} /></mesh>
      </group>
      {/* đèn cây cạnh sofa */}
      <group position={[1.75, 0, -0.95]}>
        <mesh position-y={0.015}><cylinderGeometry args={[0.18, 0.18, 0.03, 32]} /><meshStandardMaterial color="#1a1a1a" metalness={0.6} roughness={0.4} /></mesh>
        <mesh position-y={0.8}><cylinderGeometry args={[0.012, 0.012, 1.6, 12]} /><meshStandardMaterial color="#b08d57" metalness={1} roughness={0.3} /></mesh>
        <mesh position-y={1.62} material={shade}><cylinderGeometry args={[0.2, 0.26, 0.3, 32, 1, true]} /></mesh>
        <pointLight ref={lamp} position-y={1.5} intensity={2.6} distance={4.5} color="#ffcf9a" />
      </group>
    </group>
  );
}

/* ---------- chậu cây trong nhà ở các góc phòng (lá thật nhận đèn rọi) ---------- */
function Planter({ pos, seed }: { pos: [number, number]; seed: number }) {
  const geo = useMemo(() => {
    const parts = [
      ...leafCards(new THREE.Vector3(0, 2.05, 0), [0.62, 0.55, 0.62], 90, 0.42, seed),
      ...leafCards(new THREE.Vector3(0.18, 1.55, -0.1), [0.42, 0.35, 0.42], 40, 0.36, seed + 9),
    ];
    return mergeGeometries(parts);
  }, [seed]);
  useEffect(() => () => geo.dispose(), [geo]);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ map: leafTexture(), color: "#4f7a3c", alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.7 }), []);
  return (
    <group position={[pos[0], 0, pos[1]]}>
      <mesh position-y={0.4}><cylinderGeometry args={[0.42, 0.34, 0.8, 40]} /><meshStandardMaterial color="#8d8a84" roughness={0.85} /></mesh>
      <mesh position-y={0.79}><cylinderGeometry args={[0.39, 0.39, 0.02, 40]} /><meshStandardMaterial color="#2a1f17" roughness={1} /></mesh>
      <mesh position-y={1.3}><cylinderGeometry args={[0.028, 0.045, 1.1, 10]} /><meshStandardMaterial color="#5a4632" roughness={0.9} /></mesh>
      <mesh geometry={geo} material={mat} />
    </group>
  );
}

export function Planters({ room }: { room: Room }) {
  return (
    <>
      <Planter pos={[room.x1 - 1.0, room.z0 + 1.0]} seed={1} />
      <Planter pos={[room.x0 + 1.0, room.z0 + 1.0]} seed={2} />
      <Planter pos={[room.x1 - 1.0, room.z1 - 1.0]} seed={3} />
    </>
  );
}
