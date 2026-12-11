import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { DOOR_X, type Room, type Spot } from "./garage/layout";
import { W } from "./garage/garden/weather";

/*
 * Màn khởi đầu, phần bay vào: trong lúc app tải (xe, biệt thự, chuẩn bị đồ hoạ) camera lơ lửng trong
 * mây trên cao, mây cuộn qua như đang bay. Tải xong thì mây tan, camera sà xuống qua khu vườn, lượn
 * qua khe cửa kính trượt vào gara tối rồi dừng phía trước xe — nối tiếp đúng chỗ màn đèn rọi bắt đầu.
 */
export const FLIGHT = {
  /** thời gian bay từ trên mây xuống tới trước xe trong gara (giây) */
  dur: 10,
  /** mây tan trong khoảng này kể từ lúc bắt đầu bay */
  clear: 2.4,
  /** chờ trong mây tới khi biệt thự + xe xong hết; chỉ khi quá lâu thế này (máy quá yếu / lỗi) mới bay luôn */
  maxWait: 150,
};

/** cảnh camera khi màn đèn rọi bắt đầu: thấp phía trước xe, nhìn vào xe */
export function doorShot(sel: Spot) {
  const f = new THREE.Vector3(Math.sin(sel.view), 0, Math.cos(sel.view));
  return {
    pos: new THREE.Vector3(sel.x + f.x * 6.6, 1.0, sel.z + f.z * 6.6),
    look: new THREE.Vector3(sel.x, 0.8, sel.z),
  };
}

/**
 * Đường bay: từ trên mây phía ngoài góc khu vườn (bên hồ bơi), hạ dần qua tường chắn xuống hồ, lướt sát
 * mặt nước dọc hồ trước gara (qua bên cạnh sàn gỗ giữa hồ), rẽ vào khe cửa kính trượt (cánh cửa đang mở,
 * mặt tiền gara) rồi lượn tới chỗ đặt camera phía trước xe. Trên cao camera nhìn chếch về gara (thấy cả
 * biệt thự, hồ bơi), xuống thấp thì nhìn theo hướng bay. Toạ độ theo gara (vườn cũng dựng theo gara).
 */
export function flightPath(room: Room, sel: Spot) {
  // khe cửa trượt: cửa đặt giữa ở x = DOOR_X, cánh trong trượt hé chừa khe ~1,2 m lệch về phía x nhỏ
  const X = room.x1, z1 = room.z1;
  const gx = DOOR_X - 1.98, gz = z1;
  const { pos, look } = doorShot(sel);
  const curve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(X + 34, 58, z1 + 36), // trên cao, ngoài góc vườn
      new THREE.Vector3(X + 15, 22, z1 + 15), // qua trên tường chắn và sân bậc
      new THREE.Vector3(X + 6, 2.6, z1 + 6.2), // xuống tới góc hồ
      new THREE.Vector3(8, 2.2, z1 + 7.4), // lướt mặt nước, ngoài mép sàn gỗ giữa hồ
      new THREE.Vector3(gx + 0.4, 1.9, z1 + 6.6), // vòng qua đầu sàn gỗ
      new THREE.Vector3(gx, 1.7, gz + 2.6), // trước khe cửa
      new THREE.Vector3(gx, 1.45, gz - 1.4), // vừa qua cửa
      pos,
    ],
    false,
    "centripetal",
  );
  return { curve, look, front: new THREE.Vector3(gx, 1.5, gz - 2) };
}

const smoother = (x: number) => {
  const t = THREE.MathUtils.clamp(x, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};

/** vị trí trên đường bay (0..1). Lơ lửng: nhích rất chậm; bay: từ chỗ đang lơ lửng tới cuối đường */
export function flightU(hoverSec: number, flySec: number | null, from: number, dur: number = FLIGHT.dur) {
  if (flySec === null) return 0.025 * (1 - Math.exp(-hoverSec / 12));
  return from + (1 - from) * smoother(flySec / dur);
}

/** độ dày mây: dày đặc lúc lơ lửng, tan nhanh khi bắt đầu sà xuống */
export const cloudDensity = (flySec: number | null) => (flySec === null ? 1 : 1 - smoother(flySec / FLIGHT.clear));

const cloudMat = new THREE.ShaderMaterial({
  transparent: true,
  depthTest: false,
  depthWrite: false,
  uniforms: { time: { value: 0 }, dens: { value: 1 }, aspect: { value: 1 }, day: W.day },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: `
    uniform float time; uniform float dens; uniform float aspect; uniform float day;
    varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
    float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * n(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
    void main(){
      vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);
      // bay xuyên mây: hai lớp mây phóng to dần về phía camera, lớp này mờ đi thì lớp sau hiện lên
      float z = time * 0.22;
      float c = 0.0;
      for (int k = 0; k < 3; k++) {
        float ph = fract(z + float(k) / 3.0);
        float cyc = floor(z + float(k) / 3.0);
        float sc = exp2(ph * 1.6);
        vec2 q = p * 2.4 / sc + vec2(cyc * 3.7 + float(k) * 11.0, cyc * 1.9) + vec2(time * 0.03, 0.0);
        c += fbm(q) * sin(3.14159 * ph);
      }
      c /= 1.5;
      // mép mây: chỗ dày chỗ mỏng, mây càng tan càng thủng nhiều lỗ
      float a = smoothstep(0.62 - dens * 0.55, 0.9 - dens * 0.45, c);
      a = mix(a, 1.0, smoothstep(0.85, 1.0, dens) * 0.82) * smoothstep(0.0, 0.25, dens);
      // màu: ban đêm xám xanh dưới ánh trăng, ban ngày trắng; trên sáng dưới tối
      // (đêm: sáng hơn trước — qua ACES + AO gần như đen trên máy thật; cùng tông với lớp mây vẽ sẵn lúc khởi động)
      vec3 dark = mix(vec3(0.2, 0.22, 0.27), vec3(0.55, 0.6, 0.67), day);
      vec3 lit = mix(vec3(0.62, 0.66, 0.75), vec3(1.05, 1.07, 1.1), day);
      vec3 col = mix(dark, lit, smoothstep(0.3, 0.85, c)) * (0.75 + 0.45 * vUv.y);
      gl_FragColor = vec4(col, a);
    }`,
});

/** lớp mây phủ kín màn hình, `dens` (0..1) đọc mỗi khung hình */
export function CloudVeil({ dens }: { dens: React.RefObject<number> }) {
  const size = useThree((s) => s.size);
  const geo = useMemo(() => new THREE.PlaneGeometry(2, 2), []);
  const mesh = useRef<THREE.Mesh>(null!);
  useFrame((_, dt) => {
    cloudMat.uniforms.time.value += Math.min(dt, 0.1);
    cloudMat.uniforms.dens.value = dens.current;
    cloudMat.uniforms.aspect.value = size.width / Math.max(1, size.height);
    mesh.current.visible = dens.current > 0.002;
  });
  return <mesh ref={mesh} geometry={geo} material={cloudMat} frustumCulled={false} renderOrder={1000} />;
}
