/**
 * Âm thanh hiệu ứng, tự tổng hợp bằng Web Audio. Riêng tiếng pô là đoạn thu thật (public/sounds: BMW M4, BMW, Audi R8, Porsche 911):
 * nổ máy khi bấm CHƠI (đổi được trong Cài đặt), rồ ga khi bấm vào xe.
 * Trình duyệt chỉ cho phát tiếng sau lần bấm chuột đầu tiên, nên hover trước đó sẽ im lặng.
 */
import { load, save } from "./storage";
import { toUrl } from "../library/covers";
import { isAppHidden, onAppHidden } from "./appHidden";

export type EngineSound = "m4" | "synth" | "file";
export const ENGINE_SOUNDS: { id: EngineSound; label: string }[] = [
  { id: "m4", label: "BMW M4 · nổ máy" },
  { id: "synth", label: "Tự tạo bằng code" },
  { id: "file", label: "File riêng của bạn" },
];
const M4_START = "/sounds/m4-no-may.mp3"; // bấm CHƠI
const M4_REV = "/sounds/m4-ro-ga.mp3"; // bấm vào xe (zoom)

/**
 * Tiếng thu thật có sẵn theo mẫu xe, nhận ra từ tên / đường dẫn mẫu xe trong gara.
 * BMW đứng trước vì tên "BMW M4 GT3" cũng có chữ GT3.
 */
export const BUILTIN: { id: string; test: RegExp; label: string; start: string; rev: string }[] = [
  { id: "bmw", test: /bmw|m[2-8]/i, label: "BMW", start: "/sounds/bmw-no-may.mp3", rev: "/sounds/bmw-ro-ga.mp3" },
  { id: "r8", test: /audi|r8/i, label: "Audi R8", start: "/sounds/r8-no-may.mp3", rev: "/sounds/r8-ro-ga.mp3" },
  { id: "911", test: /porsche|911|gt3|718|cayman|boxster/i, label: "Porsche 911", start: "/sounds/911-no-may.mp3", rev: "/sounds/911-ro-ga.mp3" },
];
type SoundCar = { name: string; path: string; startSound?: string; revSound?: string; builtin?: string };
/** Bộ tiếng có sẵn tự nhận theo tên xe (khi chưa chọn tay). */
export function guessBuiltin(car: SoundCar) {
  const s = `${car.name} ${car.path.split(/[\\/]/).pop() ?? ""}`.replace(/[_\-.]+/g, " ");
  return BUILTIN.find((b) => b.test.test(s)) ?? null;
}
/** Bộ tiếng có sẵn của xe: chọn tay ở ô Bộ tiếng trong Đổi xe, hoặc tự nhận theo tên. */
export function builtinSound(car: SoundCar) {
  if (car.builtin === "none") return null;
  return BUILTIN.find((b) => b.id === car.builtin) ?? guessBuiltin(car);
}
/**
 * Tiếng của một xe: file riêng người dùng chọn > bộ tiếng có sẵn của xe > null (dùng tiếng chung trong Cài đặt).
 * Bộ tiếng của xe luôn được ưu tiên hơn tiếng chung, kể cả khi Cài đặt đang chọn file riêng / tự tạo.
 */
export function carSound(car: SoundCar | null | undefined, kind: "start" | "rev"): string | null {
  if (!car) return null;
  const own = kind === "start" ? car.startSound : car.revSound;
  if (own) return own;
  const b = builtinSound(car);
  return b ? (kind === "start" ? b.start : b.rev) : null;
}

const storedEngine = load<string>("cockpit.engineSound", "m4");
const settings = {
  enabled: load<boolean>("cockpit.sfx", true),
  volume: load<number>("cockpit.sfxVol", 0.7),
  /** tiếng khi bấm CHƠI: tiếng M4 thu thật, tiếng tự tạo bằng code, hoặc file riêng */
  engineSound: (ENGINE_SOUNDS.some((e) => e.id === storedEngine) ? storedEngine : "m4") as EngineSound,
  /** file tiếng nổ máy riêng (đã chép vào AppData/sounds) */
  engineFile: load<string | null>("cockpit.engineFile", null),
};

/** đường dẫn file của tiếng nổ máy đang chọn; null = tiếng tự tạo */
function enginePath(): string | null {
  if (settings.engineSound === "file") return settings.engineFile;
  return settings.engineSound === "m4" ? M4_START : null;
}

/** File âm thanh: giải mã một lần, giữ trong bộ nhớ. */
const clips = new Map<string, AudioBuffer>();
const loading = new Set<string>();
function loadClip(c: AudioContext, path: string | null) {
  if (!path || clips.has(path) || loading.has(path)) return;
  loading.add(path);
  fetch(toUrl(path))
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
    .then((data) => c.decodeAudioData(data))
    .then((buf) => void clips.set(path, buf))
    .catch((e) => console.warn("Không nạp được file âm thanh", path, e))
    .finally(() => loading.delete(path));
}

let ctx: AudioContext | null = null;
let master: GainNode;
let noise: AudioBuffer;
let lastTick = 0;

// ẩn xuống khay: dừng hẳn bộ phát tiếng hiệu ứng (mọi tiếng đang kêu im ngay), hiện lại thì chạy tiếp
onAppHidden((h) => {
  if (!ctx) return;
  if (h) ctx.suspend().catch(() => {});
  else if (settings.enabled) ctx.resume().catch(() => {});
});

function ac(): AudioContext | null {
  if (!settings.enabled || isAppHidden()) return null;
  if (!ctx) {
    try {
      ctx = new AudioContext();
    } catch {
      return null;
    }
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    master = ctx.createGain();
    master.connect(comp).connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  master.gain.value = settings.volume;
  loadClip(ctx, enginePath());
  loadClip(ctx, M4_REV);
  return ctx;
}

/** Ngõ ra âm thanh dùng chung (cho tiếng mưa, sấm ngoài vườn); null khi đang tắt âm thanh hiệu ứng. */
export function audioOut(): { c: AudioContext; out: AudioNode; noise: AudioBuffer } | null {
  if (!settings.enabled || !ctx || isAppHidden()) return null;
  const c = ac();
  return c ? { c, out: master, noise } : null;
}

/** Gọi khi người dùng bấm chuột lần đầu để "mở khóa" âm thanh. */
export function unlockAudio() {
  ac();
}

export function getSfxSettings() {
  return { ...settings };
}

export function setSfxSettings(next: Partial<typeof settings>) {
  Object.assign(settings, next);
  save("cockpit.sfx", settings.enabled);
  save("cockpit.sfxVol", settings.volume);
  save("cockpit.engineSound", settings.engineSound);
  save("cockpit.engineFile", settings.engineFile);
  if (ctx) loadClip(ctx, enginePath());
  if (ctx && master) master.gain.value = settings.volume;
}

/**
 * Phát một file âm thanh (tối đa 8 giây, mờ dần ở cuối), hạ nhỏ nhạc trong lúc phát. Chưa giải mã xong
 * (vừa mở app) thì phát thẳng bằng thẻ audio. Trả về thời gian (ms) và hàm dừng.
 */
function playClip(c: AudioContext, path: string, guess: number): { ms: number; stop: () => void } {
  const buf = clips.get(path);
  if (!buf) {
    loadClip(c, path);
    const a = new Audio(toUrl(path));
    a.volume = Math.min(1, settings.volume);
    a.play().catch(() => {});
    window.dispatchEvent(new CustomEvent("cockpit-duck", { detail: guess + 300 }));
    return { ms: guess, stop: () => a.pause() };
  }
  const dur = Math.min(buf.duration, 8);
  window.dispatchEvent(new CustomEvent("cockpit-duck", { detail: dur * 1000 + 300 }));
  const t = c.currentTime + 0.02;
  const src = c.createBufferSource();
  src.buffer = buf;
  const g = c.createGain();
  g.gain.setValueAtTime(1, t);
  g.gain.setValueAtTime(1, t + Math.max(0, dur - 0.35));
  g.gain.linearRampToValueAtTime(0, t + dur);
  src.connect(g).connect(master);
  src.start(t);
  src.stop(t + dur + 0.05);
  return {
    ms: dur * 1000,
    stop: () => {
      const n = c.currentTime;
      g.gain.cancelScheduledValues(n);
      g.gain.setValueAtTime(g.gain.value, n);
      g.gain.linearRampToValueAtTime(0, n + 0.12);
      src.stop(n + 0.15);
    },
  };
}
let revPlaying: { stop: () => void } | null = null;

/* ---------- khối dựng ---------- */

function env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

function tone(c: AudioContext, type: OscillatorType, f0: number, f1: number, t: number, dur: number, peak: number, out: AudioNode = master) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, peak, Math.min(0.01, dur / 4), dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function noiseBurst(c: AudioContext, t: number, dur: number, peak: number, filter: BiquadFilterType, f0: number, f1 = f0, q = 1, out: AudioNode = master) {
  const s = c.createBufferSource();
  s.buffer = noise;
  s.loop = true;
  const bq = c.createBiquadFilter();
  bq.type = filter;
  bq.Q.value = q;
  bq.frequency.setValueAtTime(f0, t);
  bq.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = c.createGain();
  env(g, t, peak, Math.min(0.015, dur / 3), dur);
  s.connect(bq).connect(g).connect(out);
  s.start(t, Math.random() * 1.5);
  s.stop(t + dur + 0.05);
}

/** Méo kiểu bão hòa cho tiếng máy dày, gắt hơn. */
function shaper(c: AudioContext, drive: number) {
  const ws = c.createWaveShaper();
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * drive);
  }
  ws.curve = curve;
  ws.oversample = "2x";
  return ws;
}

/* ---------- hiệu ứng ---------- */

export const sfx = {
  /** Rê chuột qua xe */
  tick() {
    const c = ac();
    if (!c) return;
    const now = performance.now();
    if (now - lastTick < 50) return;
    lastTick = now;
    tone(c, "sine", 2400, 2000, c.currentTime, 0.03, 0.035);
  },

  /** Bấm nút */
  click() {
    const c = ac();
    if (!c) return;
    const t = c.currentTime;
    tone(c, "triangle", 950, 480, t, 0.05, 0.09);
    noiseBurst(c, t, 0.02, 0.03, "highpass", 3000);
  },

  /** Gió lùa khi camera bay từ trên mây xuống gara (màn khởi đầu) */
  flight(sec: number) {
    const c = ac();
    if (!c) return;
    const t = c.currentTime;
    const s = c.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    const bq = c.createBiquadFilter();
    bq.type = "bandpass";
    bq.Q.value = 0.7;
    bq.frequency.setValueAtTime(260, t);
    bq.frequency.linearRampToValueAtTime(900, t + sec * 0.5);
    bq.frequency.linearRampToValueAtTime(300, t + sec);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.09, t + sec * 0.45);
    g.gain.linearRampToValueAtTime(0.0001, t + sec);
    s.connect(bq).connect(g).connect(master);
    s.start(t, Math.random() * 1.5);
    s.stop(t + sec + 0.1);
  },

  /** Đổi xe trên vòng trưng bày */
  whoosh() {
    const c = ac();
    if (!c) return;
    noiseBurst(c, c.currentTime, 0.22, 0.09, "bandpass", 380, 1700, 1.4);
  },

  /** Mở bảng / hộp thoại */
  open() {
    const c = ac();
    if (!c) return;
    const t = c.currentTime;
    tone(c, "sine", 520, 780, t, 0.12, 0.06);
    tone(c, "sine", 780, 1040, t + 0.06, 0.12, 0.04);
  },

  /** Thêm thành công */
  chime() {
    const c = ac();
    if (!c) return;
    const t = c.currentTime;
    tone(c, "sine", 880, 880, t, 0.28, 0.08);
    tone(c, "triangle", 1320, 1320, t + 0.09, 0.32, 0.06);
  },

  /** Xóa */
  thud() {
    const c = ac();
    if (!c) return;
    const t = c.currentTime;
    tone(c, "sine", 140, 55, t, 0.22, 0.22);
    noiseBurst(c, t, 0.08, 0.05, "lowpass", 600);
  },

  /** Lỗi */
  error() {
    const c = ac();
    if (!c) return;
    const t = c.currentTime;
    tone(c, "square", 240, 230, t, 0.08, 0.04);
    tone(c, "square", 180, 170, t + 0.11, 0.12, 0.04);
  },

  /**
   * Khởi động kiểu BMW M4 (máy 6 xi-lanh thẳng hàng, turbo kép): đề nhanh → nổ máy, vọt vòng tua →
   * hạ về ~1.100 vòng → rồ ga một phát (turbo hú) → nhả ga: van xả turbo "pssh" + nổ pô lách tách →
   * nổ không tải êm. Dài ~3,3 giây. Trả về thời gian (ms) để người gọi biết khi nào xong.
   */
  /** Intro: cửa cuốn gara kéo lên (mô-tơ ù + nan cửa lạch cạch + cú dừng ở cuối), dài `sec` giây. */
  door(sec: number) {
    const c = ac();
    if (!c) return;
    const t0 = c.currentTime + 0.02;
    // mô-tơ cửa cuốn
    const m = c.createOscillator();
    m.type = "sawtooth";
    m.frequency.setValueAtTime(48, t0);
    m.frequency.linearRampToValueAtTime(62, t0 + sec);
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 320;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.09, t0 + 0.15);
    g.gain.setValueAtTime(0.09, t0 + sec - 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + sec + 0.15);
    m.connect(lp).connect(g).connect(master);
    m.start(t0);
    m.stop(t0 + sec + 0.2);
    // nan cửa va nhau
    const n = Math.floor(sec / 0.05);
    for (let i = 0; i < n; i++) {
      const t = t0 + i * 0.05 + Math.random() * 0.018;
      const f = 1800 + Math.random() * 2200;
      noiseBurst(c, t, 0.025, 0.035 + Math.random() * 0.03, "bandpass", f, f * 0.8, 4);
      if (i % 3 === 0) tone(c, "triangle", 900 + Math.random() * 500, 700, t, 0.03, 0.012);
    }
    // cửa chạm đỉnh
    tone(c, "sine", 95, 45, t0 + sec, 0.25, 0.22);
    noiseBurst(c, t0 + sec, 0.12, 0.12, "lowpass", 1400, 300);
  },

  /** Intro: một dãy đèn trần bật lên (cầu dao đóng "cạch" + tiếng ù của đèn). */
  clunk(i = 0) {
    const c = ac();
    if (!c) return;
    const t = c.currentTime + 0.01;
    noiseBurst(c, t, 0.018, 0.16, "highpass", 2500);
    tone(c, "sine", 140 - i * 12, 55, t, 0.22, 0.32);
    noiseBurst(c, t + 0.005, 0.09, 0.12, "lowpass", 900, 200);
    tone(c, "sine", 100, 100, t + 0.04, 0.5, 0.012);
  },

  /** Rồ ga (tiếng pô M4 thu thật) khi bấm vào xe để zoom. Bấm liên tục thì ngắt tiếng cũ. */
  rev(carSound?: string | null) {
    const c = ac();
    if (!c) return;
    revPlaying?.stop();
    revPlaying = playClip(c, carSound || M4_REV, 3200);
  },
  /** Nổ máy khi bấm CHƠI. carSound: tiếng riêng của xe (nếu có), không thì tiếng chung trong Cài đặt. */
  engine(carSound?: string | null): number {
    const c = ac();
    if (!c) return 0;
    const path = carSound || enginePath();
    revPlaying?.stop();
    revPlaying = null;
    if (path) return playClip(c, path, 3800).ms;
    window.dispatchEvent(new CustomEvent("cockpit-duck", { detail: 3600 }));
    const t0 = c.currentTime + 0.03;
    const at = (o: AudioParam, pts: [number, number][], base: number) =>
      pts.forEach(([dt, v], i) => (i === 0 ? o.setValueAtTime(v, base + dt) : o.exponentialRampToValueAtTime(v, base + dt)));

    // 1) đề: mô-tơ đề BMW quay nhanh, 4 nhịp nén
    const starter = c.createOscillator();
    starter.type = "sawtooth";
    at(starter.frequency, [[0, 210], [0.42, 270]], t0);
    const sLp = c.createBiquadFilter();
    sLp.type = "lowpass";
    sLp.frequency.value = 1400;
    const sG = c.createGain();
    at(sG.gain, [[0, 0.0001], [0.03, 0.05], [0.4, 0.05], [0.5, 0.0001]], t0);
    starter.connect(sLp).connect(sG).connect(master);
    starter.start(t0);
    starter.stop(t0 + 0.55);
    for (let i = 0; i < 4; i++) {
      const t = t0 + 0.04 + i * 0.1;
      tone(c, "square", 95, 70, t, 0.06, 0.16);
      noiseBurst(c, t, 0.05, 0.1, "bandpass", 900, 600, 2);
    }

    // 2) nổ máy
    const t1 = t0 + 0.46;
    tone(c, "sine", 90, 40, t1, 0.3, 0.6);
    noiseBurst(c, t1, 0.22, 0.3, "lowpass", 1200, 250);

    // vòng tua (rpm) và độ mở ga theo thời gian
    const RPM: [number, number][] = [[0, 650], [0.13, 2700], [0.5, 1500], [0.85, 1100], [1.05, 1100], [1.32, 5600], [1.46, 5400], [1.85, 1700], [2.3, 900], [3.0, 800]];
    const LOAD: [number, number][] = [[0, 0.05], [0.06, 0.6], [0.5, 0.32], [1.05, 0.28], [1.2, 0.62], [1.46, 0.62], [1.52, 0.2], [2.3, 0.24], [2.75, 0.2], [3.1, 0.0001]];
    const CUT: [number, number][] = [[0, 500], [0.13, 3200], [0.6, 1100], [1.05, 900], [1.32, 5200], [1.48, 4200], [1.7, 1500], [2.4, 750]];
    const FIRE = 1 / 20; // 6 máy, 4 kỳ: tần số nổ = rpm × 3 / 60
    const fire = (mult: number): [number, number][] => RPM.map(([dt, r]) => [dt, r * FIRE * mult]);

    // 3) thân tiếng máy: các bậc nổ chính + rít khàn, qua méo và lọc theo ga
    const sum = c.createGain();
    const am = c.createGain();
    am.gain.value = 0.7;
    const drive = shaper(c, 3.2);
    const body = c.createBiquadFilter();
    body.type = "peaking";
    body.frequency.value = 170;
    body.gain.value = 7;
    body.Q.value = 0.9;
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.Q.value = 3;
    at(lp.frequency, CUT, t1);
    const out = c.createGain();
    at(out.gain, LOAD, t1);
    sum.connect(am).connect(drive).connect(body).connect(lp).connect(out).connect(master);
    const end = t1 + 3.15;
    const osc = (type: OscillatorType, mult: number, gain: number) => {
      const o = c.createOscillator();
      o.type = type;
      at(o.frequency, fire(mult), t1);
      const g = c.createGain();
      g.gain.value = gain;
      o.connect(g).connect(sum);
      o.start(t1);
      o.stop(end);
    };
    osc("sawtooth", 1, 0.42); // bậc nổ chính
    osc("sawtooth", 2, 0.16); // rít khàn đặc trưng máy 6 thẳng hàng
    osc("square", 0.5, 0.1); // chút "ục" của ống xả
    osc("sine", 3, 0.07); // tiếng kim loại
    // điều biên theo nửa nhịp nổ cho tiếng máy có hạt, không đều tăm tắp
    const lfo = c.createOscillator();
    lfo.type = "triangle";
    at(lfo.frequency, fire(0.5), t1);
    const lfoG = c.createGain();
    lfoG.gain.value = 0.3;
    lfo.connect(lfoG).connect(am.gain);
    lfo.start(t1);
    lfo.stop(end);

    // tiếng gió rít trong ống xả, cao dần theo vòng tua
    const rasp = c.createBufferSource();
    rasp.buffer = noise;
    rasp.loop = true;
    const rb = c.createBiquadFilter();
    rb.type = "bandpass";
    rb.Q.value = 1.6;
    at(rb.frequency, fire(4), t1);
    const rg = c.createGain();
    at(rg.gain, LOAD.map(([dt, v]) => [dt, Math.max(0.0001, v * 0.35)]), t1);
    rasp.connect(rb).connect(rg).connect(master);
    rasp.start(t1);
    rasp.stop(end);

    // 4) turbo hú khi rồ ga
    const tb = c.createOscillator();
    tb.type = "sine";
    at(tb.frequency, [[1.1, 1800], [1.46, 6200], [1.6, 3000]], t1);
    const tg = c.createGain();
    at(tg.gain, [[0, 0.0001], [1.15, 0.0001], [1.44, 0.03], [1.5, 0.0001]], t1);
    tb.connect(tg).connect(master);
    tb.start(t1);
    tb.stop(t1 + 1.7);

    // 5) nhả ga: van xả turbo "pssh" + nổ pô lách tách
    noiseBurst(c, t1 + 1.48, 0.38, 0.14, "highpass", 5200, 1800, 0.7);
    const pops = [1.52, 1.58, 1.63, 1.7, 1.74, 1.83, 1.9, 2.02, 2.15];
    for (const dt of pops) {
      const t = t1 + dt + Math.random() * 0.025;
      const strong = Math.random() < 0.4;
      noiseBurst(c, t, strong ? 0.045 : 0.022, strong ? 0.42 : 0.2 + Math.random() * 0.15, "bandpass", 1600 + Math.random() * 1600, 800, 0.9);
      if (strong) tone(c, "sine", 130, 55, t, 0.06, 0.32);
    }
    return Math.round((end - c.currentTime) * 1000);
  },
};
