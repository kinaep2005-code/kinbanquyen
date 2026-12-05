import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Environment, Lightformer, MeshReflectorMaterial } from "@react-three/drei";
import { Car, defaultCarColor } from "./Car";
import { ModelCar, type CarInfo } from "./ModelCar";
import { CarLights, DEFAULT_LIGHTS, launchCurve } from "./CarLights";
import { GarageDoor, INTRO, introLights, introRoom } from "./Intro";
import { sfx } from "../lib/sfx";
import * as THREE from "three";
import type { GarageCar, LibraryItem } from "../library/types";
import { addCardTexture, BACK_H, BACK_W, loadBackdropTexture, loadCoverTexture } from "../library/covers";

export type Entry = LibraryItem | "add";

/* Kích thước cảnh (đơn vị 3D ~ mét) */
const STEP = 0.37; // góc giữa 2 xe (radian)
const R = 14; // bán kính vòng trưng bày
const FRONT_Z = -2.5; // vị trí xe đang chọn
const CZ = FRONT_Z - R; // tâm vòng nằm phía sau → xe hai bên lùi dần vào trong
const CAR_SCALE = 0.8;
const CAR_YAW = -0.62; // góc 3/4 nhìn từ đầu xe
const LAUNCH_YAW = -1.0; // lúc khởi động: quay đầu xe gần thẳng vào camera
const PLATFORM_R = 2.0;
const PLATFORM_H = 0.12;
/* ảnh nền trên tường sau (khung rộng kiểu màn ảnh) */
const BACK_Z = -15.8;
const BACK_Hm = 8;
const BACK_Wm = BACK_Hm * (BACK_W / BACK_H);
const BACK_Y = 3.9; // mép dưới sát chân tường, mép trên dưới thanh tab
const ACCENT = new THREE.Color("#e10a1e");

/** Độ sáng đèn trong phòng 0..1 (intro: tối hẳn rồi bật từng dãy). */
const room = { k: 1 };
/** Trạng thái intro của một xe / camera: "wait" = cửa còn đóng, đợi xe tải xong; số = thời điểm bắt đầu. */
type IntroClock = number | "wait" | null;
const introTime = (c: IntroClock) => (c === null ? -1 : c === "wait" ? 0 : (performance.now() - c) / 1000);

const entryKey = (e: Entry) => (e === "add" ? "add" : `${e.id}|${e.name}|${e.type}|${e.cover ?? ""}`); // màu xe không ảnh hưởng ảnh bìa

let fontsPromise: Promise<unknown> | null = null;
const fontsReady = () =>
  (fontsPromise ??= Promise.all([
    document.fonts.load('700 76px "Barlow Condensed"'),
    document.fonts.load('600 26px "Barlow Condensed"'),
    document.fonts.load('300 220px "Barlow Condensed"'),
  ]).catch(() => {}));

function useCover(entry: Entry, enabled: boolean) {
  const [tex, setTex] = useState<THREE.Texture | null>(null);
  const key = entryKey(entry);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let made: THREE.Texture | null = null;
    fontsReady()
      .then(() => (entry === "add" ? addCardTexture() : loadCoverTexture(entry)))
      .then((t) => {
        if (alive) {
          made = t;
          setTex(t);
        } else t.dispose();
      });
    return () => {
      alive = false;
      made?.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);
  return tex;
}

const backKey = (e: LibraryItem) => `${e.id}|${e.name}|${e.type}|${e.cover ?? ""}|${e.hero ?? ""}`;
const backCache = new Map<string, Promise<THREE.Texture>>();
function getBackdrop(item: LibraryItem) {
  const key = backKey(item);
  let p = backCache.get(key);
  if (!p) {
    p = fontsReady().then(() => loadBackdropTexture(item));
    backCache.set(key, p);
    // giữ tối đa 16 ảnh nền trong bộ nhớ
    if (backCache.size > 16) {
      const [oldKey, old] = backCache.entries().next().value!;
      backCache.delete(oldKey);
      old.then((t) => t.dispose());
    }
  }
  return p;
}

function BackLayer({ texture, on, order }: { texture: THREE.Texture; on: boolean; order: number }) {
  const mesh = useRef<THREE.Mesh>(null!);
  const mat = useRef<THREE.MeshBasicMaterial>(null!);
  useFrame((_, dt) => {
    const o = THREE.MathUtils.damp(mat.current.opacity, on ? 1 : 0, on ? 5 : 7, dt);
    mat.current.opacity = o;
    mesh.current.visible = o > 0.004;
  });
  return (
    <mesh ref={mesh} renderOrder={order}>
      <planeGeometry args={[BACK_Wm, BACK_Hm]} />
      {/* hơi tối đi để xe phía trước vẫn nổi bật; không bị sương mù làm nhạt */}
      <meshBasicMaterial ref={mat} map={texture} color="#a9a9a9" transparent opacity={0}
        depthWrite={false} fog={false} toneMapped={false} />
    </mesh>
  );
}

/** Ảnh bìa lớn trên tường sau, chuyển mờ dần mỗi khi đổi game. */
function Backdrop({ item }: { item: LibraryItem | null }) {
  const [layers, setLayers] = useState<{ key: string; texture: THREE.Texture }[]>([]);
  const want = item ? backKey(item) : null;
  useEffect(() => {
    if (!item || !want) return;
    let alive = true;
    getBackdrop(item).then((texture) => {
      if (alive) setLayers((ls) => [...ls.filter((l) => l.key !== want), { key: want, texture }].slice(-3));
    });
    return () => void (alive = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want]);
  return (
    <group position={[0, BACK_Y, BACK_Z]}>
      {layers.map((l, i) => <BackLayer key={l.key} texture={l.texture} on={l.key === want} order={i} />)}
    </group>
  );
}

type SlotProps = {
  entry: Entry;
  car?: GarageCar;
  index: number;
  offset: React.RefObject<number>;
  selected: boolean;
  hovered: boolean;
  onHover: (on: boolean) => void;
  /** bấm 1 lần: chọn + zoom */
  onPick: () => void;
  /** đang khởi động xe này (bấm CHƠI): thời điểm bắt đầu (performance.now), null nếu không */
  launchAt: number | null;
  onActivate: () => void;
  /** chỉ xe đang chọn: intro khi mở app */
  intro: IntroClock;
  /** xe đã hiện xong (mẫu xe tải xong) */
  onReady?: () => void;
};

/** Một vị trí trưng bày: bục xoay + xe (hoặc thẻ "Thêm"). */
function Slot({ entry, car, index, offset, selected, hovered, onHover, onPick, onActivate, launchAt, intro, onReady }: SlotProps) {
  const root = useRef<THREE.Group>(null!);
  const turntable = useRef<THREE.Group>(null!);
  const ring = useRef<THREE.MeshBasicMaterial>(null!);
  const body = useRef<THREE.Group>(null!);
  const appear = useRef(0);
  const lights = useRef(0);
  const [spots, setSpots] = useState<typeof DEFAULT_LIGHTS>(DEFAULT_LIGHTS);
  const [carInfo, setCarInfo] = useState<CarInfo | null>(null);
  const isAdd = entry === "add";
  const texture = useCover(entry, isAdd);
  // xe tự dựng / thẻ "Thêm": hiện ngay, không phải đợi tải
  useEffect(() => {
    if (!car && onReady) onReady();
  }, [car, onReady]);
  const color = isAdd ? "#000" : entry.color ?? defaultCarColor(entry.id + entry.name);

  useFrame((_, dt) => {
    const rel = index - offset.current;
    const g = root.current;
    // luôn cập nhật vị trí, kể cả xe đang ẩn (xe ẩn vẫn bắt được chuột nếu nằm sai chỗ)
    const th = rel * STEP;
    g.position.set(R * Math.sin(th), 0, CZ + R * Math.cos(th));
    g.rotation.y = th * 0.5;
    g.visible = Math.abs(rel) < 6.5;
    if (!g.visible) return;
    // xe mới hiện ra (đổi danh mục, vừa thêm): nảy nhẹ từ nhỏ lên
    if (appear.current < 1) {
      appear.current = Math.min(1, appear.current + dt * 2.6);
      const a = appear.current;
      const back = 1 + 2.2 * (a - 1) ** 3 + 1.2 * (a - 1) ** 2; // easeOutBack
      g.scale.setScalar(Math.max(0.001, back));
    }

    const t = turntable.current;
    const b = body.current;
    if (intro !== null) {
      // intro: xe đứng quay đầu ra cửa gara, đèn pha bật theo nhịp nổ máy
      const base = LAUNCH_YAW + Math.round((t.rotation.y - LAUNCH_YAW) / (Math.PI * 2)) * Math.PI * 2;
      t.rotation.y = base;
      lights.current = intro === "wait" ? 0 : introLights(introTime(intro));
      if (b) {
        b.position.y = PLATFORM_H;
        b.rotation.x = b.rotation.z = 0;
      }
    } else if (launchAt !== null) {
      // khởi động: ngừng xoay, quay đầu xe vào camera, đèn bật, xe rung theo tiếng máy
      const time = (performance.now() - launchAt) / 1000;
      const c = launchCurve(time);
      const base = LAUNCH_YAW + Math.round((t.rotation.y - LAUNCH_YAW) / (Math.PI * 2)) * Math.PI * 2;
      t.rotation.y = THREE.MathUtils.damp(t.rotation.y, base, 4, dt);
      lights.current = c.lights;
      if (b) {
        const k = c.shake;
        b.position.y = PLATFORM_H + Math.abs(Math.sin(time * 71)) * 0.012 * k;
        b.rotation.x = Math.sin(time * 53) * 0.006 * k;
        b.rotation.z = Math.sin(time * 37 + 1) * 0.004 * k;
      }
    } else {
      // xe đang chọn: bục xoay chậm; xe khác: quay về góc 3/4
      if (selected) t.rotation.y += dt * 0.25;
      else {
        const base = CAR_YAW + Math.round((t.rotation.y - CAR_YAW) / (Math.PI * 2)) * Math.PI * 2;
        t.rotation.y = THREE.MathUtils.damp(t.rotation.y, base, 3, dt);
      }
      lights.current = THREE.MathUtils.damp(lights.current, 0, 2.5, dt);
      if (b) {
        b.position.y = PLATFORM_H;
        b.rotation.x = b.rotation.z = 0;
      }
    }
    const ringTo = launchAt !== null ? 0.75 + 0.25 * Math.sin(performance.now() / 90) : selected ? 1 : hovered ? 0.55 : 0.1;
    ring.current.opacity = THREE.MathUtils.damp(ring.current.opacity, ringTo, 6, dt);
  });

  const over = (e: ThreeEvent<PointerEvent>) => {
    if (!root.current.visible) return;
    e.stopPropagation();
    if (!hovered) sfx.tick();
    onHover(true);
    document.body.style.cursor = "pointer";
  };
  const out = () => {
    onHover(false);
    document.body.style.cursor = "";
  };
  useEffect(() => () => void (document.body.style.cursor = ""), []);

  return (
    <group ref={root}>
      <group
        onClick={(e) => { if (!root.current.visible) return; e.stopPropagation(); onPick(); }}
        onDoubleClick={(e) => { if (!root.current.visible) return; e.stopPropagation(); onActivate(); }}
        onPointerOver={over}
        onPointerOut={out}
      >
        <group ref={turntable} rotation-y={CAR_YAW}>
          {/* bục xoay */}
          <mesh position-y={PLATFORM_H / 2}>
            <cylinderGeometry args={[PLATFORM_R, PLATFORM_R + 0.08, PLATFORM_H, 64]} />
            <meshStandardMaterial color="#121215" metalness={0.85} roughness={0.32} />
          </mesh>
          {isAdd ? (
            // chỉ tạo thẻ khi đã có ảnh: three.js không tự biên dịch lại vật liệu khi map đổi từ
            // "không có" sang "có" sau khung hình đầu, nên thẻ sẽ bị trắng trơn
            texture && (
              <mesh position-y={1.35}>
                <boxGeometry args={[1.0, 1.5, 0.04]} />
                <meshBasicMaterial key={texture.uuid} map={texture} toneMapped={false} />
              </mesh>
            )
          ) : (
            <group ref={body} position-y={PLATFORM_H} scale={CAR_SCALE}>
              {car ? <ModelCar path={car.path} flip={!!car.flip} fallbackColor={color} priority={Math.abs(index - offset.current)} onSize={(v) => { setSpots(v ? v.lights : DEFAULT_LIGHTS); setCarInfo(v); onReady?.(); }} /> : <Car color={color} />}
              {(launchAt !== null || intro !== null || selected) && <CarLights spots={car ? spots : DEFAULT_LIGHTS} glow={car ? carInfo?.glow : undefined} overlays={car ? carInfo?.overlays : undefined} level={lights} floorY={-PLATFORM_H / CAR_SCALE} />}
            </group>
          )}
        </group>
        <mesh position-y={PLATFORM_H + 0.003} rotation-x={-Math.PI / 2}>
          <ringGeometry args={[PLATFORM_R - 0.1, PLATFORM_R - 0.02, 96]} />
          <meshBasicMaterial ref={ring} color={ACCENT} transparent opacity={0.1} toneMapped={false} />
        </mesh>
        {/* bóng mờ dưới xe */}
        <mesh position-y={PLATFORM_H + 0.002} rotation-x={-Math.PI / 2}>
          <circleGeometry args={[1.9, 48]} />
          <meshBasicMaterial color="#000" transparent opacity={0.45} depthWrite={false} />
        </mesh>
      </group>
    </group>
  );
}

type SceneProps = Props;

const ENV_NORMAL = 1.25;

/** Toàn bộ cảnh: phòng, đèn đi theo xe đang rê chuột, vòng xe, camera (có zoom). */
function Scene({ entries, cars, selected, onSelect, onActivate, launch, intro, active, onIntroStart, onIntroEnd }: SceneProps) {
  const offset = useRef(selected);
  const [hover, setHover] = useState<number | null>(null);
  const [zoom, setZoom] = useState(false);
  const clearTimer = useRef<number | undefined>(undefined);
  const scene = useThree((s) => s.scene);
  const launchIndex = launch ? entries.findIndex((e) => e !== "add" && e.id === launch.id) : -1;

  // ---- intro khi mở app: đợi xe đang chọn tải xong (và cửa sổ đang hiện) rồi mới mở cửa gara ----
  const [carReady, setCarReady] = useState(false);
  const [introAt, setIntroAt] = useState<number | null>(null);
  const introClock: IntroClock = !intro ? null : introAt ?? "wait";
  const fired = useRef(new Set<string>());
  const markReady = useMemo(() => () => setCarReady(true), []);
  useEffect(() => {
    if (!intro || introAt !== null || !active) return;
    if (!entries.length) {
      // chưa có game nào để đứng sau cửa: đợi thư viện tải, vẫn trống thì bỏ intro
      const t = window.setTimeout(() => onIntroEnd?.(), 2500);
      return () => window.clearTimeout(t);
    }
    if (carReady) {
      const at = performance.now();
      setIntroAt(at);
      onIntroStart?.(at);
      return;
    }
    const t = window.setTimeout(() => setCarReady(true), 6000); // mẫu xe tải quá lâu thì cứ mở cửa
    return () => window.clearTimeout(t);
  }, [intro, introAt, active, carReady, entries.length, onIntroStart, onIntroEnd]);
  useEffect(() => {
    if (!intro) room.k = 1; // bỏ qua intro: bật đèn ngay
  }, [intro]);
  const introCar = entries[selected];
  const introSound = introCar && introCar !== "add" && introCar.car ? cars[introCar.car]?.startSound : null;
  const doorLights = useRef(0);

  useFrame((_, dt) => {
    offset.current = THREE.MathUtils.damp(offset.current, selected, 5, dt);
    if (introClock !== null) {
      const t = introTime(introClock);
      room.k = introClock === "wait" ? 0.02 : introRoom(t);
      doorLights.current = introClock === "wait" ? 0 : introLights(t);
      scene.environmentIntensity = ENV_NORMAL * room.k;
      if (introClock !== "wait") {
        const once = (key: string, at: number, fn: () => void) => {
          if (t >= at && !fired.current.has(key)) {
            fired.current.add(key);
            fn();
          }
        };
        once("engine", INTRO.engineAt, () => sfx.engine(introSound));
        once("door", INTRO.doorFrom, () => sfx.door(INTRO.doorTo - INTRO.doorFrom));
        INTRO.clunks.forEach((at, i) => once(`clunk${i}`, at, () => sfx.clunk(i)));
        once("end", INTRO.end, () => onIntroEnd?.());
      }
      return;
    }
    // khởi động: phòng tối bớt cho đèn xe nổi lên
    scene.environmentIntensity = THREE.MathUtils.damp(scene.environmentIntensity, launchIndex >= 0 ? 0.45 : ENV_NORMAL, 3, dt);
  });
  useEffect(() => () => window.clearTimeout(clearTimer.current), []);

  // thoát zoom: Esc, lăn chuột, hoặc khi chọn sang thẻ "Thêm"
  useEffect(() => {
    if (!zoom) return;
    const off = (e: Event) => (e.type !== "keydown" || (e as KeyboardEvent).key === "Escape") && setZoom(false);
    window.addEventListener("keydown", off);
    window.addEventListener("wheel", off, { passive: true });
    return () => {
      window.removeEventListener("keydown", off);
      window.removeEventListener("wheel", off);
    };
  }, [zoom]);
  useEffect(() => {
    if (entries[selected] === "add") setZoom(false);
  }, [entries, selected]);

  // rời chuột khỏi xe thì đợi một chút mới bỏ, để lướt qua khe giữa 2 xe ảnh nền không bị nháy
  const hoverSlot = (i: number, on: boolean) => {
    window.clearTimeout(clearTimer.current);
    if (on) setHover(i);
    else clearTimer.current = window.setTimeout(() => setHover((h) => (h === i ? null : h)), 160);
  };

  const pick = (i: number) => {
    if (entries[i] === "add") {
      if (i === selected) onActivate(i);
      else onSelect(i);
      return;
    }
    const e = entries[i];
    if (i !== selected || !zoom) sfx.rev(e.car ? cars[e.car]?.revSound : null); // rồ ga khi zoom vào xe
    if (i !== selected) onSelect(i);
    setZoom(true);
  };

  // đèn rọi: xe đang rê chuột; đang zoom thì luôn sáng xe đang chọn
  const introT = introTime(introClock);
  const lit = launchIndex >= 0 ? launchIndex : introClock !== null ? (introT >= INTRO.clunks[0] ? selected : null) : hover !== null && entries[hover] !== "add" ? hover : zoom ? selected : null;
  // nền sau: game đang rê chuột, không rê thì game đang chọn
  const shown = entries[hover ?? selected] ?? entries[selected];
  return (
    <>
      <Room onBackground={() => setZoom(false)} />
      <LightRig offset={offset} index={lit} />
      <Backdrop item={shown && shown !== "add" ? shown : null} />
      {entries.map((e, i) => (
        <Slot key={e === "add" ? "add" : e.id} entry={e} car={e !== "add" && e.car ? cars[e.car] : undefined} index={i} offset={offset} selected={i === selected}
          hovered={i === hover} onHover={(on) => hoverSlot(i, on)}
          onPick={() => pick(i)} onActivate={() => onActivate(i)} launchAt={i === launchIndex && launch ? launch.at : null}
          intro={i === selected ? introClock : null} onReady={i === selected ? markReady : undefined} />
      ))}
      {introClock !== null && <IntroDoor clock={introClock} lights={doorLights} />}
      <CameraRig zoom={zoom} launchAt={launchIndex >= 0 && launch ? launch.at : null} intro={introClock} />
    </>
  );
}

/** Cửa cuốn gara của intro, đặt giữa camera và xe đang chọn. */
function IntroDoor({ clock, lights }: { clock: IntroClock; lights: React.RefObject<number> }) {
  const at = useRef<number | null>(null);
  at.current = clock === "wait" || clock === null ? null : clock;
  return <GarageDoor at={at} z={FRONT_Z + 2.5} lights={lights} />;
}

/** Vị trí một xe trên vòng trưng bày theo khoảng cách tới xe đang chọn. */
function slotXZ(rel: number): [number, number] {
  const th = rel * STEP;
  return [R * Math.sin(th), CZ + R * Math.cos(th)];
}

/**
 * Cụm đèn rọi (đèn trên đầu + luồng sáng, 2 đèn chéo phía trước, đèn viền phía sau, vũng sáng
 * dưới sàn). Chỉ bật khi rê chuột lên một xe và lướt theo xe đó.
 */
function LightRig({ offset, index }: { offset: React.RefObject<number>; index: number | null }) {
  const group = useRef<THREE.Group>(null!);
  const lights = useRef<(THREE.SpotLight | null)[]>([]);
  const pool = useRef<THREE.MeshBasicMaterial>(null!);
  const strength = useRef(0);
  const last = useRef(index ?? 0);
  if (index !== null) last.current = index;
  const target = useMemo(() => {
    const o = new THREE.Object3D();
    o.position.set(0, 0.6, 0);
    return o;
  }, []);
  const poolTex = useMemo(() => glowTexture("rgba(255,244,230,0.55)"), []);
  const full = [380, 170, 130, 160];

  useFrame((_, dt) => {
    const g = group.current;
    const [x, z] = slotXZ(last.current - offset.current);
    const k = THREE.MathUtils.damp(strength.current, index !== null ? 1 : 0, index !== null ? 7 : 4, dt);
    strength.current = k;
    // vừa bật thì nhảy thẳng tới xe, đang sáng thì lướt theo
    const snap = k < 0.05;
    g.position.x = snap ? x : THREE.MathUtils.damp(g.position.x, x, 9, dt);
    g.position.z = snap ? z : THREE.MathUtils.damp(g.position.z, z, 9, dt);
    lights.current.forEach((l, i) => l && (l.intensity = full[i] * k));
    pool.current.opacity = k;
    g.visible = k > 0.002;
  });

  return (
    <group ref={group} position={[0, 0, FRONT_Z]}>
      <primitive object={target} />
      {/* ánh trắng trung tính để giữ đúng màu xe */}
      <spotLight ref={(l) => void (lights.current[0] = l)} position={[0, 7.2, 0]} target={target} angle={0.36} penumbra={0.6} intensity={0} distance={20} decay={2} color="#ffffff" />
      <spotLight ref={(l) => void (lights.current[1] = l)} position={[-5, 3.8, 6]} target={target} angle={0.32} penumbra={1} intensity={0} distance={20} decay={2} color="#ffffff" />
      <spotLight ref={(l) => void (lights.current[2] = l)} position={[5, 3.8, 6]} target={target} angle={0.32} penumbra={1} intensity={0} distance={20} decay={2} color="#ffffff" />
      <spotLight ref={(l) => void (lights.current[3] = l)} position={[0, 3, -6]} target={target} angle={0.4} penumbra={1} intensity={0} distance={14} decay={2} color="#dfe6ff" />
      <SpotBeam strength={strength} />
      <mesh rotation-x={-Math.PI / 2} position-y={0.004}>
        <planeGeometry args={[8.5, 8.5]} />
        <meshBasicMaterial ref={pool} map={poolTex} transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
    </group>
  );
}

/** Camera nghiêng nhẹ theo chuột; khi zoom thì sà xuống gần xe đang chọn. */
function CameraRig({ zoom, launchAt, intro }: { zoom: boolean; launchAt: number | null; intro: IntroClock }) {
  const { camera, pointer } = useThree();
  const look = useMemo(() => new THREE.Vector3(0, 1.0, FRONT_Z), []);
  const want = useMemo(() => new THREE.Vector3(), []);
  const base = useMemo(() => new THREE.Vector3().copy(camera.position), [camera]);
  useFrame((_, dt) => {
    let speed = 3.2;
    let lookY = zoom ? 0.72 : 1.0;
    let lookX = 0;
    let shake = 0;
    const it = introTime(intro);
    if (intro !== null && it < INTRO.cameraBack) {
      // intro: camera thấp, đứng ngay trước cửa cuốn gara
      want.set(0, 1.0, FRONT_Z + 6.6);
      base.copy(want);
      look.set(0, 0.8, FRONT_Z);
      camera.position.copy(base);
      camera.lookAt(look);
      return;
    } else if (intro !== null) {
      // cửa mở xong: camera lùi chậm về chỗ cũ
      want.set(0, 2.1, FRONT_Z + 8.3);
      speed = 1.5;
    } else if (launchAt !== null) {
      // khởi động: hạ thấp camera trước đầu xe rồi đẩy chậm vào gần
      const t = (performance.now() - launchAt) / 1000;
      const e = 1 - Math.pow(1 - Math.min(t / 3.8, 1), 3);
      want.set(THREE.MathUtils.lerp(2.9, 2.0, e), THREE.MathUtils.lerp(0.95, 0.68, e), FRONT_Z + THREE.MathUtils.lerp(5.6, 4.2, e));
      lookY = 0.52;
      lookX = 0.15;
      speed = 2.6;
      shake = launchCurve(t).shake;
    } else if (zoom) want.set(1.7 + pointer.x * 0.6, 1.35 + pointer.y * 0.15, FRONT_Z + 4.6);
    else want.set(pointer.x * 0.4, 2.1 + pointer.y * 0.15, FRONT_Z + 8.3);
    base.x = THREE.MathUtils.damp(base.x, want.x, speed, dt);
    base.y = THREE.MathUtils.damp(base.y, want.y, speed, dt);
    base.z = THREE.MathUtils.damp(base.z, want.z, speed, dt);
    look.x = THREE.MathUtils.damp(look.x, lookX, speed, dt);
    look.y = THREE.MathUtils.damp(look.y, lookY, speed, dt);
    camera.position.copy(base);
    if (shake > 0) {
      const n = performance.now() / 1000;
      camera.position.x += Math.sin(n * 63) * 0.012 * shake;
      camera.position.y += Math.sin(n * 89 + 2) * 0.01 * shake;
    }
    camera.lookAt(look);
  });
  return null;
}

/** Texture tròn mờ dần, dùng cho vùng sáng dưới sàn và quầng sáng phía sau. */
function glowTexture(inner: string, outer = "rgba(0,0,0,0)") {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const BEAM_TOP = 7.2;

/**
 * Luồng sáng nhìn thấy được của đèn rọi: hình nón mờ từ trần xuống bục, sáng ở giữa, nhạt dần
 * ra mép và xuống dưới. Chỉ là một mesh với shader nhỏ nên gần như không tốn GPU.
 */
function SpotBeam({ strength }: { strength: React.RefObject<number> }) {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uColor: { value: new THREE.Color("#fff3e6") }, uStrength: { value: 0.6 } },
        vertexShader: `
          varying float vY; varying vec3 vN; varying vec3 vView;
          void main() {
            vY = uv.y;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vN = normalize(normalMatrix * normal);
            vView = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          uniform vec3 uColor; uniform float uStrength;
          varying float vY; varying vec3 vN; varying vec3 vView;
          void main() {
            float facing = abs(dot(normalize(vN), normalize(vView)));   // giữa nón sáng hơn mép
            float a = pow(facing, 2.6) * smoothstep(0.0, 0.12, vY) * (0.3 + 0.7 * vY * vY);
            gl_FragColor = vec4(uColor * a * uStrength, 1.0);
          }`,
      }),
    [],
  );
  useFrame(() => {
    mat.uniforms.uStrength.value = 0.6 * strength.current;
  });
  const h = BEAM_TOP - PLATFORM_H;
  return (
    <mesh position={[0, PLATFORM_H + h / 2, 0]} material={mat} renderOrder={5}>
      <cylinderGeometry args={[0.18, PLATFORM_R * 1.05, h, 48, 1, true]} />
    </mesh>
  );
}

/**
 * Chi tiết sàn cho đỡ trống: vạch lát gạch mờ dần ra xa, vòng ray đỏ nối các bục, hai dải đèn dẫn
 * vào bục chính. Đều là mesh phẳng cộng sáng, gần như không tốn GPU.
 */
function FloorDetails() {
  const grid = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uCenter: { value: new THREE.Vector2(0, FRONT_Z) } },
        vertexShader: `
          varying vec2 vP;
          void main() {
            vec4 w = modelMatrix * vec4(position, 1.0);
            vP = w.xz;
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: `
          uniform vec2 uCenter;
          varying vec2 vP;
          void main() {
            vec2 q = vP / 1.6;                                   // gạch 1,6 m
            vec2 g = abs(fract(q - 0.5) - 0.5) / fwidth(q);
            float line = 1.0 - min(min(g.x, g.y), 1.0);
            float d = distance(vP, uCenter);
            float fade = (1.0 - smoothstep(3.0, 17.0, d)) * smoothstep(1.6, 3.2, d); // để trống quanh bục
            gl_FragColor = vec4(vec3(0.55, 0.6, 0.72) * line * fade * 0.16, 1.0);
          }`,
      }),
    [],
  );
  const strip = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 4;
    c.height = 256;
    const ctx = c.getContext("2d")!;
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, "rgba(225,10,30,0.9)");
    g.addColorStop(1, "rgba(225,10,30,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position-y={0.002} material={grid} renderOrder={1}>
        <planeGeometry args={[60, 60]} />
      </mesh>
      {/* vòng ray chạy qua tất cả các bục */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.003, CZ]}>
        <ringGeometry args={[R - 0.025, R + 0.025, 360]} />
        <meshBasicMaterial color={ACCENT} transparent opacity={0.55} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.003, CZ]}>
        <ringGeometry args={[R + 2.55, R + 2.58, 360]} />
        <meshBasicMaterial color="#8f96a3" transparent opacity={0.25} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
      {/* hai dải đèn dẫn vào bục chính */}
      {[-1, 1].map((side) => (
        <mesh key={side} rotation-x={-Math.PI / 2} position={[side * (PLATFORM_R + 0.55), 0.003, FRONT_Z + 2 + 3.5]}>
          <planeGeometry args={[0.05, 7]} />
          <meshBasicMaterial map={strip} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

/** Phòng trưng bày: sàn bóng, tường sau có vệt đèn, đèn rọi vào xe đang chọn. */
function Room({ onBackground }: { onBackground: () => void }) {
  const halo = useMemo(() => glowTexture("rgba(225,10,30,0.55)"), []);
  // đèn phòng theo room.k (intro: tối hẳn rồi bật từng dãy)
  const amb = useRef<THREE.AmbientLight>(null!);
  const hemi = useRef<THREE.HemisphereLight>(null!);
  const red = useRef<THREE.PointLight>(null!);
  const blue = useRef<THREE.PointLight>(null!);
  const haloMat = useRef<THREE.MeshBasicMaterial>(null!);
  useFrame(() => {
    const k = room.k;
    amb.current.intensity = 0.2 * k;
    hemi.current.intensity = 0.35 * k;
    red.current.intensity = 18 * k;
    blue.current.intensity = 14 * k;
    haloMat.current.opacity = 0.3 * Math.min(1, k);
  });

  return (
    <>
      <color attach="background" args={["#060608"]} />
      <fog attach="fog" args={["#060608", 12, 34]} />

      {/* nguồn phản chiếu trên sơn xe, tạo ngay trong app (không tải gì từ mạng).
          Xe sơn tối (đen, xám) nhìn ra hình khối chủ yếu nhờ các dải sáng phản chiếu này. */}
      <Environment resolution={256} frames={1} environmentIntensity={1.25}>
        <Lightformer form="rect" intensity={4} position={[0, 7, 0]} rotation-x={Math.PI / 2} scale={[10, 4, 1]} />
        <Lightformer form="rect" intensity={2.2} position={[-7, 2.5, 1]} rotation-y={Math.PI / 2} scale={[8, 1.2, 1]} />
        <Lightformer form="rect" intensity={2.2} position={[7, 2.5, 1]} rotation-y={-Math.PI / 2} scale={[8, 1.2, 1]} />
        <Lightformer form="rect" intensity={1.6} position={[0, 2.2, 8]} rotation-y={Math.PI} scale={[12, 1.5, 1]} />
        <Lightformer form="ring" intensity={2.5} position={[-4, 4, 6]} scale={2.5} />
        <Lightformer form="rect" intensity={0.8} color="#e10a1e" position={[0, 1.2, -9]} scale={[16, 0.5, 1]} />
      </Environment>
      <ambientLight ref={amb} intensity={0.2} />
      <hemisphereLight ref={hemi} args={["#aab3c5", "#050507", 0.35]} />
      <pointLight ref={red} position={[-7, 2.2, -6]} intensity={18} distance={14} color="#e10a1e" />
      <pointLight ref={blue} position={[7, 2.2, -6]} intensity={14} distance={14} color="#3b5bff" />

      {/* sàn bóng phản chiếu (bấm ra sàn/tường = thoát zoom) */}
      <mesh rotation-x={-Math.PI / 2} onClick={onBackground}>
        <planeGeometry args={[80, 80]} />
        <MeshReflectorMaterial blur={[260, 70]} resolution={512} mixBlur={0.9} mixStrength={45} roughness={0.75}
          depthScale={1.2} minDepthThreshold={0.4} maxDepthThreshold={1.4} color="#0d0d10" metalness={0.7} mirror={0.8} />
      </mesh>

      <FloorDetails />

      {/* quầng sáng đỏ phía sau */}
      <mesh position={[0, 2.4, FRONT_Z - 6]}>
        <planeGeometry args={[20, 10]} />
        <meshBasicMaterial ref={haloMat} map={halo} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} opacity={0.3} />
      </mesh>

      {/* tường sau (ảnh bìa game hiện ở đây) + vạch chân tường */}
      <mesh position={[0, 6, -16]} onClick={onBackground}>
        <planeGeometry args={[90, 14]} />
        <meshStandardMaterial color="#0b0b0e" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.06, -15.9]}>
        <boxGeometry args={[60, 0.02, 0.02]} />
        <meshBasicMaterial color="#8f96a3" toneMapped={false} />
      </mesh>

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
  /** chạy intro (cửa cuốn gara) khi mở app; false = bỏ qua / đã xong */
  intro: boolean;
  onIntroStart?: (at: number) => void;
  onIntroEnd?: () => void;
};

export function Showroom(props: Props) {
  const { active } = props;
  return (
    <Canvas
      className="showroom-canvas"
      frameloop={active ? "always" : "demand"}
      dpr={[1, 1.5]}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      camera={{ position: [0, 2.1, FRONT_Z + 8.3], fov: 40, near: 0.1, far: 80 }}
    >
      <Scene {...props} />
    </Canvas>
  );
}
