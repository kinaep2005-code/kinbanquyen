import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { MeshReflectorMaterial } from "@react-three/drei";
import * as THREE from "three";
import type { LibraryItem } from "../library/types";
import { addCardTexture, loadCoverTexture } from "../library/covers";

export type Entry = LibraryItem | "add";

/* Kích thước cảnh (đơn vị 3D ~ mét) */
const STEP = 0.43; // góc giữa 2 thẻ (radian)
const R = 7.5; // bán kính vòng trưng bày (như bàn xoay trong showroom)
const FRONT_Z = -2.5; // vị trí thẻ đang chọn
const CZ = FRONT_Z - R; // tâm vòng nằm phía sau → các thẻ hai bên lùi dần vào trong
const CARD_W = 1.6;
const CARD_H = 2.4;
const CARD_D = 0.06;
const PEDESTAL_H = 0.2;
const ACCENT = new THREE.Color("#e10a1e");

const entryKey = (e: Entry) => (e === "add" ? "add" : `${e.id}|${e.name}|${e.type}|${e.cover ?? ""}`);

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

type CardProps = {
  entry: Entry;
  index: number;
  offset: React.RefObject<number>;
  selected: boolean;
  onSelect: () => void;
  onActivate: () => void;
};

function Card({ entry, index, offset, selected, onSelect, onActivate }: CardProps) {
  const root = useRef<THREE.Group>(null!);
  const card = useRef<THREE.Group>(null!);
  const front = useRef<THREE.MeshStandardMaterial>(null!);
  const ring = useRef<THREE.MeshBasicMaterial>(null!);
  const [hovered, setHovered] = useState(false);
  const texture = useCover(entry);
  const baseY = PEDESTAL_H + 0.08 + CARD_H / 2;

  useFrame((state, dt) => {
    const rel = index - offset.current;
    const g = root.current;
    g.visible = Math.abs(rel) < 7.5;
    if (!g.visible) return;

    const th = rel * STEP;
    g.position.set(R * Math.sin(th), 0, CZ + R * Math.cos(th));
    g.rotation.y = th * 0.55;

    const t = state.clock.elapsedTime;
    const lift = selected ? 0.16 + Math.sin(t * 1.4) * 0.035 : hovered ? 0.07 : 0;
    card.current.position.y = THREE.MathUtils.damp(card.current.position.y, baseY + lift, 6, dt);
    card.current.rotation.y = THREE.MathUtils.damp(card.current.rotation.y, selected ? Math.sin(t * 0.6) * 0.06 : 0, 4, dt);

    const bright = selected ? 1 : hovered ? 0.9 : Math.max(0.35, 0.78 - Math.abs(rel) * 0.09);
    const c = front.current.color;
    c.setScalar(THREE.MathUtils.damp(c.r, bright, 6, dt));
    ring.current.opacity = THREE.MathUtils.damp(ring.current.opacity, selected ? 1 : 0.12, 6, dt);
  });

  const over = (e: ThreeEvent<PointerEvent>) => {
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
      <group ref={card} position-y={baseY}>
        <mesh
          onClick={(e) => { e.stopPropagation(); if (selected) { if (entry === "add") onActivate(); } else onSelect(); }}
          onDoubleClick={(e) => { e.stopPropagation(); onActivate(); }}
          onPointerOver={over}
          onPointerOut={out}
        >
          <boxGeometry args={[CARD_W, CARD_H, CARD_D]} />
          <meshStandardMaterial attach="material-0" color="#1a1a1e" metalness={0.6} roughness={0.4} />
          <meshStandardMaterial attach="material-1" color="#1a1a1e" metalness={0.6} roughness={0.4} />
          <meshStandardMaterial attach="material-2" color="#1a1a1e" metalness={0.6} roughness={0.4} />
          <meshStandardMaterial attach="material-3" color="#1a1a1e" metalness={0.6} roughness={0.4} />
          <meshStandardMaterial attach="material-4" ref={front} map={texture} roughness={0.4} metalness={0.05}
            emissive="#ffffff" emissiveMap={texture} emissiveIntensity={0.1} color="#999" />
          <meshStandardMaterial attach="material-5" color="#0c0c0e" metalness={0.5} roughness={0.6} />
        </mesh>
      </group>

      {/* bục trưng bày */}
      <mesh position-y={PEDESTAL_H / 2}>
        <cylinderGeometry args={[0.66, 0.74, PEDESTAL_H, 48]} />
        <meshStandardMaterial color="#141417" metalness={0.85} roughness={0.3} />
      </mesh>
      <mesh position-y={PEDESTAL_H + 0.002} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[0.58, 0.64, 64]} />
        <meshBasicMaterial ref={ring} color={ACCENT} transparent opacity={0.12} toneMapped={false} />
      </mesh>
    </group>
  );
}

function Carousel({ entries, selected, onSelect, onActivate }: Omit<Props, "active">) {
  const offset = useRef(selected);
  useFrame((_, dt) => {
    offset.current = THREE.MathUtils.damp(offset.current, selected, 7, dt);
  });
  return (
    <>
      {entries.map((e, i) => (
        <Card key={e === "add" ? "add" : e.id} entry={e} index={i} offset={offset} selected={i === selected}
          onSelect={() => onSelect(i)} onActivate={() => onActivate(i)} />
      ))}
    </>
  );
}

/** Camera nghiêng nhẹ theo chuột cho cảm giác chiều sâu. */
function CameraRig() {
  const { camera, pointer } = useThree();
  const look = useMemo(() => new THREE.Vector3(0, 1.5, FRONT_Z), []);
  useFrame((_, dt) => {
    camera.position.x = THREE.MathUtils.damp(camera.position.x, pointer.x * 0.35, 3, dt);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, 1.75 + pointer.y * 0.15, 3, dt);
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

/** Phòng trưng bày: sàn bóng, tường sau có vệt đèn, đèn rọi vào thẻ đang chọn. */
function Room() {
  const target = useMemo(() => {
    const o = new THREE.Object3D();
    o.position.set(0, 1.4, FRONT_Z);
    return o;
  }, []);
  const pool = useMemo(() => glowTexture("rgba(255,244,230,0.55)"), []);
  const halo = useMemo(() => glowTexture("rgba(225,10,30,0.55)"), []);

  return (
    <>
      <color attach="background" args={["#060608"]} />
      <fog attach="fog" args={["#060608", 9, 26]} />

      <ambientLight intensity={0.55} />
      <hemisphereLight args={["#aab3c5", "#050507", 0.6]} />
      <directionalLight position={[0, 3, 8]} intensity={0.9} />
      <primitive object={target} />
      <spotLight position={[0, 7.5, FRONT_Z + 2.5]} target={target} angle={0.38} penumbra={0.8}
        intensity={200} distance={22} decay={2} color="#fff1e0" />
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
        <planeGeometry args={[6, 6]} />
        <meshBasicMaterial map={pool} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>

      {/* quầng sáng đỏ phía sau */}
      <mesh position={[0, 2.2, FRONT_Z - 4]}>
        <planeGeometry args={[14, 8]} />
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
      camera={{ position: [0, 1.75, FRONT_Z + 6.6], fov: 44, near: 0.1, far: 60 }}
    >
      <Room />
      <Carousel {...rest} />
      <CameraRig />
    </Canvas>
  );
}
