import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { CEIL, DOOR_X, type Room } from "./layout";
import { slicer } from "./garden/core";
import { buildGarden, type GardenData } from "./garden/build";
import { gardenCacheKey, loadGardenCache, saveGardenCache } from "./garden/cache";
import { walkSolids } from "./garden/collide";
import { BIN_NAMES, type BinName } from "./garden/kit";
import { ENV, HAZE_U, HOME_U, extMat, glowMat, setEnv } from "./garden/mats";
import { glassDropMat, rainGeometry, rainMat, splashGeometry, splashMat } from "./garden/rain";
import { HAZE_TARGET, W, setShelters, thunderListeners, updateWeather } from "./garden/weather";
import { renderSunShadow } from "./garden/sun";
import { feedWeatherSound, thunder } from "../../lib/weatherSound";
import { gardenTextures, oakFloor, type GardenTex } from "./garden/tex";
import { ENVU, TIME, flameMat, jetMat, particleMat, sheetMat, skyMat, waterMat } from "./garden/water";

/*
 * Sân vườn biệt thự sau vách kính gara. Toàn bộ hình khối, ảnh vật liệu và ánh sáng nướng được dựng
 * theo từng lát nhỏ sau khi gara đã hiện (không làm khựng khung hình), rồi mới hiện ra.
 * Sau khi hiện, chụp một lần cảnh xung quanh hồ thành cube map để mặt nước, màn nước, kính, inox
 * phản chiếu đúng cây, tường, đèn — chụp lại vài lần khi xe và đèn gara đã sáng đủ.
 */

type Oak = Awaited<ReturnType<typeof oakFloor>>;
type Ready = { data: GardenData; tex: GardenTex; oak: Oak };
const cache = new Map<string, GardenData>();

let MATS: Record<BinName | "glass", THREE.Material> | null = null;
function materials(T: GardenTex, oak: Oak) {
  if (MATS) return MATS;
  const leaf = (map: THREE.Texture, rough = 0.6) => extMat({ map, roughness: rough, spec: 0.5, env: 0.35, leaf: true, alphaTest: 0.42, side: THREE.DoubleSide });
  const glass = new THREE.MeshStandardMaterial({ color: "#9fb6bd", transparent: true, opacity: 0.14, roughness: 0.04, metalness: 0, depthWrite: false, side: THREE.DoubleSide, fog: false, envMapIntensity: 1.6 });
  ENV.mats.add(glass);
  MATS = {
    limestone: extMat({ puddles: true, ...T.limestone, roughness: 0.6, normalScale: 0.9, spec: 1.0, env: 0.7 }),
    granite: extMat({ puddles: true, ...T.granite, roughness: 0.62, normalScale: 1.1, spec: 1.4, env: 0.9 }),
    ribbed: extMat({ ...T.ribbed, roughness: 0.38, normalScale: 1.5, spec: 1.8, env: 1.1 }),
    concrete: extMat({ puddles: true, ...T.concrete, roughness: 0.82, normalScale: 0.9, spec: 0.6, env: 0.45 }),
    // sàn gỗ sồi trong nhà (ảnh thật) và tường sơn mịn
    oak: extMat({ ...oak, roughness: 1, normalScale: 0.8, spec: 1.0, env: 0.55 }),
    paint: extMat({ roughness: 0.82, spec: 0.35, env: 0.25 }),
    teak: extMat({ puddles: true, wetDark: 0.58, ...T.teak, roughness: 0.48, normalScale: 0.7, spec: 1.0, env: 0.7 }),
    teakDark: extMat({ ...T.teakDark, roughness: 0.5, normalScale: 0.7, spec: 0.9, env: 0.6 }),
    fabric: extMat({ wetDark: 0.7, ...T.fabric, roughness: 0.95, normalScale: 0.6, spec: 0.25, env: 0.25 }),
    plain: extMat({ roughness: 0.55, spec: 0.8, env: 0.6 }),
    gloss: extMat({ roughness: 0.16, spec: 1.6, env: 1.1 }),
    metal: extMat({ roughness: 0.2, metalness: 1, spec: 2.0, env: 1.3 }),
    dark: extMat({ roughness: 0.85, spec: 0.3, env: 0.3 }),
    terrain: extMat({ puddles: true, wetDark: 0.55, ...T.scrub, roughness: 0.95, normalScale: 0.8, spec: 0.2, env: 0.2 }),
    mulch: extMat({ wetDark: 0.5, ...T.mulch, roughness: 0.92, spec: 0.3, env: 0.2 }),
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

/** tấm phủ giọt mưa ngay ngoài vách kính: uv tính bằng mét (u dọc vách, v chiều cao) */
function dropPlane(a: THREE.Vector3, b: THREE.Vector3, U: THREE.Vector3) {
  const g = new THREE.BufferGeometry();
  const pos = [a.x, 0, a.z, b.x, 0, b.z, a.x, CEIL, a.z, b.x, CEIL, b.z];
  const ua = a.dot(U), ub = b.dot(U);
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([ua, 0, ub, 0, ua, CEIL, ub, CEIL], 2));
  g.setIndex([0, 1, 2, 1, 3, 2]);
  return g;
}

/** lớp riêng của khu vườn: camera chính nhìn thấy, còn sàn gương gara (chỉ nhìn lớp 0) có thể bỏ qua
 * để khỏi vẽ lại cả khu vườn lần thứ hai mỗi khung hình */
export const GARDEN_LAYER = 1;

/**
 * intro: đang chạy màn khởi đầu (vẫn dựng ngay, mây che; bản lưu sẵn để dành tới lúc xong intro mới ghi).
 * onReady: biệt thự đã dựng / đọc xong và đã gắn vào cảnh.
 */
export function Garden({ room, intro = false, reflect = true, onReady }: { room: Room; intro?: boolean; reflect?: boolean; onReady?: () => void }) {
  const [ready, setReady] = useState<Ready | null>(null);
  const fresh = useRef(false); // vừa dựng mới (chưa có bản lưu) → lưu lại khi rảnh
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);

  // phòng có thể là object mới mỗi lần vẽ lại: chỉ dựng lại khi kích thước thật sự đổi
  const key = `${room.x0}|${room.x1}|${room.z0}|${room.z1}`;
  const roomRef = useRef(room);
  roomRef.current = room;
  useEffect(() => {
    let alive = true;
    const room = roomRef.current;
    const t = setTimeout(async () => {
      const [tex, oak, saved] = await Promise.all([gardenTextures(slicer(12)), oakFloor(), cache.has(key) ? null : loadGardenCache(gardenCacheKey(key))]);
      if (!alive) return;
      let data = cache.get(key) ?? saved;
      fresh.current = false;
      if (!data) {
        const t0 = performance.now();
        data = await buildGarden(room);
        fresh.current = true;
        console.info(`[biệt thự] dựng mới ${Math.round(performance.now() - t0)} ms`);
      } else if (saved) console.info("[biệt thự] đọc bản lưu sẵn");
      cache.set(key, data);
      if (cache.size > 3) cache.delete(cache.keys().next().value!);
      if (alive) setReady({ data, tex, oak });
    }, 50);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [key]);
  // báo đã sẵn sàng sau khi các khối đã gắn vào cảnh
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  useEffect(() => {
    if (!ready) return;
    const id = requestAnimationFrame(() => onReadyRef.current?.());
    return () => cancelAnimationFrame(id);
  }, [ready]);
  // vừa dựng mới: xong màn khởi đầu, đợi rảnh rồi lưu lại cho lần mở app sau
  useEffect(() => {
    if (!ready || !fresh.current || intro) return;
    const data = ready.data;
    const t = setTimeout(() => {
      fresh.current = false;
      void saveGardenCache(gardenCacheKey(key), data);
    }, 5000);
    return () => clearTimeout(t);
  }, [ready, intro, key]);

  const mats = useMemo(() => {
    if (!ready) return null;
    if (!ENV.tex) setEnv(skyEnv(gl).texture);
    return materials(ready.tex, ready.oak);
  }, [ready, gl]);
  // nội thất mẫu thật: vật liệu gốc (ảnh màu, pháp tuyến, độ nhám/kim loại) + ánh sáng nướng như mọi vật khác
  const models = useMemo(() => {
    if (!ready || !mats) return [];
    return ready.data.models.map(({ geo, mat: src }) => {
      const cut = src.alphaTest > 0 || src.transparent;
      const mat = extMat({
        map: src.map, normalMap: src.normalMap, roughnessMap: src.roughnessMap, metalnessMap: src.metalnessMap,
        roughness: src.roughness, metalness: src.metalness, normalScale: src.normalScale?.x ?? 1,
        color: "#" + src.color.getHexString(),
        spec: 0.9, env: 0.6, wetDark: 0.75,
        ...(cut ? { leaf: true, alphaTest: Math.max(0.4, src.alphaTest), side: THREE.DoubleSide } : {}),
      });
      return { geo, mat };
    });
  }, [ready, mats]);
  useEffect(() => () => models.forEach((m) => m.mat.dispose()), [models]);
  const pools = useMemo(() => ready?.data.water.map((w) => ({ ...w, mat: waterMat(w.spec, ready.tex.water) })) ?? [], [ready]);
  useEffect(() => () => pools.forEach((p) => p.mat.dispose()), [pools]);

  // chụp môi trường quanh hồ
  const wet = useRef<THREE.Group>(null!);
  const root = useRef<THREE.Group>(null);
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

  // thời tiết: mưa rơi, giọt mưa trên kính gara, ánh chớp
  const rainGeo = useMemo(() => rainGeometry(), []);
  const splashGeo = useMemo(() => splashGeometry(), []);
  useEffect(() => () => (rainGeo.dispose(), splashGeo.dispose()), [rainGeo, splashGeo]);
  const drops = useMemo(() => {
    const side = { geo: dropPlane(new THREE.Vector3(room.x1 + 0.1, 0, room.z0), new THREE.Vector3(room.x1 + 0.1, 0, room.z1), new THREE.Vector3(0, 0, -1)), mat: glassDropMat(new THREE.Vector3(1, 0, 0), [1, 1, 0, 0]) };
    // cửa trượt đang hé 1,25 m: chỗ hở không có kính
    const front = { geo: dropPlane(new THREE.Vector3(room.x0, 0, room.z1 + 0.1), new THREE.Vector3(room.x1, 0, room.z1 + 0.1), new THREE.Vector3(1, 0, 0)), mat: glassDropMat(new THREE.Vector3(0, 0, 1), [DOOR_X - 2.6, -1, DOOR_X - 1.39, 3.3]) };
    // gara toàn kính: thêm giọt mưa trên vách trái và vách sau
    const left = { geo: dropPlane(new THREE.Vector3(room.x0 - 0.1, 0, room.z1), new THREE.Vector3(room.x0 - 0.1, 0, room.z0), new THREE.Vector3(0, 0, 1)), mat: glassDropMat(new THREE.Vector3(-1, 0, 0), [1, 1, 0, 0]) };
    const back = { geo: dropPlane(new THREE.Vector3(room.x1, 0, room.z0 - 0.1), new THREE.Vector3(room.x0, 0, room.z0 - 0.1), new THREE.Vector3(-1, 0, 0)), mat: glassDropMat(new THREE.Vector3(0, 0, -1), [1, 1, 0, 0]) };
    return [side, front, left, back];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => () => drops.forEach((d) => (d.geo.dispose(), d.mat.dispose())), [drops]);
  const fx = useRef<THREE.Group>(null!);
  const rainMesh = useRef<THREE.Mesh>(null!);
  const splashMesh = useRef<THREE.Mesh>(null!);
  const dropGroup = useRef<THREE.Group>(null!);
  const bolt = useRef<THREE.DirectionalLight>(null!);
  const capW = useRef({ cloud: -1, wet: -1, fog: -1, day: -1, at: 0 });
  const sunDone = useRef(false);
  useEffect(() => {
    if (ready) setShelters(ready.data.shelters);
    if (ready) { walkSolids.boxes = ready.data.solids; walkSolids.walls = ready.data.walls; }
  }, [ready]);
  useEffect(() => {
    thunderListeners.add(thunder);
    return () => void thunderListeners.delete(thunder);
  }, []);

  useFrame((state, dt) => {
    TIME.value += Math.min(dt, 0.1);
    particleMat.uniforms.pxH.value = state.gl.getDrawingBufferSize(size).y;
    updateWeather(dt);
    HAZE_U.value.copy(HAZE_TARGET);
    // chớp ngoài trời hắt vào gara và xe (ánh sáng lạnh từ phía vách kính); ban ngày là ánh trời dịu
    const fl = W.flash.value;
    const day = W.day.value * (1 - 0.6 * W.cloud.value);
    bolt.current.intensity = fl * 2.4 + day * 0.45;
    bolt.current.color.setRGB(0.78 + day * 0.2, 0.83 + day * 0.12, 1);
    if (fl > 0.01) bolt.current.position.set(room.x1 + W.flashDir.value.x * 40, 30, (room.z0 + room.z1) / 2 + Math.abs(W.flashDir.value.z) * 40);
    else bolt.current.position.set(room.x1 + 20, 40, room.z1 + 20);
    if (!ready) return;
    // lần đầu trời sáng: chụp bóng nắng
    if (!sunDone.current && W.day.value > 0.01 && mats) {
      sunDone.current = true;
      renderSunShadow(gl, [...BIN_NAMES.filter((k) => k !== "glow").map((k) => ({ geo: ready.data.geos[k], mat: mats[k] })), ...models]);
    }
    feedWeatherSound({ rain: W.rain.value, wind: W.wind.value, day: W.day.value, cloud: W.cloud.value, wet: W.wet.value, fog: W.fog.value });
    rainMesh.current.visible = W.rain.value > 0.01;
    splashMesh.current.visible = W.rain.value > 0.08;
    dropGroup.current.visible = W.rain.value > 0.01 || W.wet.value > 0.05;
    const c = cap.current;
    c.frames++;
    c.t += dt;
    // chụp lại môi trường khi thời tiết đổi nhiều (trời, mặt đất ướt), không chụp giữa lúc chớp
    const cw = capW.current;
    const changed = Math.abs(W.cloud.value - cw.cloud) > 0.2 || Math.abs(W.wet.value - cw.wet) > 0.25 || Math.abs(W.fog.value - cw.fog) > 0.25 || Math.abs(W.day.value - cw.day) > 0.15;
    const due = c.shots === 0 ? c.frames > 8 : c.shots === 1 ? c.t > 6 : c.shots === 2 ? c.t > 16 : changed && c.t - cw.at > (Math.abs(W.day.value - cw.day) > 0.15 ? 4 : 25) && fl < 0.01;
    if (!due) return;
    cw.cloud = W.cloud.value;
    cw.wet = W.wet.value;
    cw.fog = W.fog.value;
    cw.day = W.day.value;
    cw.at = c.t;
    c.shots++;
    const d = ready.data;
    HOME_U.value.set(d.center.x, d.center.z);
    if (!c.rt) c.rt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const cam = new THREE.CubeCamera(0.05, 400, c.rt);
    cam.children.forEach((o) => o.layers.enable(GARDEN_LAYER));
    cam.position.copy(d.probe);
    wet.current.visible = false;
    const fxVis = fx.current.visible;
    fx.current.visible = false;
    cam.update(gl, scene);
    wet.current.visible = true;
    fx.current.visible = fxVis;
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

  // máy yếu: sàn gương gara thôi phản chiếu khu vườn (vật thể vườn chuyển sang lớp riêng)
  useEffect(() => {
    root.current?.traverse((o) => {
      if ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints) o.layers.set(reflect ? 0 : GARDEN_LAYER);
    });
  }, [reflect, ready, mats, models]);

  // đèn chớp luôn có trong cảnh (cường độ 0 khi không chớp) để thêm/bớt đèn không bắt dựng lại shader xe
  const boltLight = <directionalLight ref={bolt} color="#c7d4ff" intensity={0} />;
  if (!ready || !mats) return boltLight;
  const { data } = ready;
  HOME_U.value.set(data.center.x, data.center.z);
  return (
    <group ref={root}>
      {boltLight}
      <group ref={fx}>
        <mesh ref={rainMesh} geometry={rainGeo} material={rainMat} renderOrder={4} frustumCulled={false} visible={false} />
        <mesh ref={splashMesh} geometry={splashGeo} material={splashMat} renderOrder={4} frustumCulled={false} visible={false} />
        <group ref={dropGroup} visible={false}>
          {drops.map((d, i) => (
            <mesh key={i} geometry={d.geo} material={d.mat} renderOrder={1} />
          ))}
        </group>
      </group>
      <mesh material={skyMat} position={[data.center.x, 0, data.center.z]} renderOrder={-10}>
        <sphereGeometry args={[150, 32, 16]} />
      </mesh>
      {BIN_NAMES.map((k) => (
        <mesh key={k} geometry={data.geos[k]} material={mats[k]} />
      ))}
      {models.map((m, i) => (
        <mesh key={"m" + i} geometry={m.geo} material={m.mat} />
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
