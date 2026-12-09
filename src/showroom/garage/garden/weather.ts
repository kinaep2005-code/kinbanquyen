import * as THREE from "three";
import { HAZE } from "./core";
import { load, save } from "../../../lib/storage";

/*
 * Thời tiết ngoài vườn: tự đổi ngẫu nhiên theo kiểu thời tiết thật (quang → nhiều mây → mưa phùn → mưa to
 * → giông, hoặc quang → sương mù), mỗi kiểu kéo dài vài phút, chuyển dần trong khoảng nửa phút.
 * Các giá trị dưới đây là uniform dùng chung cho trời, vật liệu ngoài vườn, mặt nước, mưa rơi, kính gara.
 */

export type WeatherKind = "clear" | "cloudy" | "drizzle" | "rain" | "storm" | "fog";
export type WeatherMode = "random" | WeatherKind;

export const WEATHER_MODES: { id: WeatherMode; label: string }[] = [
  { id: "random", label: "Ngẫu nhiên (tự đổi)" },
  { id: "clear", label: "Trời quang, trăng sao" },
  { id: "cloudy", label: "Nhiều mây" },
  { id: "drizzle", label: "Mưa phùn" },
  { id: "rain", label: "Mưa to" },
  { id: "storm", label: "Giông bão, sấm sét" },
  { id: "fog", label: "Sương mù" },
];

type Preset = { cloud: number; rain: number; fog: number; wind: number; storm: number };
const PRESET: Record<WeatherKind, Preset> = {
  clear: { cloud: 0.1, rain: 0, fog: 0, wind: 0.12, storm: 0 },
  cloudy: { cloud: 0.8, rain: 0, fog: 0.12, wind: 0.35, storm: 0 },
  drizzle: { cloud: 0.9, rain: 0.28, fog: 0.35, wind: 0.3, storm: 0 },
  rain: { cloud: 1, rain: 0.7, fog: 0.4, wind: 0.6, storm: 0.15 },
  storm: { cloud: 1, rain: 1, fog: 0.45, wind: 1, storm: 1 },
  fog: { cloud: 0.5, rain: 0, fog: 0.95, wind: 0.04, storm: 0 },
};
/** kiểu tiếp theo có thể đổi sang (và xác suất), để thời tiết đi theo trình tự tự nhiên */
const NEXT: Record<WeatherKind, [WeatherKind, number][]> = {
  clear: [["cloudy", 0.65], ["fog", 0.35]],
  cloudy: [["clear", 0.35], ["drizzle", 0.32], ["rain", 0.15], ["fog", 0.18]],
  drizzle: [["cloudy", 0.4], ["rain", 0.42], ["fog", 0.18]],
  rain: [["drizzle", 0.4], ["storm", 0.35], ["cloudy", 0.25]],
  storm: [["rain", 0.7], ["drizzle", 0.3]],
  fog: [["clear", 0.5], ["cloudy", 0.5]],
};
const START: [WeatherKind, number][] = [["clear", 0.34], ["cloudy", 0.22], ["drizzle", 0.13], ["rain", 0.1], ["storm", 0.08], ["fog", 0.13]];
const pick = (list: [WeatherKind, number][]) => {
  let x = Math.random() * list.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of list) if ((x -= w) <= 0) return k;
  return list[0][0];
};
const durationOf = (k: WeatherKind) => (k === "storm" ? 90 + Math.random() * 120 : k === "rain" ? 120 + Math.random() * 150 : 160 + Math.random() * 260);

/** uniform dùng chung */
export const W = {
  cloud: { value: 0 },
  rain: { value: 0 },
  fog: { value: 0 },
  /** độ ướt của mặt đất, đá, gỗ: tăng dần khi mưa, khô chậm sau mưa */
  wet: { value: 0 },
  wind: { value: 0 },
  /** chớp: 0..~1.5 trong tích tắc */
  flash: { value: 0 },
  flashDir: { value: new THREE.Vector3(1, 0.3, 0).normalize() },
};

/** chỗ có mái che (gara, trong nhà): không mưa rơi, không ướt — [x0, z0, x1, z1] */
export const SHELTER = { value: Array.from({ length: 4 }, () => new THREE.Vector4(1e5, 1e5, -1e5, -1e5)) };
export function setShelters(rects: [number, number, number, number][]) {
  SHELTER.value.forEach((v, i) => (rects[i] ? v.set(...rects[i]) : v.set(1e5, 1e5, -1e5, -1e5)));
}

const HAZE_FOG = new THREE.Color(0.1, 0.108, 0.125);

let mode: WeatherMode = load<WeatherMode>("cockpit.weather", "random");
if (!WEATHER_MODES.some((m) => m.id === mode)) mode = "random";
let kind: WeatherKind = mode === "random" ? pick(START) : mode;
let left = durationOf(kind);
let started = false;
let nextFlash = 6;
const pulses: { at: number; k: number }[] = [];
let clock = 0;

export function getWeatherMode() {
  return mode;
}
export function setWeatherMode(m: WeatherMode) {
  mode = m;
  save("cockpit.weather", m);
  if (m !== "random") kind = m;
  else left = Math.min(left, 30);
}
export function currentWeather() {
  return kind;
}

/** sự kiện sấm: âm thanh lắng nghe để phát tiếng sấm trễ theo khoảng cách */
export const thunderListeners = new Set<(dist: number) => void>();

/** gọi mỗi khung hình (dt giây) */
export function updateWeather(dt: number) {
  dt = Math.min(dt, 0.25);
  clock += dt;
  const p = PRESET[kind];
  if (!started) {
    // lần đầu: vào thẳng thời tiết hiện tại (không chuyển dần từ trời quang)
    started = true;
    W.cloud.value = p.cloud;
    W.rain.value = p.rain;
    W.fog.value = p.fog;
    W.wind.value = p.wind;
    W.wet.value = p.rain > 0 ? 0.85 : 0;
  }
  if (mode === "random" && (left -= dt) <= 0) {
    kind = pick(NEXT[kind]);
    left = durationOf(kind);
  }
  const ease = (cur: number, to: number, tau: number) => cur + (to - cur) * (1 - Math.exp(-dt / tau));
  W.cloud.value = ease(W.cloud.value, p.cloud, 22);
  // mưa đến sau khi mây đã kéo kín, tạnh trước khi mây tan
  const rainTo = W.cloud.value > 0.75 ? p.rain : 0;
  W.rain.value = ease(W.rain.value, rainTo, 14);
  W.fog.value = ease(W.fog.value, p.fog, 28);
  W.wind.value = ease(W.wind.value, p.wind, 12);
  const r = W.rain.value;
  W.wet.value = r > 0.04 ? Math.min(1, W.wet.value + dt * (0.01 + r * 0.04)) : Math.max(0, W.wet.value - dt / 300);
  // sương / mưa làm sương mù xa sáng xám lên
  const hz = THREE.MathUtils.clamp(W.fog.value * 0.9 + r * 0.3, 0, 1);
  HAZE_TARGET.copy(HAZE).lerp(HAZE_FOG, hz);

  // chớp: chỉ khi đang giông
  const stormy = THREE.MathUtils.smoothstep(PRESET[kind].storm * Math.min(1, r / 0.8), 0.3, 0.9);
  if (stormy > 0 && (nextFlash -= dt * stormy) <= 0) {
    nextFlash = 5 + Math.random() * 14;
    const n = 1 + Math.floor(Math.random() * 3);
    const big = 0.6 + Math.random() * 0.9;
    for (let i = 0; i < n; i++) pulses.push({ at: clock + i * (0.06 + Math.random() * 0.12), k: big * (i ? 0.5 + Math.random() * 0.6 : 1) });
    const az = Math.random() * Math.PI * 2;
    W.flashDir.value.set(Math.cos(az), 0.25 + Math.random() * 0.35, Math.sin(az)).normalize();
    const dist = Math.random();
    for (const f of thunderListeners) f(dist);
  }
  let fl = 0;
  for (let i = pulses.length - 1; i >= 0; i--) {
    const t = clock - pulses[i].at;
    if (t < 0) continue;
    if (t > 0.6) {
      pulses.splice(i, 1);
      continue;
    }
    fl += pulses[i].k * Math.exp(-t * 14) * (t < 0.02 ? t / 0.02 : 1);
  }
  W.flash.value = fl;
}

/** màu sương xa hiện tại (mats.ts đọc mỗi khung hình) */
export const HAZE_TARGET = HAZE.clone();
