import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, MeshReflectorMaterial } from "@react-three/drei";
import * as THREE from "three";
import { room as dimState, spotIntro, useDim, useLamp } from "./dim";
import { CEIL, DOOR_X, PLINTH_H, PLINTH_R, POD_H, POD_R, RED, type Room, type Spot } from "./layout";
import { brushedTexture, glassSheen, groutTexture, tileTexture, treadBump, treadTexture } from "./textures";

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
/** res: độ phân giải ảnh phản chiếu (máy yếu hạ xuống cho nhẹ) */
export function Floor({ room, onClick, res = 1024 }: { room: Room; onClick?: () => void; res?: number }) {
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
      <mesh rotation-x={-Math.PI / 2} position={[cx, 0, cz]} receiveShadow onClick={(e) => e.delta < 6 && onClick?.()}>
        <planeGeometry args={[w, d]} />
        <MeshReflectorMaterial ref={ref as never} map={tile} envMap={blackEnv} blur={[6, 3]} resolution={res} mixBlur={0.05} mixStrength={26}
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
      {/* mái bằng phía trên trần (thấy khi bay lên nhìn toàn cảnh): sàn mái sỏi, tường chắn mái mỏng, khối máy lạnh */}
      <mesh position={[cx, CEIL + 0.22, cz]}>
        <boxGeometry args={[w + 0.36, 0.4, d + 0.36]} />
        <meshStandardMaterial color="#232426" roughness={0.85} />
      </mesh>
      <mesh position={[cx, CEIL + 0.425, cz]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[w - 0.2, d - 0.2]} />
        <meshStandardMaterial color="#5d5a55" roughness={1} />
      </mesh>
      {([[0, -1], [0, 1], [-1, 0], [1, 0]] as const).map(([sx, sz], i) => (
        <mesh key={i} position={[cx + (sx * (w + 0.24)) / 2, CEIL + 0.55, cz + (sz * (d + 0.24)) / 2]}>
          <boxGeometry args={[sx ? 0.12 : w + 0.36, 0.3, sz ? 0.12 : d + 0.36]} />
          <meshStandardMaterial color="#1b1c1e" roughness={0.6} metalness={0.3} />
        </mesh>
      ))}
      {[-0.28, 0.28].map((f, i) => (
        <group key={i} position={[cx + f * w, CEIL + 0.43, cz - d * 0.3]}>
          <mesh position-y={0.45}><boxGeometry args={[1.6, 0.9, 1.1]} /><meshStandardMaterial color="#9a9c9f" roughness={0.45} metalness={0.5} /></mesh>
          <mesh position-y={0.91} rotation-x={-Math.PI / 2}><circleGeometry args={[0.36, 24]} /><meshStandardMaterial color="#2c2d30" roughness={0.6} /></mesh>
        </group>
      ))}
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

function TrackLight({ f, aim, all, full, gain, idx, best }: { f: Fixture; aim: THREE.Vector3; all: Fixture[]; full: boolean; gain: { k: number }; idx: number; best: { i: number } }) {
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
    L.intensity = ((SPOT_TOTAL * weightOf(f, aim)) / sum) * (full ? 1 : spotIntro.k >= 0 ? spotIntro.k : dimState.k) * gain.k;
    // chỉ đèn rọi mạnh nhất vào xe đổ bóng (luôn đúng một đèn → không phải dịch lại shader khi đổi xe)
    L.castShadow = best.i === idx;
  });
  useEffect(() => {
    const L = light.current;
    L.shadow.mapSize.set(2048, 2048);
    L.shadow.bias = -0.00015;
    L.shadow.normalBias = 0.025;
    L.shadow.radius = 5;
    L.shadow.camera.near = 0.5;
    L.shadow.camera.far = 30;
  }, []);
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
export function TrackingSpots({ spots, target, full = false, gain = 1, live = false }: { spots: Spot[]; target: Spot; full?: boolean; gain?: number; live?: boolean }) {
  const fixtures = useMemo(() => fixturesOf(spots), [spots]);
  // bóng đổ của đèn rọi chỉ vẽ lại khi có gì thay đổi (đèn đang xoay sang xe khác, xe đang nổ máy / intro),
  // còn lại vẽ lại thưa (2 lần/giây, cho xe vừa tải xong) — đỡ cả một lượt vẽ cảnh mỗi khung hình
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    return () => void (gl.shadowMap.autoUpdate = true);
  }, [gl]);
  const st = useMemo(() => ({ x: NaN, z: NaN, best: -1, dirty: 3, t: 0 }), []);
  // độ rọi chuyển mượt cùng lúc với điểm rọi trượt sang xe khác
  const g = useMemo(() => ({ k: gain }), []); // eslint-disable-line react-hooks/exhaustive-deps
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const aim = useMemo(() => new THREE.Vector3(target.x, 0.55, target.z), []);
  const best = useMemo(() => ({ i: 0 }), []);
  useFrame((_, dt) => {
    const s = target;
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 4.5);
    aim.x += (s.x - aim.x) * k;
    aim.z += (s.z - aim.z) * k;
    g.k += (gain - g.k) * k;
    let bw = -1;
    fixtures.forEach((f, i) => {
      const wgt = weightOf(f, aim);
      if (wgt > bw) (bw = wgt), (best.i = i);
    });
    if (Math.abs(aim.x - st.x) + Math.abs(aim.z - st.z) > 1e-4 || best.i !== st.best) st.dirty = 3;
    st.x = aim.x;
    st.z = aim.z;
    st.best = best.i;
    st.t += dt;
    if (live || st.dirty > 0 || st.t > 0.5) {
      gl.shadowMap.needsUpdate = true;
      st.t = 0;
      st.dirty--;
    }
  });
  return (
    <>
      {fixtures.map((f, i) => <TrackLight key={i} f={f} aim={aim} all={fixtures} full={full} gain={g} idx={i} best={best} />)}
    </>
  );
}

/* ---------- tường gỗ óc chó bên trái, tường đá phía sau ---------- */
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
      {/* gara toàn kính: cả vách trái và vách sau nhìn ra hai sân trong của biệt thự */}
      <GlassRun a={[room.x0, room.z1]} b={[room.x0, room.z0]} />
      <GlassRun a={[room.x0, room.z0]} b={[room.x1, room.z0]} />
      {/* mặt tiền: dãy kính chạy từ phải sang trái, cửa trượt ra sân ở x = DOOR_X */}
      <GlassRun a={[room.x1, room.z1]} b={[room.x0, room.z1]} door={{ at: room.x1 - DOOR_X, width: 5.2, open: 1.25 }} />
    </>
  );
}


/* ---------- bục trung tâm và bệ xe ---------- */
export function Podium({ shadowKey }: { shadowKey: string }) {
  const under = useLamp([2.2, 2.1, 2]);
  const ring = useLamp([RED.r * 2.2, RED.g * 2.2, RED.b * 2.2]);
  return (
    <group>
      <mesh position-y={POD_H / 2} receiveShadow>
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
