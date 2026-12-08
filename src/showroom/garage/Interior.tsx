import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { ContactShadows, MeshReflectorMaterial } from "@react-three/drei";
import * as THREE from "three";
import { room as dimState, useDim, useLamp } from "./dim";
import { CEIL, DOOR_X, PLINTH_H, PLINTH_R, POD_H, POD_R, RED, SCREEN_R, SCREEN_Y0, SCREEN_Y1, type Room, type Spot } from "./layout";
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

/* ---------- đèn rọi trên trần: tay đèn xoay ngang, thân đèn gật lên xuống, cả dàn cùng chiếu vào một xe ---------- */
const DISC_EDGE = 4.75; // trong bán kính này đèn treo dưới đĩa trần
const SPOT_TOTAL = 9; // tổng độ rọi dồn lên xe đang được chiếu

/**
 * Độ rọi theo màu xe, như thợ chụp ảnh xe hạ đèn khi chụp xe trắng: xe tối giữ đủ đèn (nhìn xe tối chủ yếu
 * qua phản chiếu), xe sơn sáng tự dịu lại để mặt trước không cháy trắng. albedo: độ sáng màu sơn 0..1.
 */
export const spotGainOf = (albedo: number) => THREE.MathUtils.clamp(0.15 / Math.max(albedo, 0.01), 0.4, 1);

type Fixture = { pos: THREE.Vector3 };

/** vị trí đèn: 4 cái dưới đĩa trần quanh bục giữa, mỗi hàng xe hai bên thêm 2 cái (tối đa 12) */
function fixturesOf(spots: Spot[]): Fixture[] {
  const out: Fixture[] = [];
  const at = (x: number, z: number) => out.push({ pos: new THREE.Vector3(x, Math.hypot(x, z) < DISC_EDGE ? CEIL - 0.36 : CEIL, z) });
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    at(Math.sin(a) * 3, Math.cos(a) * 3);
  }
  const rows = [...new Set(spots.filter((s) => !s.main).map((s) => s.z))];
  for (const z of rows) {
    if (out.length >= 12) break;
    at(-3.6, z);
    at(3.6, z);
  }
  return out;
}

/** đèn gần xe sáng nhiều, đèn xa chỉ hắt nhẹ (đỡ chiếu vạt qua xe khác trên đường đi) */
const weightOf = (f: Fixture, aim: THREE.Vector3) => 1 / (1 + (Math.hypot(f.pos.x - aim.x, f.pos.z - aim.z) / 6.5) ** 4);

function TrackLight({ f, aim, all, full, gain }: { f: Fixture; aim: THREE.Vector3; all: Fixture[]; full: boolean; gain: { k: number } }) {
  const yoke = useRef<THREE.Group>(null!);
  const can = useRef<THREE.Group>(null!);
  const light = useRef<THREE.SpotLight>(null!);
  const lens = useLamp([9, 8.6, 7.8]);
  const d = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    d.subVectors(aim, f.pos);
    const hor = Math.hypot(d.x, d.z);
    yoke.current.rotation.y = Math.atan2(d.x, d.z);
    can.current.rotation.x = -Math.atan2(hor, -d.y);
    const L = light.current;
    // đích của đèn không nằm trong cảnh nên toạ độ của nó chính là toạ độ thế giới
    L.target.position.copy(aim);
    L.target.updateMatrixWorld();
    // chùm rộng, mép mềm: ánh sáng phủ đều cả thân xe thay vì một vệt chói giữa nắp ca-pô
    L.angle = THREE.MathUtils.clamp(Math.atan(3.4 / d.length()), 0.12, 0.62);
    let sum = 0;
    for (const o of all) sum += weightOf(o, aim);
    L.intensity = ((SPOT_TOTAL * weightOf(f, aim)) / sum) * (full ? 1 : dimState.k) * gain.k;
  });
  return (
    <group position={f.pos}>
      {/* đế gắn trần + tay đèn chữ U */}
      <mesh position-y={-0.012}><cylinderGeometry args={[0.07, 0.07, 0.024, 24]} /><meshStandardMaterial color="#0c0c0e" roughness={0.5} /></mesh>
      <group ref={yoke}>
        <mesh position-y={-0.05}><cylinderGeometry args={[0.018, 0.018, 0.06, 12]} /><meshStandardMaterial color="#141416" metalness={0.6} roughness={0.4} /></mesh>
        <mesh position-y={-0.085}><boxGeometry args={[0.24, 0.016, 0.04]} /><meshStandardMaterial color="#141416" metalness={0.6} roughness={0.4} /></mesh>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * 0.112, -0.16, 0]}><boxGeometry args={[0.016, 0.15, 0.04]} /><meshStandardMaterial color="#141416" metalness={0.6} roughness={0.4} /></mesh>
        ))}
        <group ref={can} position-y={-0.2}>
          <mesh rotation-x={Math.PI}><cylinderGeometry args={[0.09, 0.075, 0.24, 28]} /><meshStandardMaterial color="#121214" metalness={0.65} roughness={0.32} /></mesh>
          <mesh position-y={0.13}><cylinderGeometry args={[0.06, 0.075, 0.03, 24]} /><meshStandardMaterial color="#0c0c0e" roughness={0.6} /></mesh>
          <mesh position-y={-0.121} rotation-x={Math.PI / 2} material={lens}><circleGeometry args={[0.068, 28]} /></mesh>
        </group>
      </group>
      <spotLight ref={light} position-y={-0.32} penumbra={1} decay={0} distance={0} color="#fff6ea" />
    </group>
  );
}

/**
 * Dàn đèn trần bám theo xe: `target` là xe cần chiếu, điểm rọi trượt mượt từ xe này sang xe kia.
 * `full`: lúc bấm CHƠI phòng tối bớt nhưng dàn đèn vẫn rọi đủ sáng vào xe đang khởi động.
 */
export function TrackingSpots({ spots, target, full = false, gain = 1 }: { spots: Spot[]; target: Spot; full?: boolean; gain?: number }) {
  const fixtures = useMemo(() => fixturesOf(spots), [spots]);
  // độ rọi chuyển mượt cùng lúc với điểm rọi trượt sang xe khác
  const g = useMemo(() => ({ k: gain }), []); // eslint-disable-line react-hooks/exhaustive-deps
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const aim = useMemo(() => new THREE.Vector3(target.x, 0.55, target.z), []);
  useFrame((_, dt) => {
    const s = target;
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 4.5);
    aim.x += (s.x - aim.x) * k;
    aim.z += (s.z - aim.z) * k;
    g.k += (gain - g.k) * k;
  });
  return (
    <>
      {fixtures.map((f, i) => <TrackLight key={i} f={f} aim={aim} all={fixtures} full={full} gain={g} />)}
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
