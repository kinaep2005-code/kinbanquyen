import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Environment, Lightformer, MeshReflectorMaterial } from "@react-three/drei";
import { Car, defaultCarColor } from "./Car";
import { ModelCar } from "./ModelCar";
import { sfx } from "../lib/sfx";
import * as THREE from "three";
import type { GarageCar, LibraryItem } from "../library/types";
import { addCardTexture, BACK_H, BACK_W, loadBackdropTexture, loadCoverTexture } from "../library/covers";

export type Entry = LibraryItem | "add";

/* Kích thước cảnh (đơn vị 3D ~ mét) */
const STEP = 0.42; // góc giữa 2 xe (radian)
const R = 14; // bán kính vòng trưng bày
const FRONT_Z = -2.5; // vị trí xe đang chọn
const CZ = FRONT_Z - R; // tâm vòng nằm phía sau → xe hai bên lùi dần vào trong
const CAR_SCALE = 0.74;
const CAR_YAW = -0.62; // góc 3/4 nhìn từ đầu xe
const PLATFORM_R = 2.0;
const PLATFORM_H = 0.12;
/* ảnh nền trên tường sau (khung rộng kiểu màn ảnh) */
const BACK_Z = -15.8;
const BACK_Hm = 8;
const BACK_Wm = BACK_Hm * (BACK_W / BACK_H);
const BACK_Y = 3.9; // mép dưới sát chân tường, mép trên dưới thanh tab
const ACCENT = new THREE.Color("#e10a1e");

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
  onSelect: () => void;
  onActivate: () => void;
};

/** Một vị trí trưng bày: bục xoay + xe (hoặc thẻ "Thêm"). */
function Slot({ entry, car, index, offset, selected, hovered, onHover, onSelect, onActivate }: SlotProps) {
  const root = useRef<THREE.Group>(null!);
  const turntable = useRef<THREE.Group>(null!);
  const ring = useRef<THREE.MeshBasicMaterial>(null!);
  const isAdd = entry === "add";
  const texture = useCover(entry, isAdd);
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

    // xe đang chọn: bục xoay chậm; xe khác: quay về góc 3/4
    const t = turntable.current;
    if (selected) t.rotation.y += dt * 0.25;
    else {
      const base = CAR_YAW + Math.round((t.rotation.y - CAR_YAW) / (Math.PI * 2)) * Math.PI * 2;
      t.rotation.y = THREE.MathUtils.damp(t.rotation.y, base, 3, dt);
    }
    ring.current.opacity = THREE.MathUtils.damp(ring.current.opacity, selected ? 1 : hovered ? 0.55 : 0.1, 6, dt);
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
        onClick={(e) => { if (!root.current.visible) return; e.stopPropagation(); if (selected) { if (isAdd) onActivate(); } else onSelect(); }}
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
            <group position-y={PLATFORM_H} scale={CAR_SCALE}>
              {car ? <ModelCar path={car.path} flip={!!car.flip} fallbackColor={color} /> : <Car color={color} />}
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

function Carousel({ entries, cars, selected, onSelect, onActivate }: Omit<Props, "active">) {
  const offset = useRef(selected);
  const [hover, setHover] = useState<number | null>(null);
  const clearTimer = useRef<number | undefined>(undefined);
  useFrame((_, dt) => {
    offset.current = THREE.MathUtils.damp(offset.current, selected, 5, dt);
  });
  useEffect(() => () => window.clearTimeout(clearTimer.current), []);

  // rời chuột khỏi xe thì đợi một chút mới bỏ, để lướt qua khe giữa 2 xe ảnh nền không bị nháy
  const hoverSlot = (i: number, on: boolean) => {
    window.clearTimeout(clearTimer.current);
    if (on) setHover(i);
    else clearTimer.current = window.setTimeout(() => setHover((h) => (h === i ? null : h)), 160);
  };

  // nền sau: game đang rê chuột, không rê thì game đang chọn
  const shown = entries[hover ?? selected] ?? entries[selected];
  return (
    <>
      <Backdrop item={shown && shown !== "add" ? shown : null} />
      {entries.map((e, i) => (
        <Slot key={e === "add" ? "add" : e.id} entry={e} car={e !== "add" && e.car ? cars[e.car] : undefined} index={i} offset={offset} selected={i === selected}
          hovered={i === hover} onHover={(on) => hoverSlot(i, on)}
          onSelect={() => onSelect(i)} onActivate={() => onActivate(i)} />
      ))}
    </>
  );
}

/** Camera nghiêng nhẹ theo chuột cho cảm giác chiều sâu. */
function CameraRig() {
  const { camera, pointer } = useThree();
  const look = useMemo(() => new THREE.Vector3(0, 1.25, FRONT_Z), []);
  useFrame((_, dt) => {
    camera.position.x = THREE.MathUtils.damp(camera.position.x, pointer.x * 0.35, 3, dt);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, 2.6 + pointer.y * 0.15, 3, dt);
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
function SpotBeam() {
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
  const h = BEAM_TOP - PLATFORM_H;
  return (
    <mesh position={[0, PLATFORM_H + h / 2, FRONT_Z]} material={mat} renderOrder={5}>
      <cylinderGeometry args={[0.18, PLATFORM_R * 1.05, h, 48, 1, true]} />
    </mesh>
  );
}

/** Phòng trưng bày: sàn bóng, tường sau có vệt đèn, đèn rọi vào xe đang chọn. */
function Room() {
  const target = useMemo(() => {
    const o = new THREE.Object3D();
    o.position.set(0, 0.6, FRONT_Z);
    return o;
  }, []);
  const pool = useMemo(() => glowTexture("rgba(255,244,230,0.55)"), []);
  const halo = useMemo(() => glowTexture("rgba(225,10,30,0.55)"), []);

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
      <ambientLight intensity={0.2} />
      <hemisphereLight args={["#aab3c5", "#050507", 0.35]} />
      <primitive object={target} />
      {/* đèn rọi chính từ trên xuống bục đang chọn (ánh trắng trung tính để giữ đúng màu xe) */}
      <spotLight position={[0, 7.2, FRONT_Z]} target={target} angle={0.36} penumbra={0.6}
        intensity={380} distance={20} decay={2} color="#ffffff" />
      {/* hai đèn chiếu chéo phía trước, làm sáng đầu xe và hông xe */}
      <spotLight position={[-5, 3.8, FRONT_Z + 6]} target={target} angle={0.32} penumbra={1}
        intensity={170} distance={20} decay={2} color="#ffffff" />
      <spotLight position={[5, 3.8, FRONT_Z + 6]} target={target} angle={0.32} penumbra={1}
        intensity={130} distance={20} decay={2} color="#ffffff" />
      {/* đèn viền phía sau, tách bóng xe khỏi nền tối */}
      <spotLight position={[0, 3, FRONT_Z - 6]} target={target} angle={0.4} penumbra={1}
        intensity={160} distance={14} decay={2} color="#dfe6ff" />
      <pointLight position={[-7, 2.2, -6]} intensity={18} distance={14} color="#e10a1e" />
      <pointLight position={[7, 2.2, -6]} intensity={14} distance={14} color="#3b5bff" />
      <SpotBeam />

      {/* sàn bóng phản chiếu */}
      <mesh rotation-x={-Math.PI / 2}>
        <planeGeometry args={[80, 80]} />
        <MeshReflectorMaterial blur={[260, 70]} resolution={512} mixBlur={0.9} mixStrength={45} roughness={0.75}
          depthScale={1.2} minDepthThreshold={0.4} maxDepthThreshold={1.4} color="#0d0d10" metalness={0.7} mirror={0.8} />
      </mesh>

      {/* vùng sáng dưới thẻ đang chọn */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.004, FRONT_Z]}>
        <planeGeometry args={[8.5, 8.5]} />
        <meshBasicMaterial map={pool} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>

      {/* quầng sáng đỏ phía sau */}
      <mesh position={[0, 2.4, FRONT_Z - 6]}>
        <planeGeometry args={[20, 10]} />
        <meshBasicMaterial map={halo} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} opacity={0.3} />
      </mesh>

      {/* tường sau (ảnh bìa game hiện ở đây) + vạch chân tường */}
      <mesh position={[0, 6, -16]}>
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
};

export function Showroom({ active, ...rest }: Props) {
  return (
    <Canvas
      className="showroom-canvas"
      frameloop={active ? "always" : "demand"}
      dpr={[1, 1.5]}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      camera={{ position: [0, 2.6, FRONT_Z + 10.5], fov: 40, near: 0.1, far: 80 }}
    >
      <Room />
      <Carousel {...rest} />
      <CameraRig />
    </Canvas>
  );
}
