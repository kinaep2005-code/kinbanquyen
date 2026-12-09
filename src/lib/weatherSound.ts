/**
 * Tiếng thời tiết ngoài vườn, nghe như từ trong gara kính: mưa rào bị kính lọc trầm, lộp độp hạt mưa đập
 * vào kính, gió lùa, sấm (tiếng nổ gần thì có tiếng "rắc", xa thì chỉ ì ầm, đến trễ theo khoảng cách).
 * Chỉ kêu khi cảnh gara đang hiện: không còn khung hình nào gọi feed() nữa thì tự nhỏ dần rồi im.
 */
import { audioOut } from "./sfx";
import { load, save } from "./storage";

let enabled = load<boolean>("cockpit.weatherSound", true);
export const getWeatherSound = () => enabled;
export function setWeatherSound(on: boolean) {
  enabled = on;
  save("cockpit.weatherSound", on);
}

type Bed = { c: AudioContext; bus: GainNode; rain: GainNode; wind: GainNode; windF: BiquadFilterNode; noise: AudioBuffer };
let bed: Bed | null = null;
let lastFeed = 0;
let level = { rain: 0, wind: 0 };
let timer: number | null = null;
let clickAt = 0;

function start(): Bed | null {
  if (bed) return bed;
  const o = audioOut();
  if (!o) return null;
  const { c, out, noise } = o;
  const bus = c.createGain();
  bus.gain.value = 0;
  bus.connect(out);
  const src = (rate = 1) => {
    const s = c.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    s.playbackRate.value = rate;
    s.loopStart = Math.random();
    s.start(0, Math.random() * 1.5);
    return s;
  };
  // mưa rào: tiếng ồn lọc trầm (sau kính) + lớp xè xè nhẹ phía trên
  const rain = c.createGain();
  rain.gain.value = 0;
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 1100;
  lp.Q.value = 0.4;
  const hiss = c.createBiquadFilter();
  hiss.type = "bandpass";
  hiss.frequency.value = 3800;
  hiss.Q.value = 0.6;
  const hissG = c.createGain();
  hissG.gain.value = 0.12;
  src(0.9).connect(lp).connect(rain);
  src(1.1).connect(hiss).connect(hissG).connect(rain);
  rain.connect(bus);
  // gió: ồn trầm, lọc thay đổi chậm thành từng cơn
  const wind = c.createGain();
  wind.gain.value = 0;
  const windF = c.createBiquadFilter();
  windF.type = "bandpass";
  windF.frequency.value = 320;
  windF.Q.value = 1.2;
  src(0.5).connect(windF).connect(wind).connect(bus);
  bed = { c, bus, rain, wind, windF, noise };
  return bed;
}

/** một hạt mưa đập vào kính: tiếng "tích" ngắn */
function click(b: Bed, t: number, k: number) {
  const s = b.c.createBufferSource();
  s.buffer = b.noise;
  const f = b.c.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = 1800 + Math.random() * 3500;
  f.Q.value = 3 + Math.random() * 4;
  const g = b.c.createGain();
  const dur = 0.012 + Math.random() * 0.03;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(k * (0.25 + Math.random() * 0.75), t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(b.bus);
  s.start(t, Math.random() * 1.8, dur + 0.01);
}

function loop() {
  const b = bed;
  if (!b) return;
  const now = b.c.currentTime;
  const alive = enabled && performance.now() - lastFeed < 600 && audioOut() !== null;
  const r = alive ? level.rain : 0;
  const w = alive ? level.wind : 0;
  b.bus.gain.setTargetAtTime(alive ? 1 : 0, now, alive ? 0.6 : 0.35);
  b.rain.gain.setTargetAtTime(Math.pow(r, 0.8) * 0.2, now, 0.8);
  b.wind.gain.setTargetAtTime(w * w * 0.09, now, 1.2);
  b.windF.frequency.setTargetAtTime(220 + 260 * (0.5 + 0.5 * Math.sin(now * 0.31) * Math.sin(now * 0.13 + 1)), now, 0.8);
  // hạt mưa lộp độp trên kính, lên lịch trước 150 ms
  if (r > 0.02) {
    const rate = 6 + r * 70;
    clickAt = Math.max(clickAt, now);
    while (clickAt < now + 0.15) {
      clickAt += (-Math.log(1 - Math.random()) / rate);
      click(b, clickAt, 0.05 + r * 0.06);
    }
  }
  if (!alive && b.bus.gain.value < 0.002 && timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

/** gọi mỗi khung hình khi cảnh vườn đang hiện */
export function feedWeatherSound(rain: number, wind: number) {
  lastFeed = performance.now();
  level = { rain, wind };
  if (!enabled || (rain < 0.01 && wind < 0.15 && timer === null)) return;
  if (!start()) return;
  if (timer === null) timer = window.setInterval(loop, 60);
}

/** tiếng sấm; dist 0 = sét đánh gần, 1 = rất xa */
export function thunder(dist: number) {
  if (!enabled || performance.now() - lastFeed > 600) return;
  const b = start();
  if (!b) return;
  if (timer === null) timer = window.setInterval(loop, 60);
  const { c } = b;
  const t0 = c.currentTime + 0.3 + dist * 5;
  const near = 1 - dist;
  const out = c.createGain();
  out.gain.value = 0.35 + near * 0.5;
  out.connect(b.bus);
  // tiếng rắc của sét gần
  if (near > 0.45) {
    const s = c.createBufferSource();
    s.buffer = b.noise;
    const hp = c.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 900;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(0.5 * near, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.45);
    s.connect(hp).connect(g).connect(out);
    s.start(t0, Math.random());
    s.stop(t0 + 0.5);
  }
  // ì ầm: tiếng ồn rất trầm, nhiều đợt dồn dập rồi lăn tăn tắt dần
  const len = 3.5 + Math.random() * 3.5 + dist * 2;
  const n = 96;
  const curve = new Float32Array(n);
  let swell = 0;
  for (let i = 0; i < n; i++) {
    const x = i / (n - 1);
    if (Math.random() < 0.09) swell = 0.5 + Math.random() * 0.5;
    swell *= 0.9;
    const attack = Math.min(1, x / (0.04 + dist * 0.12));
    curve[i] = Math.max(0.0001, attack * Math.pow(1 - x, 1.6) * (0.45 + swell));
  }
  curve[n - 1] = 0.0001;
  for (const [rate, f0, f1, k] of [[0.5, 160, 70, 1], [0.7, 420, 160, 0.35]] as const) {
    const s = c.createBufferSource();
    s.buffer = b.noise;
    s.loop = true;
    s.playbackRate.value = rate;
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(f0 * (0.6 + near * 0.6), t0);
    lp.frequency.exponentialRampToValueAtTime(f1, t0 + len);
    const g = c.createGain();
    g.gain.value = 0;
    g.gain.setValueCurveAtTime(Array.from(curve, (v) => v * k), t0, len);
    s.connect(lp).connect(g).connect(out);
    s.start(t0, Math.random() * 1.5);
    s.stop(t0 + len + 0.1);
  }
}
