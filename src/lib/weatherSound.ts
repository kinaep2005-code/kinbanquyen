/**
 * Tiếng ngoài vườn, nghe như từ trong gara kính:
 *  - mưa rào lọc trầm sau kính, hạt mưa lộp độp trên kính, gió lùa, sấm (gần thì có tiếng "rắc", xa chỉ ì ầm,
 *    đến trễ theo khoảng cách);
 *  - ban ngày nắng: chim hót (nhiều kiểu: ríu rít, líu lo, huýt hai nốt, rúc trill) từ nhiều hướng, ve sầu
 *    râm ran từng đợt khi nắng gắt;
 *  - ban đêm: dế kêu, thỉnh thoảng cú gù; sau mưa ếch nhái ộp oạp;
 *  - lúc nào cũng có tiếng nước chảy róc rách của thác tràn, vòi phun.
 * Chỉ kêu khi cảnh gara đang hiện: không còn khung hình nào gọi feed nữa thì tự nhỏ dần rồi im.
 */
import { audioOut } from "./sfx";
import { load, save } from "./storage";

let enabled = load<boolean>("cockpit.weatherSound", true);
export const getWeatherSound = () => enabled;
export function setWeatherSound(on: boolean) {
  enabled = on;
  save("cockpit.weatherSound", on);
}

export type Outside = { rain: number; wind: number; day: number; cloud: number; wet: number; fog: number };

type Bed = {
  c: AudioContext;
  bus: GainNode; // tất cả tiếng ngoài trời
  life: GainNode; // chim, côn trùng (qua kính lọc nhẹ)
  rain: GainNode;
  wind: GainNode;
  windF: BiquadFilterNode;
  water: GainNode;
  cicada: GainNode;
  noise: AudioBuffer;
};
let bed: Bed | null = null;
let lastFeed = 0;
let st: Outside = { rain: 0, wind: 0, day: 0, cloud: 0, wet: 0, fog: 0 };
let timer: number | null = null;
let clickAt = 0;
const next = { bird: 0, cricket: 0, frog: 0, owl: 0, cicadaSwell: 0 };
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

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
    s.start(0, Math.random() * 1.5);
    return s;
  };
  const filt = (type: BiquadFilterType, f: number, q = 0.7) => {
    const b = c.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  };
  const gain = (v = 0) => {
    const g = c.createGain();
    g.gain.value = v;
    return g;
  };
  // tiếng sống ngoài vườn nghe qua kính: cắt bớt tần số cao
  const life = gain(1);
  life.connect(filt("lowpass", 7500, 0.5)).connect(bus);
  // mưa rào: tiếng ồn lọc trầm (sau kính) + lớp xè xè nhẹ phía trên
  const rain = gain();
  src(0.9).connect(filt("lowpass", 1100, 0.4)).connect(rain);
  src(1.1).connect(filt("bandpass", 3800, 0.6)).connect(gain(0.12)).connect(rain);
  rain.connect(bus);
  // gió: ồn trầm, lọc thay đổi chậm thành từng cơn
  const wind = gain();
  const windF = filt("bandpass", 320, 1.2);
  src(0.5).connect(windF).connect(wind).connect(bus);
  // nước chảy: thác tràn ào nhẹ + róc rách (dải giữa dao động chậm)
  const water = gain();
  src(0.7).connect(filt("bandpass", 700, 0.5)).connect(water);
  const bub = filt("bandpass", 1600, 2.5);
  const lfo = c.createOscillator();
  lfo.frequency.value = 0.35;
  const lfoG = gain(500);
  lfo.connect(lfoG).connect(bub.frequency);
  lfo.start();
  src(1.3).connect(bub).connect(gain(0.6)).connect(water);
  water.connect(bus);
  // ve sầu: tiếng xè cao, rung nhanh ~90 lần/giây
  const cicada = gain();
  const am = gain(0);
  const amOsc = c.createOscillator();
  amOsc.frequency.value = 92;
  const amDepth = gain(0.5);
  amOsc.connect(amDepth).connect(am.gain);
  amOsc.start();
  src(1.0).connect(filt("bandpass", 5600, 6)).connect(am).connect(cicada);
  am.gain.value = 0.5;
  cicada.connect(life);
  bed = { c, bus, life, rain, wind, windF, water, cicada, noise };
  return bed;
}

/** một nốt: sóng đơn, quét tần số f0 → f1, bao biên nhanh; có thể rung (vib Hz, độ sâu vd Hz) */
function note(b: Bed, t: number, f0: number, f1: number, dur: number, k: number, pan: number, type: OscillatorType = "sine", vib = 0, vd = 0) {
  const o = b.c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  if (vib > 0) {
    const l = b.c.createOscillator();
    l.frequency.value = vib;
    const lg = b.c.createGain();
    lg.gain.value = vd;
    l.connect(lg).connect(o.frequency);
    l.start(t);
    l.stop(t + dur + 0.02);
  }
  const g = b.c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(k, t + Math.min(0.012, dur * 0.25));
  g.gain.setValueAtTime(k, t + dur * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const p = b.c.createStereoPanner();
  p.pan.value = pan;
  o.connect(g).connect(p).connect(b.life);
  o.start(t);
  o.stop(t + dur + 0.02);
}

/** chim hót: chọn ngẫu nhiên một kiểu tiếng */
function bird(b: Bed, t: number) {
  const pan = rnd(-0.85, 0.85);
  const k = rnd(0.012, 0.035);
  const kind = Math.floor(Math.random() * 5);
  if (kind === 0) {
    // ríu rít: chuỗi nốt ngắn quét lên
    const n = 3 + Math.floor(Math.random() * 5), f = rnd(3200, 5200), gap = rnd(0.07, 0.13);
    for (let i = 0; i < n; i++) note(b, t + i * gap, f * rnd(0.92, 1.05), f * rnd(1.25, 1.5), rnd(0.04, 0.07), k, pan);
  } else if (kind === 1) {
    // líu lo: một hơi dài, tần số rung nhanh
    note(b, t, rnd(2800, 3600), rnd(3000, 4200), rnd(0.5, 1.1), k * 0.8, pan, "sine", rnd(24, 38), rnd(350, 700));
  } else if (kind === 2) {
    // huýt hai nốt "tuýt – tuy": lên rồi xuống
    const f = rnd(2000, 2800);
    note(b, t, f, f * 1.28, 0.22, k, pan);
    note(b, t + 0.3, f * 1.1, f * 0.82, 0.26, k * 0.9, pan);
    if (Math.random() < 0.5) note(b, t + 0.62, f, f * 1.28, 0.22, k * 0.8, pan);
  } else if (kind === 3) {
    // rúc trill: hàng loạt nốt cực ngắn đều nhau
    const f = rnd(4000, 5500), n = 12 + Math.floor(Math.random() * 14), r = rnd(14, 22);
    for (let i = 0; i < n; i++) note(b, t + i / r, f, f * 0.85, 0.03, k * (0.6 + 0.4 * Math.sin((i / n) * Math.PI)), pan);
  } else {
    // chim xa gọi nhau: ba nốt xuống dần, nhỏ
    const f = rnd(2400, 3400);
    for (let i = 0; i < 3; i++) note(b, t + i * 0.18, f * (1 - i * 0.08), f * (0.94 - i * 0.08), 0.12, k * 0.55, pan * 0.5);
  }
}

/** dế: chuỗi 3–4 xung ngắn ở ~4,3 kHz */
function cricket(b: Bed, t: number, f: number, pan: number, k: number) {
  const n = 3 + (Math.random() < 0.4 ? 1 : 0);
  for (let i = 0; i < n; i++) note(b, t + i * 0.034, f, f * 0.995, 0.022, k, pan);
}

/** ếch: tiếng ộp trầm (xung dồn dập trên sóng răng cưa qua lọc) */
function frog(b: Bed, t: number) {
  const pan = rnd(-0.7, 0.7), f = rnd(260, 520), n = 6 + Math.floor(Math.random() * 8), r = rnd(22, 34);
  const k = rnd(0.02, 0.05);
  for (let i = 0; i < n; i++) note(b, t + i / r, f, f * 0.9, 0.028, k, pan, "sawtooth");
  if (Math.random() < 0.5) for (let i = 0; i < n; i++) note(b, t + 0.45 + i / r, f * 1.06, f * 0.95, 0.028, k * 0.8, pan, "sawtooth");
}

/** cú gù: "hù… hù-hù" */
function owl(b: Bed, t: number) {
  const pan = rnd(-0.6, 0.6), f = rnd(360, 420), k = 0.05;
  note(b, t, f, f * 0.92, 0.55, k, pan, "sine", 5, 6);
  note(b, t + 0.9, f * 1.02, f * 0.94, 0.22, k * 0.8, pan);
  note(b, t + 1.2, f, f * 0.9, 0.4, k * 0.9, pan, "sine", 5, 6);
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

const crickets = [0, 1, 2].map(() => ({ f: rnd(4100, 4700), pan: rnd(-0.8, 0.8), k: rnd(0.008, 0.02), period: rnd(0.45, 0.8), at: 0 }));

function loop() {
  const b = bed;
  if (!b) return;
  const now = b.c.currentTime;
  const alive = enabled && performance.now() - lastFeed < 600 && audioOut() !== null;
  const { rain: r, wind: w, day, cloud, wet, fog } = st;
  b.bus.gain.setTargetAtTime(alive ? 1 : 0, now, alive ? 0.6 : 0.35);
  b.rain.gain.setTargetAtTime(Math.pow(r, 0.8) * 0.2, now, 0.8);
  b.wind.gain.setTargetAtTime(w * w * 0.09, now, 1.2);
  b.windF.frequency.setTargetAtTime(220 + 260 * (0.5 + 0.5 * Math.sin(now * 0.31) * Math.sin(now * 0.13 + 1)), now, 0.8);
  b.water.gain.setTargetAtTime(0.03 * (1 - r * 0.6), now, 1);
  // ve sầu: nắng gắt mới kêu, kêu thành từng đợt dài
  const sunny = day * (1 - cloud) * (1 - r);
  if (now > next.cicadaSwell) next.cicadaSwell = now + rnd(8, 22);
  const swell = 0.5 + 0.5 * Math.sin(now * 0.21) * Math.sin(now * 0.077 + 2);
  b.cicada.gain.setTargetAtTime(sunny > 0.4 ? 0.018 * sunny * swell : 0, now, 1.5);

  if (alive) {
    const ahead = now + 0.2;
    // chim: ban ngày, tạnh mưa; trời nắng hót nhiều hơn
    const birdRate = day * (1 - Math.min(1, r * 3)) * (0.35 + 0.65 * (1 - cloud)) * (1 - fog * 0.5);
    if (birdRate > 0.05) {
      if (next.bird < now) next.bird = now + rnd(0.3, 2);
      while (next.bird < ahead) {
        bird(b, next.bird);
        next.bird += rnd(0.6, 3.2) / birdRate;
      }
    }
    // dế: đêm không mưa
    const night = 1 - day;
    const crk = night * (1 - Math.min(1, r * 2.5)) * (1 - w * 0.5);
    if (crk > 0.1) {
      for (const k of crickets) {
        if (k.at < now) k.at = now + rnd(0, 1);
        while (k.at < ahead) {
          cricket(b, k.at, k.f, k.pan, k.k * crk);
          k.at += k.period * rnd(0.9, 1.15) + (Math.random() < 0.08 ? rnd(1, 4) : 0);
        }
      }
    }
    // ếch nhái: đêm, đất còn ướt, mưa đã nhỏ
    const frg = night * Math.min(1, wet * 1.6) * (1 - Math.min(1, r * 1.5));
    if (frg > 0.15) {
      if (next.frog < now) next.frog = now + rnd(0.5, 3);
      while (next.frog < ahead) {
        frog(b, next.frog);
        next.frog += rnd(1.2, 5) / frg;
      }
    }
    // cú: đêm quang, hiếm
    if (night > 0.7 && r < 0.05 && cloud < 0.7) {
      if (next.owl < now) next.owl = now + rnd(15, 50);
      if (next.owl < ahead) {
        owl(b, next.owl);
        next.owl += rnd(35, 110);
      }
    }
  }
  // hạt mưa lộp độp trên kính, lên lịch trước 150 ms
  if (r > 0.02) {
    const rate = 6 + r * 70;
    clickAt = Math.max(clickAt, now);
    while (clickAt < now + 0.15) {
      clickAt += -Math.log(1 - Math.random()) / rate;
      click(b, clickAt, 0.05 + r * 0.06);
    }
  }
  if (!alive && b.bus.gain.value < 0.002 && timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

/** gọi mỗi khung hình khi cảnh vườn đang hiện */
export function feedWeatherSound(s: Outside) {
  lastFeed = performance.now();
  st = s;
  if (!enabled) return;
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
