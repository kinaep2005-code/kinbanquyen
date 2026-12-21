import { Component, memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { ContactShadows, Environment, Lightformer } from "@react-three/drei";
import { Bloom, EffectComposer, N8AO, ToneMapping } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { Car, defaultCarColor } from "./Car";
import { ModelCar, PAINT_CAP, type CarInfo } from "./ModelCar";
import { CarLights, DEFAULT_LIGHTS, launchCurve } from "./CarLights";
import { INTRO, introLights, introRoom, introSpot } from "./Intro";
import { CloudVeil, FLIGHT, cloudDensity, flightPath, flightU } from "./Flight";
import { carSound, sfx } from "../lib/sfx";
import * as THREE from "three";
import type { GarageCar, LibraryItem } from "../library/types";
import { addCardTexture } from "../library/covers";
import { applyDim, room as roomLight, spotIntro } from "./garage/dim";
import { CEIL, DETAIL_LAYER, dirOf, makeLayout, type Room, type Spot } from "./garage/layout";
import { Ceiling, Floor, Glazing, Plinth, Podium, TrackingSpots, downlights, spotGainOf } from "./garage/Interior";
import { GARDEN_LAYER, Garden } from "./garage/Garden";
import { BODY, ceilAt, floorAt, slideMove } from "./garage/garden/collide";
import { reportFps, usePerf } from "../lib/perf";
import { isAppHidden } from "../lib/appHidden";
import { warmUp } from "./warm";
import { W as WEATHER } from "./garage/garden/weather";

/*
 * Chặn điểm ảnh lỗi / quá sáng ở mọi vật liệu dựng sẵn (xe, gara, nội thất): vệt bóng của đèn rọi trên chrome
 * hay sơn bóng có thể lên hàng trăm nghìn, vượt giới hạn số thực 16 bit của bộ hậu kỳ → thành vô cực / NaN,
 * hiệu ứng toả sáng làm nhoè nó ra cả khung hình → màn hình đen (đứng yên thì đen mãi). Kiểm tra theo bit
 * (trình dịch shader không bỏ được) rồi kẹp độ sáng; trên mức này mắt vẫn thấy trắng loá như nhau.
 */
if (!THREE.ShaderChunk.opaque_fragment.includes("cockpitGuard")) {
  THREE.ShaderChunk.opaque_fragment =
    `// cockpitGuard
{
  uvec3 cgBits = floatBitsToUint(outgoingLight) & uvec3(0x7f800000u);
  if (any(equal(cgBits, uvec3(0x7f800000u)))) outgoingLight = vec3(0.0);
  outgoingLight = min(outgoingLight, vec3(64.0));
}
` + THREE.ShaderChunk.opaque_fragment;
}

export type Entry = LibraryItem | "add";

/*
 * Phòng trưng bày xe trong một căn biệt thự: xe đứng yên trên bục, xe của Valorant luôn ở bục giữa
 * trước màn hình LED cong; các xe khác đỗ hai bên. Chọn game nào thì camera bay tới xe của game đó,
 * màn hình LED chiếu ảnh nền game đó. Vách kính kịch trần nhìn ra sân vườn lúc chạng vạng.
 */

/** Trạng thái intro: "wait" = cửa còn đóng, đợi xe tải xong; số = thời điểm bắt đầu. */
type IntroClock = number | "wait" | null;
const introTime = (c: IntroClock) => (c === null ? -1 : c === "wait" ? 0 : (performance.now() - c) / 1000);

const isValorant = (e: Entry) => e !== "add" && /valorant/i.test(e.name);

let fontsPromise: Promise<unknown> | null = null;
const fontsReady = () =>
  (fontsPromise ??= Promise.all([
    document.fonts.load('700 76px "Barlow Condensed"'),
    document.fonts.load('600 26px "Barlow Condensed"'),
    document.fonts.load('700 150px "Barlow Condensed"'),
  ]).catch(() => {}));

function useAddCard(enabled: boolean) {
  const [tex, setTex] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let made: THREE.Texture | null = null;
    fontsReady().then(addCardTexture).then((t) => {
      if (alive) setTex((made = t));
      else t.dispose();
    });
    return () => {
      alive = false;
      made?.dispose();
    };
  }, [enabled]);
  return tex;
}

/* ---------- camera ---------- */
type Orbit = { target: THREE.Vector3; az: number; el: number; dist: number };
const EL_MIN = 0.02;
const EL_MAX = 1.25;
const DIST_MIN = 2.6;
const DIST_MAX = 15;

function focusOf(s: Spot): Orbit {
  return { target: new THREE.Vector3(s.x, s.main ? 0.85 : 0.7, s.z), az: s.view, el: s.main ? 0.17 : 0.15, dist: s.main ? 7.6 : 6.5 };
}
function overviewOf(r: Room): Orbit {
  const target = new THREE.Vector3(0.8, 0.8, -1.2);
  const pos = new THREE.Vector3(-3.4, 3.2, Math.min(r.z1 - 1.3, 9.4));
  const o: Orbit = { target, az: 0, el: 0, dist: 1 };
  toOrbit(pos, o);
  return o;
}
function toOrbit(p: THREE.Vector3, o: Orbit) {
  const x = p.x - o.target.x, y = p.y - o.target.y, z = p.z - o.target.z;
  o.dist = Math.max(0.01, Math.hypot(x, y, z));
  o.el = Math.asin(THREE.MathUtils.clamp(y / o.dist, -1, 1));
  o.az = Math.atan2(x, z);
}
function fromOrbit(o: Orbit, out: THREE.Vector3) {
  const c = Math.cos(o.el) * o.dist;
  return out.set(o.target.x + Math.sin(o.az) * c, o.target.y + Math.sin(o.el) * o.dist, o.target.z + Math.cos(o.az) * c);
}
const copyOrbit = (to: Orbit, from: Orbit) => {
  to.target.copy(from.target);
  to.az = from.az;
  to.el = from.el;
  to.dist = from.dist;
};

/** Bộ điều khiển camera dùng chung giữa cảnh và các thao tác chuột / phím. */
/** walk: đang đi dạo bằng WASD — camera ở tầm mắt, kéo chuột là quay đầu nhìn quanh (góc nhìn thứ nhất) */
/** h: độ cao tầm mắt lúc đi dạo (giữ Space bay lên, giữ Shift hạ xuống) */
type Cam = { cur: Orbit; goal: Orbit; free: boolean; speed: number; walk: boolean; h: number; fly: boolean };
const EYE = 1.6;
const WALK_DIST = 0.12;
const WALK_EL_MIN = -0.95;
/** phạm vi đi dạo: trong khuôn viên biệt thự (gara, hai sân trong, các dãy nhà, sân trước, mép hồ) */
// cả khuôn viên: biệt thự phía sau / bên trái, hồ bơi và các tầng sân bên phải tới tường chắn, sân trước
const walkBounds = (r: Room) => ({ x0: r.x0 - 7.7, x1: r.x1 + 19.1, z0: r.z0 - 11.7, z1: r.z1 + 18.6 });
/** độ cao bay tối đa khi giữ Space */
const FLY_MAX = 45;

/* ---------- một chỗ trưng bày ---------- */
type SlotProps = {
  entry: Entry;
  car?: GarageCar;
  spot: Spot;
  selected: boolean;
  hovered: boolean;
  /** dàn đèn trần đang rọi vào xe này (xe khác chìm trong tối) */
  lit: boolean;
  /** vòng sáng quanh bục (khi đi dạo: chỉ xe đang trỏ chuột) */
  lamps: boolean;
  priority: number;
  onHover: (on: boolean) => void;
  onPick: () => void;
  onActivate: () => void;
  launchAt: number | null;
  intro: IntroClock;
  onReady?: () => void;
  onLoaded: () => void;
  /** báo độ sáng màu sơn xe (dàn đèn trần dịu lại với xe sơn sáng) */
  onAlbedo: (v: number) => void;
};

/** độ sáng tuyến tính màu sơn xe tự dựng, cũng hạ về mức sơn thật như mẫu xe nhập */
const paintAlbedo = (color: string) => {
  const c = new THREE.Color(color);
  return Math.min(PAINT_CAP, 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b);
};

function Slot({ entry, car, spot, selected, hovered, lit, lamps, priority, onHover, onPick, onActivate, launchAt, intro, onReady, onLoaded, onAlbedo }: SlotProps) {
  const root = useRef<THREE.Group>(null!);
  const body = useRef<THREE.Group>(null!);
  const appear = useRef(0);
  const lights = useRef(0);
  const glow = useRef(0);
  const shine = useRef({ k: lit ? 1 : DARK_ENV, mats: [] as THREE.MeshStandardMaterial[], frame: 0 });
  const scene = useThree((s) => s.scene);
  const [carInfo, setCarInfo] = useState<CarInfo | null>(null);
  const isAdd = entry === "add";
  const addTex = useAddCard(isAdd);
  useEffect(() => {
    if (!car) {
      onReady?.();
      onLoaded();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [car]);
  const color = isAdd ? "#000" : entry.color ?? defaultCarColor(entry.id + entry.name);
  const albedo = isAdd ? 0.1 : car && carInfo ? carInfo.albedo : paintAlbedo(color);
  useEffect(() => onAlbedo(albedo), [albedo]); // eslint-disable-line react-hooks/exhaustive-deps

  useFrame((_, dt) => {
    if (appear.current < 1) {
      appear.current = Math.min(1, appear.current + dt * 2.2);
      const a = appear.current;
      root.current.scale.setScalar(Math.max(0.001, 1 + 2.2 * (a - 1) ** 3 + 1.2 * (a - 1) ** 2));
    }
    const b = body.current;
    if (intro !== null) lights.current = intro === "wait" ? 0 : introLights(introTime(intro));
    else if (launchAt !== null) {
      const t = (performance.now() - launchAt) / 1000;
      const c = launchCurve(t);
      lights.current = c.lights;
      if (b) {
        // xe rung theo tiếng máy
        b.position.y = spot.y + Math.abs(Math.sin(t * 71)) * 0.014 * c.shake;
        b.rotation.x = Math.sin(t * 53) * 0.006 * c.shake;
        b.rotation.z = Math.sin(t * 37 + 1) * 0.004 * c.shake;
      }
    } else lights.current = THREE.MathUtils.damp(lights.current, 0, 2.5, dt);
    if (b && launchAt === null) {
      b.position.y = spot.y;
      b.rotation.x = b.rotation.z = 0;
    }
    // xe không được rọi thì gần như không còn ánh phản chiếu môi trường: chìm vào bóng tối
    const sh = shine.current;
    if (b && sh.frame-- <= 0) {
      sh.frame = 30;
      sh.mats = [];
      b.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (!m) return;
        for (const x of Array.isArray(m) ? m : [m]) if ((x as THREE.MeshStandardMaterial).isMeshStandardMaterial) sh.mats.push(x as THREE.MeshStandardMaterial);
      });
    }
    sh.k = THREE.MathUtils.damp(sh.k, lit ? 1 : DARK_ENV, 3.5, dt);
    for (const m of sh.mats) {
      if (m.envMap !== scene.environment) {
        m.envMap = scene.environment;
        m.needsUpdate = true;
      }
      m.envMapIntensity = sh.k * scene.environmentIntensity;
    }
    glow.current = THREE.MathUtils.damp(glow.current, launchAt !== null ? 0.8 + 0.2 * Math.sin(performance.now() / 90) : lamps ? 1 : hovered ? 0.5 : 0, 6, dt);
  });

  const over = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (!hovered) sfx.tick();
    onHover(true);
    if (!document.body.classList.contains("is-dragging")) document.body.style.cursor = "pointer";
  };
  const out = () => {
    onHover(false);
    if (!document.body.classList.contains("is-dragging")) document.body.style.cursor = "";
  };
  useEffect(() => () => void (document.body.style.cursor = ""), []);

  return (
    <group ref={root} position={[spot.x, 0, spot.z]}>
      <group
        onClick={(e) => { if (e.delta > 6) return; e.stopPropagation(); onPick(); }}
        onDoubleClick={(e) => { e.stopPropagation(); onActivate(); }}
        onPointerOver={over}
        onPointerOut={out}
      >
        {!spot.main && <Plinth glow={glow} />}
        {isAdd ? (
          addTex && (
            <group rotation-y={spot.view}>
              <mesh position-y={1.3}>
                <boxGeometry args={[1.2, 1.8, 0.05]} />
                <meshBasicMaterial key={addTex.uuid} map={addTex} toneMapped={false} />
              </mesh>
              <mesh position-y={0.2}><cylinderGeometry args={[0.03, 0.03, 0.3, 12]} /><meshStandardMaterial color="#888" metalness={1} roughness={0.3} /></mesh>
            </group>
          )
        ) : (
          <group rotation-y={spot.yaw}>
            <group ref={body} position-y={spot.y}>
              {car ? (
                <ModelCar path={car.path} flip={!!car.flip} fallbackColor={color} priority={priority}
                  onSize={(v) => { setCarInfo(v); shine.current.frame = 3; onReady?.(); onLoaded(); }} />
              ) : (
                <Car color={color} />
              )}
              {(launchAt !== null || intro !== null || selected) && (
                <CarLights spots={car && carInfo ? carInfo.lights : DEFAULT_LIGHTS} glow={car ? carInfo?.glow : undefined}
                  overlays={car ? carInfo?.overlays : undefined} level={lights} floorY={-spot.y} />
              )}
            </group>
          </group>
        )}
      </group>
    </group>
  );
}

/* ---------- cảnh ---------- */
const ENV_NORMAL = 0.9;
const DARK_ENV = 0.04;

/*
 * Ánh phản chiếu trên sơn xe: đèn âm trần, vòng đèn trên bục, trần sáng, ánh trời qua vách kính.
 * Tách riêng + memo: <Environment> của drei chạy lại hiệu ứng mỗi lần con của nó đổi (JSX mới mỗi lần vẽ lại),
 * tức là mỗi lần cảnh vẽ lại (vd thông số máy cập nhật 2 giây một lần) nó chụp lại môi trường và đặt
 * scene.environmentIntensity về mức tối đa → xe loé sáng một khung lúc gara đang tối (màn mở đầu, bấm CHƠI).
 */
const StudioEnv = memo(function StudioEnv({ room }: { room: Room }) {
  const dl = useMemo(() => downlights(room), [room]);
  const midZ = (room.z0 + room.z1) / 2;
  return (
    <Environment resolution={256} frames={1} environmentIntensity={ENV_NORMAL}>
      {dl.map(([x, z], i) => <Lightformer key={i} form="circle" intensity={6} position={[x, CEIL, z]} rotation-x={Math.PI / 2} scale={0.3} />)}
      <Lightformer form="ring" intensity={4} position={[0, CEIL - 0.1, 0]} rotation-x={Math.PI / 2} scale={9.5} />
      {/* trần tối + các dải đèn dài kiểu studio chụp xe: phản chiếu trên thân xe thành những vệt sáng chạy dọc
          (nổi đường gân, mặt sơn bóng), thay cho cả một mặt trần phát sáng đều làm xe sáng màu cháy trắng */}
      <Lightformer form="rect" intensity={0.22} position={[0, CEIL + 0.01, midZ]} rotation-x={Math.PI / 2} scale={[22, room.z1 - room.z0, 1]} color="#ece9e3" />
      {[-7.5, -4.5, -1.5, 1.5, 4.5, 7.5].map((x) => (
        <Lightformer key={x} form="rect" intensity={2.4} position={[x, CEIL - 0.02, midZ]} rotation-x={Math.PI / 2} scale={[0.45, room.z1 - room.z0 - 2, 1]} color="#f4f1ea" />
      ))}
      <Lightformer form="rect" intensity={1.2} color="#d9dce6" position={[0, 2, room.z0 + 0.5]} scale={[9, 3.2, 1]} />
      <Lightformer form="rect" intensity={1.1} color="#7d8fc0" position={[room.x1 + 3, 2, midZ]} rotation-y={-Math.PI / 2} scale={[room.z1 - room.z0, 3.6, 1]} />
      <Lightformer form="rect" intensity={0.9} color="#e8a878" position={[room.x1 + 3, 0.9, room.z0 + 4]} rotation-y={-Math.PI / 2} scale={[8, 1.2, 1]} />
      <Lightformer form="rect" intensity={0.9} color="#7d8fc0" position={[0, 2, room.z1 + 3]} rotation-y={Math.PI} scale={[22, 3.6, 1]} />
      <Lightformer form="rect" intensity={0.8} color="#f0c08e" position={[room.x0 + 0.5, 2, midZ]} rotation-y={Math.PI / 2} scale={[room.z1 - room.z0, 3.6, 1]} />
    </Environment>
  );
});

/*
 * Canh màn hình đen: mỗi giây đọc 3 hàng điểm ảnh của khung hình vừa vẽ. Đen kịt (toàn số 0 — dấu hiệu giá trị
 * NaN / vô hạn lọt vào bộ hậu kỳ, bộ đệm hỏng sau khi đổi kích thước, hay khung bị WebView bỏ trống) 3 lần liền
 * → tự sửa, mỗi lần nặng tay hơn:
 *  1. làm sạch trạng thái (camera, thời tiết), dựng lại bộ hậu kỳ, vẽ lại bóng đổ
 *  2. dựng lại toàn bộ khung 3D
 *  3. bỏ bộ hậu kỳ, vẽ thẳng (hình đơn giản hơn chút nhưng không bao giờ đen)
 * Mức đang ở nhớ qua các lần dựng lại khung 3D; sáng bình thường 60 giây thì về 0.
 */
const blackDog = { level: 0, okSince: 0, fxOff: false };

function Scene({ entries, cars, selected, onSelect, onActivate, launch, intro, active, onIntroStart, onIntroEnd, onIntroProgress, onWalk, tier, onRebuild }: Props & { tier: Tier; onRebuild: (why: unknown) => void }) {
  const scene = useThree((s) => s.scene);
  const [fxKey, setFxKey] = useState(0);
  const [fxOff, setFxOff] = useState(blackDog.fxOff);
  const size = useThree((s) => s.size);
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const [hover, setHover] = useState<number | null>(null);
  // đang đi dạo bằng W A S D: bảng game ẩn, dàn đèn chỉ bật khi trỏ chuột vào xe
  const [walking, setWalking] = useState(false);
  // xe được dàn đèn trần rọi: xe đang bấm CHƠI, không thì xe đang trỏ chuột, không thì xe trỏ gần nhất / xe vừa chọn
  const [sticky, setSticky] = useState(selected);
  useEffect(() => setSticky(selected), [selected]);
  useEffect(() => void (hover !== null && setSticky(hover)), [hover]);

  // ---- bố cục: xe Valorant ở bục giữa, các mục khác lần lượt hai bên ----
  // (phòng chỉ dựng lại khi số xe đổi, không phải mỗi lần sửa tên / bấm CHƠI)
  const center = useMemo(() => {
    const v = entries.findIndex(isValorant);
    return v >= 0 ? v : entries.findIndex((e) => e !== "add");
  }, [entries]);
  const others = entries.length - (center >= 0 ? 1 : 0);
  const { spots, room } = useMemo(() => makeLayout(others), [others]);
  const spotOf = useMemo(() => {
    const out: Spot[] = [];
    let k = 1;
    entries.forEach((_, i) => (out[i] = i === center ? spots[0] : spots[k++]));
    return out;
  }, [entries, center, spots]);
  const layoutKey = `${room.z1}|${entries.length}`;
  const sel = spotOf[selected];
  const launchIndex = launch ? entries.findIndex((e) => e !== "add" && e.id === launch.id) : -1;
  const litIndex = launchIndex >= 0 ? launchIndex : walking ? hover ?? -1 : hover ?? sticky;
  useEffect(() => void (launchIndex >= 0 && setSticky(launchIndex)), [launchIndex]);
  // đi dạo mà không trỏ vào xe nào: đèn tắt dần tại chỗ (điểm rọi đứng yên, không trượt về xe cũ)
  const lastSpot = useRef<Spot | null>(null);
  if (spotOf[litIndex]) lastSpot.current = spotOf[litIndex];
  const litSpot = spotOf[litIndex] ?? lastSpot.current ?? spots[0];
  const lightsOff = walking && litIndex < 0;
  const [albedos, setAlbedos] = useState<Record<string, number>>({});
  const keyOf = (e: Entry | undefined) => (e === undefined ? "" : e === "add" ? "add" : e.id);
  const litGain = lightsOff ? 0 : spotGainOf(albedos[keyOf(entries[litIndex])] ?? 0.15);

  // ---- camera ----
  // dời khung hình sang trái một chút: xe đứng lệch phải, cân với bảng tên game ở góc trái dưới
  useEffect(() => {
    const c = camera as THREE.PerspectiveCamera;
    c.setViewOffset(size.width, size.height, -size.width * 0.06, 0, size.width, size.height);
    c.updateProjectionMatrix();
  }, [camera, size.width, size.height]);
  // camera chính nhìn thấy cả lớp khu vườn (sàn gương thì tuỳ mức chất lượng)
  useEffect(() => {
    camera.layers.enable(GARDEN_LAYER);
    camera.layers.enable(DETAIL_LAYER);
  }, [camera]);
  const cam = useRef<Cam | null>(null);
  if (!cam.current) {
    const start = sel ? focusOf(sel) : overviewOf(room);
    const cur = { ...start, target: start.target.clone() };
    cam.current = { cur, goal: { ...start, target: start.target.clone() }, free: false, speed: 2.4, walk: false, h: EYE, fly: false };
  }
  const dog = useRef({ last: 0, black: 0, buf: new Uint8Array(0), pbo: null as WebGLBuffer | null, sync: null as WebGLSync | null, size: 0, w: 0 });
  const resetCam = () => {
    const start = sel ? focusOf(sel) : overviewOf(room);
    const c = cam.current!;
    copyOrbit(c.cur, start);
    copyOrbit(c.goal, start);
    Object.assign(c, { free: false, speed: 2.4, walk: false, h: EYE, fly: false });
  };
  const finiteOrbit = (o: Orbit) => Number.isFinite(o.az + o.el + o.dist + o.target.x + o.target.y + o.target.z);
  // chạy sau bộ hậu kỳ (ưu tiên 2): đọc khung hình vừa vẽ ra màn hình
  useFrame(({ gl, scene: sc, camera: cm }) => {
    if (fxOff) gl.render(sc, cm);
    const now = performance.now();
    const d = dog.current;
    if (now - d.last < 1000) return;
    d.last = now;
    // camera / thời tiết hỏng (NaN) thì sửa ngay, khỏi đợi màn hình đen
    const c = cam.current!;
    if (!finiteOrbit(c.cur) || !finiteOrbit(c.goal) || !Number.isFinite(c.h) || !Number.isFinite(cm.position.x + cm.position.y + cm.position.z)) {
      console.warn("[màn đen] camera hỏng, đặt lại");
      resetCam();
    }
    for (const u of Object.values(WEATHER)) if (typeof u.value === "number" && !Number.isFinite(u.value)) u.value = 0;
    // cả màn mở đầu (đang tải trong mây, bay vào, gara tối rồi đèn rọi) thì không canh: lúc đó máy đang
    // tải nặng, và gara tối hẳn trong tích tắc là cố ý
    if (introClock !== null) { d.black = 0; return; }
    // đọc ngược KHÔNG chặn: chép 3 hàng điểm ảnh vào bộ đệm trên card đồ hoạ, lần kiểm sau (1 giây sau)
    // mới lấy về khi card đã chép xong — đọc thẳng (readPixels) bắt CPU đứng chờ card, gây khựng / đơ
    const ctx = gl.getContext() as WebGL2RenderingContext;
    if (ctx.isContextLost() || typeof ctx.fenceSync !== "function") return;
    let mx = -1;
    if (d.sync) {
      if (ctx.clientWaitSync(d.sync, 0, 0) === ctx.TIMEOUT_EXPIRED) return; // chưa xong, để lần sau
      ctx.deleteSync(d.sync);
      d.sync = null;
      ctx.bindBuffer(ctx.PIXEL_PACK_BUFFER, d.pbo);
      ctx.getBufferSubData(ctx.PIXEL_PACK_BUFFER, 0, d.buf, 0, d.size);
      ctx.bindBuffer(ctx.PIXEL_PACK_BUFFER, null);
      mx = 0;
      for (let i = 0; i < d.size; i += 12) mx = Math.max(mx, d.buf[i] + d.buf[i + 1] + d.buf[i + 2]);
    }
    // bắt đầu lần đọc mới
    const w = ctx.drawingBufferWidth, h = ctx.drawingBufferHeight;
    if (w >= 8 && h >= 8) {
      const size = w * 4 * 3;
      if (!d.pbo) d.pbo = ctx.createBuffer();
      ctx.bindBuffer(ctx.PIXEL_PACK_BUFFER, d.pbo);
      if (d.size !== size) {
        ctx.bufferData(ctx.PIXEL_PACK_BUFFER, size, ctx.STREAM_READ);
        d.size = size;
        d.buf = new Uint8Array(size);
      }
      gl.setRenderTarget(null);
      [0.3, 0.55, 0.8].forEach((fy, k) => ctx.readPixels(0, Math.floor(h * fy), w, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, k * w * 4));
      ctx.bindBuffer(ctx.PIXEL_PACK_BUFFER, null);
      d.sync = ctx.fenceSync(ctx.SYNC_GPU_COMMANDS_COMPLETE, 0);
    }
    if (mx < 0) return;
    if (mx > 1) {
      d.black = 0;
      if (!blackDog.okSince) blackDog.okSince = now;
      if (now - blackDog.okSince > 60000) blackDog.level = 0;
      return;
    }
    blackDog.okSince = 0;
    if (++d.black < 3) return;
    d.black = 0;
    const lv = ++blackDog.level;
    console.warn("[màn đen] phát hiện khung hình đen, tự sửa mức", lv);
    if (lv === 1) {
      resetCam();
      for (const u of Object.values(WEATHER)) if (typeof u.value === "number") u.value = Math.min(Math.max(u.value, 0), 2);
      gl.shadowMap.needsUpdate = true;
      setFxKey((k) => k + 1);
    } else if (lv === 2) {
      onRebuild("màn hình đen");
    } else if (!blackDog.fxOff) {
      blackDog.fxOff = true;
      setFxOff(true);
    } else onRebuild("màn hình đen (đã tắt hậu kỳ)");
  }, 2);
  // không có bộ hậu kỳ thì renderer tự nén sáng như bộ hậu kỳ vẫn làm
  useEffect(() => {
    gl.toneMapping = fxOff ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
  }, [gl, fxOff]);
  const focus = (s: Spot | undefined) => {
    if (!s) return;
    const c = cam.current!;
    copyOrbit(c.goal, focusOf(s));
    c.free = false;
    c.walk = false;
    c.h = EYE;
    c.speed = 2.4;
  };
  const selKey = sel ? `${sel.x}|${sel.z}` : "";
  useEffect(() => {
    if (!launch) focus(sel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey]);

  // ---- intro khi mở app ----
  // 1. lơ lửng trong mây trên cao trong lúc tải (xe, biệt thự, chuẩn bị đồ hoạ)
  // 2. tải xong: mây tan, camera sà xuống qua vườn, lọt qua cửa kính vào gara, dừng trước xe trong gara tối
  // 3. đèn rọi: nổ máy, đèn trần rọi lên xe, camera lùi ra, đèn phòng bật (introAt)
  const [introAt, setIntroAt] = useState<number | null>(null);
  const introClock: IntroClock = !intro ? null : introAt ?? "wait";
  const fired = useRef(new Set<string>());
  const [loaded, setLoaded] = useState(0);
  const bump = useMemo(() => () => setLoaded((n) => n + 1), []);
  const [gardenReady, setGardenReady] = useState(false);
  const markGarden = useMemo(() => () => setGardenReady(true), []);
  const [warm, setWarm] = useState(false);
  const [flyAt, setFlyAt] = useState<number | null>(null);
  const hoverFrom = useRef(performance.now());
  const flyFrom = useRef(0);
  // thời lượng bay: đủ chuyến bay, hoặc ngắn (mây tan thẳng vào cửa) khi biệt thự chưa dựng xong
  const flyDur = useRef(FLIGHT.dur);
  const gardenRef = useRef(false);
  gardenRef.current = gardenReady;
  const flightNow = useRef(0);
  const cloud = useRef(intro ? 1 : 0);
  const modelCount = entries.filter((e) => e !== "add" && e.car && cars[e.car]).length;
  const carsDone = Math.min(loaded, modelCount);
  useEffect(() => {
    if (!intro || introAt !== null || !active) return;
    if (!entries.length) {
      const t = window.setTimeout(() => onIntroEnd?.(), 2500);
      return () => window.clearTimeout(t);
    }
    if (flyAt !== null) {
      // bay tới trước xe thì bắt đầu màn đèn rọi
      const t = window.setTimeout(() => {
        const at = performance.now();
        setIntroAt(at);
        onIntroStart?.(at);
      }, Math.max(0, flyAt + flyDur.current * 1000 - performance.now()));
      return () => window.clearTimeout(t);
    }
    if (warm) {
      const now = performance.now();
      if (gardenRef.current) {
        flyFrom.current = flightU((now - hoverFrom.current) / 1000, null, 0);
        flyDur.current = FLIGHT.dur;
        sfx.flight(FLIGHT.dur + 0.4);
      } else {
        // máy quá chậm, biệt thự chưa xong: không bay qua khoảng trống, mây tan thẳng ra trước xe
        flyFrom.current = 1;
        flyDur.current = FLIGHT.clear + 0.4;
      }
      setFlyAt(now);
      return;
    }
    // máy quá chậm: quá lâu chưa tải xong thì vẫn bay, phần còn lại tải tiếp
    const t = window.setTimeout(() => setWarm(true), Math.max(0, hoverFrom.current + FLIGHT.maxWait * 1000 - performance.now()));
    return () => window.clearTimeout(t);
  }, [intro, introAt, active, warm, flyAt, entries.length, onIntroStart, onIntroEnd]);
  // xe + biệt thự đã có: dịch sẵn shader và đưa sẵn ảnh lên card đồ hoạ (sau mây) để lúc bay không khựng
  useEffect(() => {
    if (!intro || warm || !gardenReady || carsDone < modelCount) return;
    let alive = true;
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(async () => {
        try {
          await warmUp(gl, scene, camera, () => alive);
        } catch (e) {
          console.warn("Không chuẩn bị sẵn được đồ hoạ", e);
        }
        if (alive) setWarm(true);
      });
    });
    return () => {
      alive = false;
      cancelAnimationFrame(id);
    };
  }, [intro, warm, gardenReady, carsDone, modelCount, gl, scene, camera]);
  // ngoài màn mở đầu (đã tắt màn mở đầu, hoặc biệt thự / xe tải xong sau đó): cũng chuẩn bị sẵn như vậy mỗi khi
  // có thêm phần mới, để lần đầu quay camera tới chỗ đó không khựng
  const warmedFor = useRef("");
  useEffect(() => {
    if (intro) return;
    const key = `${gardenReady}|${carsDone}`;
    if (key === warmedFor.current) return;
    let alive = true;
    const t = window.setTimeout(() => {
      warmedFor.current = key;
      warmUp(gl, scene, camera, () => alive).catch((e) => console.warn("Không chuẩn bị sẵn được đồ hoạ", e));
    }, 400);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [intro, gardenReady, carsDone, gl, scene, camera]);
  // báo tiến độ tải cho lớp chữ phía trên
  const lastProg = useRef("");
  const reportProgress = () => {
    if (!onIntroProgress) return;
    let p = 1, label = "";
    if (flyAt === null) {
      const hs = (performance.now() - hoverFrom.current) / 1000;
      const garden = gardenReady ? 1 : 0.92 * (1 - Math.exp(-hs / 8));
      const carsK = modelCount ? carsDone / modelCount : 1;
      p = Math.min(0.99, 0.6 * garden + 0.25 * carsK + (warm ? 0.15 : 0));
      label = !gardenReady ? "Đang dựng biệt thự" : carsDone < modelCount ? "Đang tải xe" : "Đang chuẩn bị đồ hoạ";
    }
    const k = `${Math.round(p * 100)}|${label}`;
    if (k === lastProg.current) return;
    lastProg.current = k;
    onIntroProgress(p, label);
  };
  const flight = useMemo(() => (sel ? flightPath(room, sel) : null), [room, sel]);
  useEffect(() => {
    if (!intro) {
      roomLight.k = 1;
      spotIntro.k = -1;
      focus(sel);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intro]);
  const introCar = entries[selected];
  const introSound = introCar && introCar !== "add" && introCar.car ? carSound(cars[introCar.car], "start") : null;

  // ---- số xe đã tải: vẽ lại bóng đổ khi có xe mới hiện ra ----

  // ---- điều khiển: kéo = xoay camera, chuột phải = dời, lăn = gần xa, WASD = đi, Esc = toàn cảnh ----
  const blocked = useRef(false);
  blocked.current = !!launch || !!intro;
  const roomRef = useRef(room);
  roomRef.current = room;
  const keys = useRef(new Set<string>());
  useEffect(() => {
    const el = gl.domElement;
    let start: { x: number; y: number; button: number } | null = null;
    let dragging = false;
    let lx = 0, ly = 0;
    const c = cam.current!;
    const right = new THREE.Vector3(), fwd = new THREE.Vector3();
    const down = (e: PointerEvent) => {
      if (blocked.current || (e.button !== 0 && e.button !== 2)) return;
      start = { x: e.clientX, y: e.clientY, button: e.button };
      lx = e.clientX;
      ly = e.clientY;
      dragging = false;
    };
    const move = (e: PointerEvent) => {
      if (!start) return;
      if (blocked.current) return end();
      if (!dragging) {
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) return;
        dragging = true;
        document.body.classList.add("is-dragging");
        document.body.style.cursor = "grabbing";
      }
      const dx = e.clientX - lx, dy = e.clientY - ly;
      lx = e.clientX;
      ly = e.clientY;
      if (start.button === 0) {
        // xoay quanh điểm đang nhìn (cả đích lẫn vị trí hiện tại → tay kéo tới đâu camera theo tới đó)
        // đi dạo: quay đầu tại chỗ (chậm hơn một chút, nhìn lên được); bình thường: xoay quanh điểm nhìn
        const kx = c.walk ? 0.0042 : 0.0062, ky = c.walk ? 0.0032 : 0.0042;
        const lo = c.walk ? WALK_EL_MIN : EL_MIN;
        for (const o of [c.goal, c.cur]) {
          o.az -= dx * kx;
          o.el = THREE.MathUtils.clamp(o.el + dy * ky, lo, EL_MAX);
        }
      } else {
        fwd.set(-Math.sin(c.cur.az), 0, -Math.cos(c.cur.az));
        right.set(-fwd.z, 0, fwd.x);
        const k = c.cur.dist * 0.0016;
        const off = right.multiplyScalar(-dx * k).addScaledVector(fwd, dy * k);
        c.goal.target.add(off);
        c.cur.target.add(off);
        c.free = true;
      }
    };
    const end = () => {
      if (dragging) {
        document.body.classList.remove("is-dragging");
        document.body.style.cursor = "";
      }
      start = null;
      dragging = false;
    };
    const menu = (e: Event) => e.preventDefault();
    const wheel = (e: WheelEvent) => {
      e.stopPropagation(); // không để lăn chuột đổi game
      e.preventDefault();
      if (blocked.current) return;
      if (c.walk) {
        // đang đi dạo: lăn chuột tới = bước tới, lăn lùi = thoát ra góc nhìn quanh
        if (e.deltaY < 0) {
          const f = new THREE.Vector3(-Math.sin(c.cur.az), 0, -Math.cos(c.cur.az)).multiplyScalar(Math.min(1.2, -e.deltaY * 0.004));
          c.goal.target.add(f);
          return;
        }
        c.walk = false;
        c.h = EYE;
        c.goal.dist = 4;
        c.goal.el = Math.max(c.goal.el, 0.2);
        c.goal.target.y = 0.8;
        c.speed = 3;
        return;
      }
      c.goal.dist = THREE.MathUtils.clamp(c.goal.dist * Math.exp(e.deltaY * 0.0011), DIST_MIN, DIST_MAX);
      c.speed = Math.max(c.speed, 6);
    };
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      return t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable;
    };
    // phím đi theo VỊ TRÍ phím (e.code), không theo chữ (e.key): bật bộ gõ tiếng Việt (Telex của Windows, Unikey…)
    // thì e.key thành "Process" / chữ có dấu nên trước đây W A S D không ăn
    const moveKey = (e: KeyboardEvent) =>
      ({ KeyW: "w", KeyA: "a", KeyS: "s", KeyD: "d", ShiftLeft: "shift", ShiftRight: "shift" })[e.code] ?? null;
    const kd = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey || blocked.current) return;
      const k = e.key.toLowerCase();
      const mk = moveKey(e);
      if (mk && mk !== "shift") {
        keys.current.add(mk);
        if (e.key === "Process" || e.isComposing) e.preventDefault(); // không để bộ gõ nuốt phím
      }
      // giữ Space: bay lên, giữ Shift: hạ xuống (như máy bay không người lái), vẫn đi W A S D như thường
      if (e.code === "Space" && !document.querySelector(".is-open, [role=dialog]")) {
        e.preventDefault();
        if ((e.target as HTMLElement).tagName === "BUTTON") (e.target as HTMLElement).blur();
        keys.current.add(" ");
      }
      if (mk === "shift" || k === "shift") keys.current.add("shift");
      if (k === "escape" && !document.querySelector(".is-open, [role=dialog]")) {
        copyOrbit(c.goal, overviewOf(roomRef.current));
        c.free = true;
        c.walk = false;
        c.h = EYE;
        c.speed = 2;
      }
    };
    const ku = (e: KeyboardEvent) => {
      const mk = moveKey(e);
      if (mk) keys.current.delete(mk);
      if (e.code === "Space") keys.current.delete(" ");
      keys.current.delete(e.key.toLowerCase());
    };
    const clear = () => keys.current.clear();
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("blur", end);
    window.addEventListener("blur", clear);
    el.addEventListener("contextmenu", menu);
    el.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    return () => {
      end();
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("blur", end);
      window.removeEventListener("blur", clear);
      el.removeEventListener("contextmenu", menu);
      el.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
    };
  }, [gl]);

  // ---- mỗi khung hình: đèn phòng, âm thanh intro, camera ----
  const look = useMemo(() => new THREE.Vector3(), []);
  const pos = useMemo(() => new THREE.Vector3(), []);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  const lastLaunch = useRef(false);
  const walkWas = useRef(false);
  const reportRoam = (v: boolean) => {
    if (v === walkWas.current) return;
    walkWas.current = v;
    setWalking(v);
    onWalk?.(v);
  };
  useFrame((_, dt) => {
    const c = cam.current!;
    const r = room;
    if (introClock !== null || launch) reportRoam(false);
    // đèn phòng
    if (introClock !== null) {
      const t = introTime(introClock);
      roomLight.k = introClock === "wait" ? 0.02 : introRoom(t);
      spotIntro.k = introClock === "wait" ? 0 : introSpot(t);
      if (introClock !== "wait") {
        const once = (key: string, at: number, fn: () => void) => {
          if (t >= at && !fired.current.has(key)) {
            fired.current.add(key);
            fn();
          }
        };
        once("engine", INTRO.engineAt, () => sfx.engine(introSound));
        once("spot", INTRO.spotAt, () => sfx.clunk(0));
        INTRO.clunks.forEach((at, i) => once(`clunk${i}`, at, () => sfx.clunk(i)));
        once("end", INTRO.end, () => onIntroEnd?.());
      }
    } else roomLight.k = THREE.MathUtils.damp(roomLight.k, launchIndex >= 0 ? 0.5 : 1, 3, dt);
    scene.environmentIntensity = ENV_NORMAL * (launchIndex >= 0 ? 0.5 : Math.min(1, roomLight.k));
    applyDim();

    // camera
    const it = introTime(introClock);
    const launchSpot = launchIndex >= 0 ? spotOf[launchIndex] : undefined;
    if (introClock === "wait" && sel && flight) {
      // bay vào: lơ lửng trong mây lúc tải, tải xong sà xuống theo đường bay tới trước xe
      reportProgress();
      const now = performance.now();
      const fs = flyAt === null ? null : (now - flyAt) / 1000;
      const u = flightU((now - hoverFrom.current) / 1000, fs, flyFrom.current, flyDur.current);
      flightNow.current = u;
      cloud.current = cloudDensity(fs);
      flight.curve.getPointAt(u, pos);
      flight.curve.getPointAt(Math.min(1, u + 0.06), look);
      look.lerp(flight.front, 0.6 * (1 - THREE.MathUtils.smoothstep(u, 0.45, 0.6)));
      look.lerp(flight.look, THREE.MathUtils.smoothstep(u, 0.8, 1));
      camera.position.copy(pos);
      camera.lookAt(look);
      copyOrbit(c.cur, focusOf(sel));
      toOrbit(pos, c.cur);
      copyOrbit(c.goal, focusOf(sel));
      c.speed = 1.4;
      return;
    }
    cloud.current = 0;
    if (introClock !== null && sel && it < INTRO.cameraBack) {
      // intro: camera thấp phía trước xe trong gara tối (điểm cuối của đường bay)
      const f = dirOf(sel.view);
      pos.set(sel.x + f.x * 6.6, 1.0, sel.z + f.z * 6.6);
      look.set(sel.x, 0.8, sel.z);
      camera.position.copy(pos);
      camera.lookAt(look);
      copyOrbit(c.cur, focusOf(sel));
      toOrbit(pos, c.cur);
      copyOrbit(c.goal, focusOf(sel));
      c.speed = 1.4;
      return;
    }
    if (launchSpot && launch) {
      // bấm CHƠI: hạ camera trước đầu xe rồi đẩy chậm vào gần, rung theo tiếng máy
      const t = (performance.now() - launch.at) / 1000;
      const e = 1 - Math.pow(1 - Math.min(t / 3.8, 1), 3);
      const nose = new THREE.Vector3(Math.cos(launchSpot.yaw), 0, -Math.sin(launchSpot.yaw));
      const side = new THREE.Vector3(-nose.z, 0, nose.x);
      if (side.dot(dirOf(launchSpot.view)) < 0) side.negate();
      pos.set(launchSpot.x, 0, launchSpot.z)
        .addScaledVector(nose, THREE.MathUtils.lerp(6.8, 5.1, e))
        .addScaledVector(side, THREE.MathUtils.lerp(1.4, 0.7, e));
      pos.y = THREE.MathUtils.lerp(1.15, 0.8, e) + launchSpot.y;
      tmp.copy(fromOrbit(c.cur, new THREE.Vector3()));
      tmp.x = THREE.MathUtils.damp(tmp.x, pos.x, 2.6, dt);
      tmp.y = THREE.MathUtils.damp(tmp.y, pos.y, 2.6, dt);
      tmp.z = THREE.MathUtils.damp(tmp.z, pos.z, 2.6, dt);
      c.cur.target.set(launchSpot.x, 0.55 + launchSpot.y, launchSpot.z).addScaledVector(nose, 0.25);
      toOrbit(tmp, c.cur);
      copyOrbit(c.goal, focusOf(launchSpot));
      lastLaunch.current = true;
      const shake = launchCurve(t).shake;
      camera.position.copy(tmp);
      const n = performance.now() / 1000;
      camera.position.x += Math.sin(n * 63) * 0.012 * shake;
      camera.position.y += Math.sin(n * 89 + 2) * 0.01 * shake;
      camera.lookAt(c.cur.target);
      return;
    }
    if (lastLaunch.current) {
      lastLaunch.current = false;
      c.speed = 2;
    }

    // WASD: đi dạo theo hướng đang nhìn; lần bấm đầu camera hạ xuống tầm mắt (góc nhìn thứ nhất)
    const K = keys.current;
    const going = K.has("w") || K.has("a") || K.has("s") || K.has("d") || K.has(" ");
    if (going && !c.walk) {
      c.walk = true;
      c.h = EYE + floorAt(c.goal.target.x, c.goal.target.z, 0);
      c.fly = false;
      c.free = true;
      c.speed = 3;
      c.goal.dist = WALK_DIST;
      c.goal.el = THREE.MathUtils.clamp(c.goal.el * 0.4, WALK_EL_MIN, 0.25);
      c.goal.target.y = EYE;
    }
    let ground = 0;
    if (c.walk) {
      // giữ Space bay lên từ từ, giữ Shift hạ xuống; nhả ra thì lơ lửng. Không bay xuyên sàn / mái.
      const t = c.goal.target, ddt = Math.min(dt, 0.1);
      let feet = c.h - EYE;
      ground = floorAt(t.x, t.z, feet);
      const rise = ddt * Math.min(2.2, 0.75 + feet * 0.06);
      if (K.has(" ")) {
        c.fly = true;
        feet = Math.min(FLY_MAX - EYE, feet + rise, ceilAt(t.x, t.z, feet + BODY + 0.02) - BODY);
      }
      if (K.has("shift")) feet -= rise;
      if (c.fly) {
        // chạm sàn / bậc / mặt đất thì thôi bay, đi bộ tiếp
        if (feet <= ground + 0.01) { feet = ground; c.fly = false; }
      } else {
        // đi bộ: bám theo mặt sàn (lên bậc êm, bước xuống thì rơi nhẹ)
        feet = feet < ground ? THREE.MathUtils.damp(feet, ground, 14, ddt) : Math.max(ground, feet - ddt * 4.5);
      }
      c.h = Math.max(feet, ground) + EYE;
    } else c.fly = false;
    if (K.size) {
      const fwd = tmp.set(-Math.sin(c.cur.az), 0, -Math.cos(c.cur.az));
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const mv = new THREE.Vector3();
      if (K.has("w")) mv.add(fwd);
      if (K.has("s")) mv.sub(fwd);
      if (K.has("d")) mv.add(right);
      if (K.has("a")) mv.sub(right);
      if (mv.lengthSq()) {
        // đi dạo ~2,4 m/s (đi nhanh); bay càng cao lướt ngang càng nhanh một chút
        const air = c.fly ? Math.max(0, c.h - EYE - ground) : 0;
        mv.normalize().multiplyScalar(Math.min(dt, 0.1) * (c.walk ? 2.4 * Math.min(3, 1 + air / 10) : 3.6));
        // đi dạo: không đi xuyên tường, kính, đồ đạc, không lội xuống hồ (trượt dọc theo vật cản)
        if (c.walk) slideMove(c.goal.target, mv, c.h - EYE);
        c.goal.target.add(mv);
        c.cur.target.add(mv);
        c.free = true;
      }
    }
    // giữ điểm nhìn trong phòng; đi dạo thì trong khuôn viên biệt thự
    const wb = walkBounds(r);
    const clampT = (v: THREE.Vector3) => {
      if (c.walk) {
        // bay càng cao thì được ra xa khuôn viên hơn một chút để nhìn bao quát
        const m = Math.min(20, (c.h - EYE) * 0.6);
        v.x = THREE.MathUtils.clamp(v.x, wb.x0 - m, wb.x1 + m);
        v.z = THREE.MathUtils.clamp(v.z, wb.z0 - m, wb.z1 + m);
        v.y = c.h;
        return;
      }
      v.x = THREE.MathUtils.clamp(v.x, r.x0 + 1, r.x1 - 1);
      v.z = THREE.MathUtils.clamp(v.z, r.z0 + 1.6, r.z1 - 1);
      v.y = THREE.MathUtils.clamp(v.y, 0.2, 2.6);
    };
    clampT(c.goal.target);

    // tiến dần tới đích; đang bay xa giữa hai xe thì nâng camera lên một chút cho khỏi cắt qua xe
    const sp = c.speed;
    const away = c.cur.target.distanceTo(c.goal.target);
    c.cur.target.x = THREE.MathUtils.damp(c.cur.target.x, c.goal.target.x, sp, dt);
    c.cur.target.y = THREE.MathUtils.damp(c.cur.target.y, c.goal.target.y, sp, dt);
    c.cur.target.z = THREE.MathUtils.damp(c.cur.target.z, c.goal.target.z, sp, dt);
    const az = c.goal.az + Math.round((c.cur.az - c.goal.az) / (Math.PI * 2)) * Math.PI * 2;
    c.cur.az = THREE.MathUtils.damp(c.cur.az, az, sp, dt);
    c.cur.el = THREE.MathUtils.damp(c.cur.el, c.goal.el, sp, dt);
    c.cur.dist = THREE.MathUtils.damp(c.cur.dist, c.goal.dist, sp, dt);
    if (away < 0.05) c.speed = THREE.MathUtils.damp(c.speed, 6, 2, dt);
    const lift = Math.min(0.32, away * 0.035);
    fromOrbit({ ...c.cur, el: Math.min(EL_MAX, c.cur.el + (c.walk ? 0 : lift)) }, pos);
    if (c.walk) {
      // đi dạo: camera theo sát điểm nhìn, không chui xuống đất
      const m = Math.min(20, (c.h - EYE) * 0.6) + 0.3;
      pos.x = THREE.MathUtils.clamp(pos.x, wb.x0 - m, wb.x1 + m);
      pos.z = THREE.MathUtils.clamp(pos.z, wb.z0 - m, wb.z1 + m);
      pos.y = THREE.MathUtils.clamp(pos.y, 0.35, c.h + 1.4);
    } else {
      // camera luôn ở trong phòng
      pos.x = THREE.MathUtils.clamp(pos.x, r.x0 + 0.5, r.x1 - 0.5);
      pos.z = THREE.MathUtils.clamp(pos.z, r.z0 + 0.8, r.z1 - 0.5);
      pos.y = THREE.MathUtils.clamp(pos.y, 0.35, CEIL - 0.35);
    }
    camera.position.copy(pos);
    camera.lookAt(c.cur.target);
    // ra khỏi gara (đi dạo / bay, hay camera đang ở ngoài vách kính) → ẩn bảng game, đèn theo chuột
    const out = pos.x < r.x0 - 0.2 || pos.x > r.x1 + 0.2 || pos.z < r.z0 - 0.2 || pos.z > r.z1 + 0.2;
    reportRoam(c.walk || out);
  });

  // ---- chọn xe ----
  const hoverSlot = (i: number, on: boolean) => setHover((h) => (on ? i : h === i ? null : h));
  const pick = (i: number) => {
    const e = entries[i];
    if (e === "add") {
      if (i === selected) onActivate(i);
      else onSelect(i);
      return;
    }
    if (i !== selected || cam.current!.free) sfx.rev(e.car ? carSound(cars[e.car], "rev") : null);
    if (i !== selected) onSelect(i);
    else focus(spotOf[i]);
  };

  const shadowKey = `${loaded}|${layoutKey}`;
  const midZ = (room.z0 + room.z1) / 2;

  return (
    <>
      <color attach="background" args={["#020203"]} />
      <StudioEnv room={room} key={layoutKey} />
      <hemisphereLight args={["#fffaf2", "#0a0a0c", 0.06]} />

      <Floor room={room} res={tier.floor} />
      <Ceiling room={room} />
      <Glazing room={room} />
      <Podium shadowKey={shadowKey} />
      <TrackingSpots spots={spots} target={litSpot} full={launchIndex >= 0} gain={litGain} live={launchIndex >= 0 || introClock !== null} />
      <Garden room={room} intro={introClock !== null} reflect={tier.gardenReflect} onReady={markGarden} />
      {introClock !== null && <CloudVeil dens={cloud} />}

      {entries.map((e, i) => (
        <Slot key={e === "add" ? "add" : e.id} entry={e} car={e !== "add" && e.car ? cars[e.car] : undefined} spot={spotOf[i]}
          selected={i === selected} hovered={i === hover} lit={i === litIndex} lamps={walking ? i === hover : i === selected} priority={Math.abs(i - selected)}
          onHover={(on) => hoverSlot(i, on)} onPick={() => pick(i)} onActivate={() => onActivate(i)}
          launchAt={i === launchIndex && launch ? launch.at : null} intro={i === selected ? introClock : null}
          onLoaded={bump}
          onAlbedo={(v) => setAlbedos((a) => (a[keyOf(e)] === v ? a : { ...a, [keyOf(e)]: v }))} />
      ))}
      <ContactShadows key={shadowKey} position={[0, 0.06, midZ]} scale={[22, room.z1 - room.z0]} resolution={1024} blur={2.4} opacity={0.85} far={1.4} frames={1} />


      {/* bộ hậu kỳ dựng một lần, đổi mức chất lượng chỉ bật/tắt hiệu ứng (dựng lại giữa chừng làm hỏng bộ đệm độ sâu) */}
      {!fxOff && <EffectComposer key={fxKey} multisampling={4}>
        {/* ngưỡng trên mức sơn xe được rọi: chỉ đèn (vật phát sáng) mới loè, thân xe trắng không bị quầng sáng */}
        {/* bóng che khuất theo màn hình: góc tường, chân xe, hốc bánh, khe nội thất tối lại tự nhiên */}
        {/* trong mây lúc khởi động thì tắt: bóng che khuất tính theo cảnh phía sau làm lớp mây tối sầm */}
        <N8AO enabled={!!tier.ao && introClock !== "wait"} aoRadius={0.55} distanceFalloff={0.35} intensity={2.4} quality={tier.ao ?? "performance"} halfRes color="black" />
        <Bloom mipmapBlur luminanceThreshold={1.4} luminanceSmoothing={0.3} intensity={0.75} radius={0.7} />
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      </EffectComposer>}
    </>
  );
}

type Props = {
  entries: Entry[];
  /** gara: id xe → mẫu xe */
  cars: Record<string, GarageCar>;
  selected: number;
  onSelect: (i: number) => void;
  onActivate: (i: number) => void;
  /** false khi cửa sổ ẩn/mất focus (đang chơi game) → ngừng vẽ để không tốn GPU */
  active: boolean;
  /** đang khởi động (vừa bấm CHƠI): id mục và thời điểm bắt đầu */
  launch: { id: string; at: number } | null;
  /** chạy intro (bay vào gara, đèn rọi) khi mở app; false = bỏ qua / đã xong */
  intro: boolean;
  onIntroStart?: (at: number) => void;
  onIntroEnd?: () => void;
  /** tiến độ tải trong màn khởi đầu (0..1) và việc đang làm; 1 = đã tải xong, đang bay vào */
  onIntroProgress?: (p: number, label: string) => void;
  /** báo khi ra khỏi gara (đi dạo W A S D, bay trên cao bằng Space) / quay lại gara */
  onWalk?: (walking: boolean) => void;
};

/* ---------- chất lượng đồ hoạ & tốc độ khung hình ---------- */
type Tier = { dpr: number; ao: "medium" | "performance" | null; floor: number; gardenReflect: boolean };
/** 0 = thấp, 1 = trung bình, 2 = cao */
const TIERS: Tier[] = [
  { dpr: 1, ao: null, floor: 256, gardenReflect: false },
  { dpr: 1.25, ao: "performance", floor: 512, gardenReflect: false },
  { dpr: 1.5, ao: "medium", floor: 1024, gardenReflect: true },
];
const FIXED_TIER = { auto: 2, high: 2, medium: 1, low: 0 } as const;

/**
 * Tự vẽ từng khung hình theo nhịp đặt sẵn (mặc định 120 khung hình/giây) thay cho vòng lặp mặc định của
 * R3F (luôn bám theo tần số quét màn hình). Đo số khung hình thật mỗi giây; ở chế độ tự động, máy không
 * theo kịp thì hạ chất lượng, dư sức lâu thì nâng lại.
 */
function FrameDriver({ active, fps, auto, tier, onTier, onScale }: { active: boolean; fps: number; auto: boolean; tier: number; onTier: (t: number) => void; onScale: (k: number) => void }) {
  const advance = useThree((s) => s.advance);
  /** nấc độ nét đang dùng (giữ qua các lần đổi mức / bấm ra ngoài) */
  const res = useRef({ i: 0, fails: 0 });
  if (!auto) res.current.i = 0;
  const onScaleRef = useRef(onScale);
  onScaleRef.current = onScale;
  const clock = useThree((s) => s.clock);
  const invalidate = useThree((s) => s.invalidate);
  const tierRef = useRef(tier);
  tierRef.current = tier;
  const onTierRef = useRef(onTier);
  onTierRef.current = onTier;
  const memo = useRef({ peakRaf: 0, banned: [false, false, false], raisedAt: -1e9 });
  useEffect(() => {
    if (!active) {
      // cửa sổ đang mở nhưng đang dùng app khác: vẫn vẽ lại thưa (1 khung/giây) để khung 3D không bị
      // WebView bỏ trống thành màn đen; ẩn xuống khay / thu nhỏ thì không vẽ gì
      invalidate();
      const id = window.setInterval(() => {
        if (document.visibilityState === "visible" && !isAppHidden()) invalidate();
      }, 1000);
      return () => window.clearInterval(id);
    }
    const m = memo.current;
    let id = 0;
    let next = 0;
    let frames = 0;
    let rafs = 0;
    let win = performance.now();
    let settleUntil = win + 8000; // vừa mở / vừa đổi mức: đợi cảnh dựng xong, shader dịch xong rồi mới đo
    let slow = 0;
    let fast = 0;
    // R3F (frameloop "never") lấy thẳng mốc thời gian truyền vào làm đồng hồ: phải truyền GIÂY, không phải
    // mili-giây (trước đây truyền mili-giây → mọi chuyển động nhanh gấp ~1000 lần, đi dạo / bay vọt đi)
    clock.elapsedTime = performance.now() / 1000;

    // --- nhịp khung hình ---
    // tần số quét màn hình: trung vị khoảng cách giữa các lần trình duyệt gọi vẽ
    const rafGaps: number[] = [];
    let lastRaf = 0;
    let refresh = 1000 / 60;
    // màn tần số cao (≥ 90 khung/giây): bắt đầu ở NỬA nhịp, êm 120 khung liền mới lên đủ nhịp. Máy không giữ
    // nổi nhịp cao thì khung nhanh khung chậm xen kẽ — nhìn giật hơn hẳn một nhịp thấp nhưng đều.
    let half = true;
    let calm = 0;
    let lastDraw = 0;
    let janks = 0;
    let drawnInWin = 0;
    const want = () => (fps > 0 ? Math.max(1000 / fps, refresh * 0.98) : refresh); // ms / khung mong muốn
    const step = () => (half && 1000 / want() >= 90 ? want() * 2 : want());

    // --- độ nét tự hạ có kiểm chứng (chỉ ở chế độ chất lượng tự động) ---
    // khung trễ +2, khung đúng hẹn −1; điểm cao thì hạ độ nét một nấc, đo lại: không nhanh hơn rõ thì trả độ nét
    // cũ (vấn đề không nằm ở số điểm ảnh, giữ hình nét); thử hỏng vài lần thì thôi
    const SCALES = [1, 0.82, 0.68];
    const r = res.current;
    const applyScale = () => onScaleRef.current(SCALES[r.i]);
    applyScale();
    let late = 0;
    let onTime = 0;
    let probe: { from: number; before: number; sum: number; n: number; up: boolean } | null = null;
    let gapSum = 0;
    let gapN = 0;

    const loop = (t: number) => {
      id = requestAnimationFrame(loop);
      rafs++;
      if (lastRaf) {
        rafGaps.push(t - lastRaf);
        if (rafGaps.length > 40) rafGaps.shift();
        if (rafGaps.length >= 20 && rafs % 20 === 0) refresh = [...rafGaps].sort((a, b) => a - b)[rafGaps.length >> 1];
      }
      lastRaf = t;
      const iv = step();
      if (iv > refresh * 1.02) {
        if (t + 1 < next) return;
        next += iv;
        if (next < t) next = t;
      }
      advance(t / 1000);
      frames++;
      drawnInWin++;
      // đo khoảng cách giữa hai khung vẽ thật
      if (lastDraw) {
        const gap = t - lastDraw;
        const isLate = gap > iv * 1.5;
        if (half) {
          calm = isLate ? 0 : calm + 1;
          if (calm >= 120) {
            half = false;
            calm = 0;
          }
        } else if (isLate) janks++;
        gapSum += gap;
        gapN++;
        if (auto && t >= settleUntil) {
          late = isLate ? late + 2 : Math.max(0, late - 1);
          onTime = isLate ? 0 : onTime + 1;
          if (probe) {
            probe.sum += gap;
            probe.n++;
            if (probe.n >= 90) {
              const after = probe.sum / probe.n;
              // hạ nét mà không nhanh hơn ít nhất 8% → trả lại; nâng nét mà chậm đi rõ → hạ lại
              if (!probe.up && after > probe.before * 0.92) {
                r.i = probe.from;
                r.fails++;
                applyScale();
              } else if (probe.up && after > probe.before * 1.15) {
                r.i = probe.from;
                applyScale();
              }
              probe = null;
              late = 0;
              onTime = 0;
            }
          } else if (late > 40 && r.i < SCALES.length - 1 && r.fails < 3) {
            probe = { from: r.i, before: gapSum / Math.max(1, gapN), sum: 0, n: 0, up: false };
            r.i++;
            applyScale();
          } else if (onTime > 900 && r.i > 0) {
            // êm lâu rồi: thử lấy lại độ nét
            probe = { from: r.i, before: gapSum / Math.max(1, gapN), sum: 0, n: 0, up: true };
            r.i--;
            applyScale();
            onTime = 0;
          }
        }
      }
      lastDraw = t;
      if (t - win < 1000) return;
      const sec = (t - win) / 1000;
      const got = frames / sec;
      m.peakRaf = Math.max(m.peakRaf, rafs / sec);
      // đủ nhịp mà khung trễ quá 10% suốt một giây: quay về nửa nhịp, phải êm lại 120 khung
      if (!half && janks > drawnInWin * 0.1) {
        half = true;
        calm = 0;
      }
      janks = 0;
      drawnInWin = 0;
      gapSum = 0;
      gapN = 0;
      frames = rafs = 0;
      win = t;
      reportFps(Math.round(got));
      if (!auto || t < settleUntil) return;
      // mục tiêu: nhịp đang chạy (nửa nhịp khi máy chưa êm), không quá tần số quét màn hình
      const goal = Math.min(1000 / step(), m.peakRaf * 0.98);
      const T = tierRef.current;
      slow = got < goal * 0.88 ? slow + 1 : 0;
      fast = got >= goal * 0.97 ? fast + 1 : 0;
      // đã hạ hết độ nét mà vẫn chậm mới hạ cả mức chất lượng (tắt bớt hiệu ứng)
      if (slow >= 3 && T > 0 && (r.i === SCALES.length - 1 || r.fails >= 3)) {
        // vừa nâng lên mức này mà lại tụt ngay → máy không kham nổi, thôi không thử lại
        if (t - m.raisedAt < 20000) m.banned[T] = true;
        onTierRef.current(T - 1);
        slow = fast = 0;
        settleUntil = t + 3000;
      } else if (fast >= 10 && T < 2 && !half && r.i === 0 && !m.banned[T + 1]) {
        m.raisedAt = t;
        onTierRef.current(T + 1);
        slow = fast = 0;
        settleUntil = t + 3000;
      }
    };
    id = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(id);
      // sang chế độ "demand" (cửa sổ không được dùng): đồng hồ THREE đo bằng mili-giây của performance.now
      clock.oldTime = performance.now();
    };
  }, [active, fps, auto, advance, clock, invalidate]);
  return null;
}

/** lỗi trong cảnh 3D: ghi lại rồi dựng lại khung 3D (trước đây khung bị gỡ → màn hình đen mãi) */
class SceneGuard extends Component<{ onCrash: (e: unknown) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    this.props.onCrash(e);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function Showroom(props: Props) {
  // dựng lại khung 3D khi cảnh lỗi hoặc card đồ hoạ mất ngữ cảnh (driver reset, máy ngủ dậy, ẩn xuống khay lâu)
  const [gen, setGen] = useState(0);
  const crashes = useRef<number[]>([]);
  const rebuild = useMemo(
    () => (why: unknown) => {
      console.error("Khung 3D lỗi, dựng lại", why);
      const now = performance.now();
      crashes.current = crashes.current.filter((t) => now - t < 60000);
      if (crashes.current.length >= 3) return; // lỗi liên tục thì thôi, tránh lặp vô hạn
      crashes.current.push(now);
      window.setTimeout(() => setGen((g) => g + 1), 600);
    },
    [],
  );
  return (
    <SceneGuard key={gen} onCrash={rebuild}>
      <ShowroomCanvas {...props} onLost={rebuild} />
    </SceneGuard>
  );
}

function ShowroomCanvas({ onLost, ...props }: Props & { onLost: (why: unknown) => void }) {
  const { active } = props;
  const perf = usePerf();
  const [autoTier, setAutoTier] = useState(2);
  const auto = perf.quality === "auto";
  const tierN = auto ? autoTier : FIXED_TIER[perf.quality];
  const tier = TIERS[tierN];
  // độ nét tự hạ (FrameDriver đo và quyết), đặt qua prop dpr để Canvas không ghi đè lại
  const [resK, setResK] = useState(1);
  const dpr = Math.max(0.5, Math.min(typeof window === "undefined" ? 1 : window.devicePixelRatio || 1, tier.dpr) * (auto ? resK : 1));
  // khung 3D cũ bị gỡ (lúc dựng lại) cũng phát "mất ngữ cảnh": bỏ qua, chỉ tính khi khung đang dùng
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => void (gone.current = true);
  }, []);
  return (
    <Canvas
      className="showroom-canvas"
      frameloop={active ? "never" : "demand"}
      dpr={dpr}
      shadows={{ type: THREE.PCFShadowMap }}
      // preserveDrawingBuffer: giữ khung hình cuối trên màn hình khi ngừng vẽ (bấm ra ngoài app) thay vì màn đen
      gl={{ antialias: false, powerPreference: "high-performance", toneMapping: THREE.NoToneMapping, preserveDrawingBuffer: true }}
      camera={{ position: [6, 2, 6], fov: 40, near: 0.1, far: 240 }}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener("webglcontextlost", (e) => {
          e.preventDefault();
          // khung đã bị gỡ khỏi trang (đang dựng lại) thì bỏ qua
          if (!gone.current && gl.domElement.isConnected) onLost("mất ngữ cảnh WebGL");
        });
      }}
    >
      <FrameDriver active={active} fps={perf.fps} auto={auto} tier={tierN} onTier={setAutoTier} onScale={setResK} />
      <Scene {...props} tier={tier} onRebuild={onLost} />
    </Canvas>
  );
}
