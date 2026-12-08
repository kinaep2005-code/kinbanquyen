import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { Room } from "./layout";
import { slicer } from "./garden/core";
import { buildGarden, type GardenData } from "./garden/build";
import { BIN_NAMES, type BinName } from "./garden/kit";
import { ENV, HOME_U, extMat, glowMat, setEnv } from "./garden/mats";
import { gardenTextures, type GardenTex } from "./garden/tex";
import { ENVU, TIME, flameMat, jetMat, particleMat, sheetMat, skyMat, waterMat } from "./garden/water";

/*
 * Sân vườn biệt thự sau vách kính gara. Toàn bộ hình khối, ảnh vật liệu và ánh sáng nướng được dựng
 * theo từng lát nhỏ sau khi gara đã hiện (không làm khựng khung hình), rồi mới hiện ra.
 * Sau khi hiện, chụp một lần cảnh xung quanh hồ thành cube map để mặt nước, màn nước, kính, inox
 * phản chiếu đúng cây, tường, đèn — chụp lại vài lần khi xe và đèn gara đã sáng đủ.
 */

type Ready = { data: GardenData; tex: GardenTex };
const cache = new Map<string, GardenData>();

let MATS: Record<BinName | "glass", THREE.Material> | null = null;
function materials(T: GardenTex) {
  if (MATS) return MATS;
  const leaf = (map: THREE.Texture, rough = 0.6) => extMat({ map, roughness: rough, spec: 0.5, env: 0.35, leaf: true, alphaTest: 0.42, side: THREE.DoubleSide });
  const glass = new THREE.MeshStandardMaterial({ color: "#9fb6bd", transparent: true, opacity: 0.14, roughness: 0.04, metalness: 0, depthWrite: false, side: THREE.DoubleSide, fog: false, envMapIntensity: 1.6 });
  ENV.mats.add(glass);
  MATS = {
    limestone: extMat({ ...T.limestone, roughness: 0.6, normalScale: 0.9, spec: 1.0, env: 0.7 }),
    granite: extMat({ ...T.granite, roughness: 0.62, normalScale: 1.1, spec: 1.4, env: 0.9 }),
    ribbed: extMat({ ...T.ribbed, roughness: 0.38, normalScale: 1.5, spec: 1.8, env: 1.1 }),
    concrete: extMat({ ...T.concrete, roughness: 0.82, normalScale: 0.9, spec: 0.6, env: 0.45 }),
    teak: extMat({ ...T.teak, roughness: 0.48, normalScale: 0.7, spec: 1.0, env: 0.7 }),
    teakDark: extMat({ ...T.teakDark, roughness: 0.5, normalScale: 0.7, spec: 0.9, env: 0.6 }),
    fabric: extMat({ ...T.fabric, roughness: 0.95, normalScale: 0.6, spec: 0.25, env: 0.25 }),
    plain: extMat({ roughness: 0.55, spec: 0.8, env: 0.6 }),
    gloss: extMat({ roughness: 0.16, spec: 1.6, env: 1.1 }),
    metal: extMat({ roughness: 0.2, metalness: 1, spec: 2.0, env: 1.3 }),
    dark: extMat({ roughness: 0.85, spec: 0.3, env: 0.3 }),
    terrain: extMat({ ...T.scrub, roughness: 0.95, normalScale: 0.8, spec: 0.2, env: 0.2 }),
    mulch: extMat({ ...T.mulch, roughness: 0.92, spec: 0.3, env: 0.2 }),
    pebbles: extMat({ ...T.pebbles, roughness: 0.55, spec: 1.0, env: 0.5 }),
    eucBark: extMat({ ...T.eucBark, roughness: 0.75, normalScale: 0.9, spec: 0.5, env: 0.4 }),
    oliveBark: extMat({ ...T.oliveBark, roughness: 0.85, normalScale: 1.2, spec: 0.3, env: 0.3 }),
    euc: leaf(T.eucLeaf, 0.55),
    shrubA: leaf(T.shrubLeafA),
    shrubB: leaf(T.shrubLeafB),
    shrubC: leaf(T.shrubLeafC),
    olive: leaf(T.oliveLeaf, 0.5),
    box: leaf(T.boxLeaf, 0.4),
    frond: leaf(T.frond),
    blade: extMat({ roughness: 0.5, spec: 0.7, env: 0.4, side: THREE.DoubleSide }),
    glow: glowMat(),
    glass,
  };
  return MATS;
}

/** môi trường ban đầu: chỉ có trời chạng vạng (trước khi chụp được cảnh thật) */
let SKY_ENV: THREE.WebGLRenderTarget | null = null;
function skyEnv(gl: THREE.WebGLRenderer) {
  if (SKY_ENV) return SKY_ENV;
  const sc = new THREE.Scene();
  sc.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMat));
  const pm = new THREE.PMREMGenerator(gl);
  SKY_ENV = pm.fromScene(sc, 0, 0.1, 100);
  pm.dispose();
  return SKY_ENV;
}

/** hold: đang chạy intro (cửa cuốn) → chờ intro xong mới dựng để không làm khựng hoạt cảnh */
export function Garden({ room, hold = false }: { room: Room; hold?: boolean }) {
  const [ready, setReady] = useState<Ready | null>(null);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);

  // phòng có thể là object mới mỗi lần vẽ lại: chỉ dựng lại khi kích thước thật sự đổi
  const key = `${room.x0}|${room.x1}|${room.z0}|${room.z1}`;
  const roomRef = useRef(room);
  roomRef.current = room;
  useEffect(() => {
    if (hold) return;
    let alive = true;
    const room = roomRef.current;
    const t = setTimeout(async () => {
      const tex = await gardenTextures(slicer(12));
      if (!alive) return;
      let data = cache.get(key);
      if (!data) {
        data = await buildGarden(room);
        cache.set(key, data);
        if (cache.size > 3) cache.delete(cache.keys().next().value!);
      }
      if (alive) setReady({ data, tex });
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [key, hold]);

  const mats = useMemo(() => {
    if (!ready) return null;
    if (!ENV.tex) setEnv(skyEnv(gl).texture);
    return materials(ready.tex);
  }, [ready, gl]);
  const pools = useMemo(() => ready?.data.water.map((w) => ({ ...w, mat: waterMat(w.spec, ready.tex.water) })) ?? [], [ready]);
  useEffect(() => () => pools.forEach((p) => p.mat.dispose()), [pools]);

  // chụp môi trường quanh hồ
  const wet = useRef<THREE.Group>(null!);
  const cap = useRef({ frames: 0, shots: 0, t: 0, rt: null as THREE.WebGLCubeRenderTarget | null, env: null as THREE.WebGLRenderTarget | null });
  useEffect(() => {
    cap.current.frames = 0;
    cap.current.shots = 0;
    cap.current.t = 0;
  }, [ready]);
  useEffect(
    () => () => {
      cap.current.rt?.dispose();
      cap.current.env?.dispose();
    },
    [],
  );
  const size = useMemo(() => new THREE.Vector2(), []);

  useFrame((state, dt) => {
    TIME.value += Math.min(dt, 0.1);
    particleMat.uniforms.pxH.value = state.gl.getDrawingBufferSize(size).y;
    if (!ready) return;
    const c = cap.current;
    c.frames++;
    c.t += dt;
    const due = c.shots === 0 ? c.frames > 8 : c.shots === 1 ? c.t > 6 : c.shots === 2 ? c.t > 16 : false;
    if (!due) return;
    c.shots++;
    const d = ready.data;
    HOME_U.value.set(d.center.x, d.center.z);
    if (!c.rt) c.rt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const cam = new THREE.CubeCamera(0.05, 400, c.rt);
    cam.position.copy(d.probe);
    wet.current.visible = false;
    cam.update(gl, scene);
    wet.current.visible = true;
    ENVU.cube.value = c.rt.texture as unknown as THREE.CubeTexture;
    ENVU.probe.value.copy(d.probe);
    ENVU.bmin.value.copy(d.bmin);
    ENVU.bmax.value.copy(d.bmax);
    ENVU.ready.value = 1;
    const pm = new THREE.PMREMGenerator(gl);
    const env = pm.fromCubemap(c.rt.texture);
    pm.dispose();
    setEnv(env.texture);
    c.env?.dispose();
    c.env = env;
  });

  if (!ready || !mats) return null;
  const { data } = ready;
  HOME_U.value.set(data.center.x, data.center.z);
  return (
    <group>
      <mesh material={skyMat} position={[data.center.x, 0, data.center.z]} renderOrder={-10}>
        <sphereGeometry args={[150, 32, 16]} />
      </mesh>
      {BIN_NAMES.map((k) => (
        <mesh key={k} geometry={data.geos[k]} material={mats[k]} />
      ))}
      <group ref={wet}>
        {pools.map((p, i) => (
          <mesh key={i} geometry={p.geo} material={p.mat} />
        ))}
        <mesh geometry={data.sheets} material={sheetMat} renderOrder={2} />
        <mesh geometry={data.jets} material={jetMat} renderOrder={3} />
        <points geometry={data.particles} material={particleMat} renderOrder={6} frustumCulled={false} />
      </group>
      <mesh geometry={data.flames} material={flameMat} renderOrder={4} />
      <mesh geometry={data.glass} material={mats.glass} renderOrder={5} />
    </group>
  );
}
