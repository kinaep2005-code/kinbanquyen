import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Billboard, Environment, Lightformer, MeshReflectorMaterial } from "@react-three/drei";
import { Car, defaultCarColor } from "./Car";
import { ModelCar } from "./ModelCar";
import * as THREE from "three";
import type { LibraryItem } from "../library/types";
import { addCardTexture, loadCoverTexture } from "../library/covers";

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
const CARD_W = 1.3;
const CARD_H = 1.95;
const CARD_Y = 2.55; // độ cao thẻ hiện ra phía trên xe
const ACCENT = new THREE.Color("#e10a1e");

const entryKey = (e: Entry) => (e === "add" ? "add" : `${e.id}|${e.name}|${e.type}|${e.cover ?? ""}`); // màu xe không ảnh hưởng ảnh bìa

let fontsPromise: Promise<unknown> | null = null;
const fontsReady = () =>
  (fontsPromise ??= Promise.all([
    document.fonts.load('700 76px "Barlow Condensed"'),
    document.fonts.load('600 26px "Barlow Condensed"'),
    document.fonts.load('300 220px "Barlow Condensed"'),
  ]).catch(() => {}));

function useCover(entry: Entry) {
  const [tex, setTex] = useState<THREE.Texture | null>(null);
  const key = entryKey(entry);
  useEffect(() => {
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
  }, [key]);
  return tex;
}

type SlotProps = {
  entry: Entry;
  index: number;
  offset: React.RefObject<number>;
  selected: boolean;
  onSelect: () => void;
  onActivate: () => void;
};

/** Thẻ ảnh bìa hiện lên phía trên xe khi rê chuột (luôn quay mặt về camera). */
function HoverCard({ texture, show }: { texture: THREE.Texture | null; show: boolean }) {
  const ref = useRef<THREE.Group>(null!);
  const mat = useRef<THREE.MeshBasicMaterial>(null!);
  const frame = useRef<THREE.MeshBasicMaterial>(null!);
  useFrame((_, dt) => {
    const g = ref.current;
    const k = THREE.MathUtils.damp(g.scale.x, show ? 1 : 0.001, 9, dt);
    g.scale.setScalar(k);
    g.position.y = CARD_Y - (1 - k) * 0.6;
    g.visible = k > 0.01;
    mat.current.opacity = k;
    frame.current.opacity = k * 0.9;
  });
  return (
    <Billboard>
      <group ref={ref} scale={0.001}>
        <mesh position-z={-0.01}>
          <planeGeometry args={[CARD_W + 0.06, CARD_H + 0.06]} />
          <meshBasicMaterial ref={frame} color={ACCENT} transparent toneMapped={false} />
        </mesh>
        <mesh>
          <planeGeometry args={[CARD_W, CARD_H]} />
          <meshBasicMaterial ref={mat} map={texture} transparent toneMapped={false} />
        </mesh>
      </group>
    </Billboard>
  );
}

/** Một vị trí trưng bày: bục xoay + xe (hoặc thẻ "Thêm") + thẻ hiện khi rê chuột. */
function Slot({ entry, index, offset, selected, onSelect, onActivate }: SlotProps) {
  const root = useRef<THREE.Group>(null!);
  const turntable = useRef<THREE.Group>(null!);
  const ring = useRef<THREE.MeshBasicMaterial>(null!);
  const [hovered, setHovered] = useState(false);
  const texture = useCover(entry);
  const isAdd = entry === "add";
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
    setHovered(true);
    document.body.style.cursor = "pointer";
  };
  const out = () => {
    setHovered(false);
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
            <mesh position-y={1.35}>
              <boxGeometry args={[1.0, 1.5, 0.04]} />
              <meshBasicMaterial map={texture} toneMapped={false} />
            </mesh>
          ) : (
            <group position-y={PLATFORM_H} scale={CAR_SCALE}>
              {entry.model ? <ModelCar path={entry.model} flip={!!entry.modelFlip} fallbackColor={color} /> : <Car color={color} />}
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
      {!isAdd && <HoverCard texture={texture} show={hovered} />}
    </group>
  );
}

function Carousel({ entries, selected, onSelect, onActivate }: Omit<Props, "active">) {
  const offset = useRef(selected);
  useFrame((_, dt) => {
    offset.current = THREE.MathUtils.damp(offset.current, selected, 5, dt);
  });
  return (
    <>
      {entries.map((e, i) => (
        <Slot key={e === "add" ? "add" : e.id} entry={e} index={i} offset={offset} selected={i === selected}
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

      {/* nguồn phản chiếu trên sơn xe, tạo ngay trong app (không tải gì từ mạng) */}
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={2.2} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[12, 3, 1]} />
        <Lightformer form="rect" intensity={1.4} position={[-7, 2.5, 1]} rotation-y={Math.PI / 2} scale={[6, 2.5, 1]} />
        <Lightformer form="rect" intensity={1.4} position={[7, 2.5, 1]} rotation-y={-Math.PI / 2} scale={[6, 2.5, 1]} />
        <Lightformer form="rect" intensity={1} position={[0, 2, 8]} rotation-y={Math.PI} scale={[10, 2, 1]} />
        <Lightformer form="rect" intensity={1.2} color="#e10a1e" position={[0, 1.2, -9]} scale={[16, 0.6, 1]} />
      </Environment>
      <ambientLight intensity={0.25} />
      <hemisphereLight args={["#aab3c5", "#050507", 0.4]} />
      <primitive object={target} />
      <spotLight position={[0, 8, FRONT_Z + 2]} target={target} angle={0.42} penumbra={0.8}
        intensity={220} distance={22} decay={2} color="#fff1e0" />
      <pointLight position={[-7, 2.2, -6]} intensity={30} distance={16} color="#e10a1e" />
      <pointLight position={[7, 2.2, -6]} intensity={22} distance={16} color="#3b5bff" />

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
        <meshBasicMaterial map={halo} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} opacity={0.5} />
      </mesh>

      {/* tường sau + vệt đèn */}
      <mesh position={[0, 6, -16]}>
        <planeGeometry args={[90, 14]} />
        <meshStandardMaterial color="#0b0b0e" roughness={0.9} />
      </mesh>
      <mesh position={[0, 2.6, -15.9]}>
        <boxGeometry args={[60, 0.04, 0.02]} />
        <meshBasicMaterial color="#e10a1e" toneMapped={false} />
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
