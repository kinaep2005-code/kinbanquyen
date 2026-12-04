/**
 * Âm thanh hiệu ứng, tự tổng hợp bằng Web Audio (không dùng file âm thanh nào, không dính bản quyền).
 * Trình duyệt chỉ cho phát tiếng sau lần bấm chuột đầu tiên, nên hover trước đó sẽ im lặng.
 */
import { load, save } from "./storage";

const settings = {
  enabled: load<boolean>("cockpit.sfx", true),
  volume: load<number>("cockpit.sfxVol", 0.7),
};

let ctx: AudioContext | null = null;
let master: GainNode;
let noise: AudioBuffer;
let lastTick = 0;

function ac(): AudioContext | null {
  if (!settings.enabled) return null;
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
  return ctx;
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
  if (ctx && master) master.gain.value = settings.volume;
}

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
   * Khởi động xe: đề máy (rè rè) → nổ máy → rồ ga → nổ pô → nổ không tải rồi nhỏ dần. Dài ~2,8 giây.
   * Trả về thời gian (ms) của âm thanh để người gọi biết khi nào xong.
   */
  engine(): number {
    const c = ac();
    if (!c) return 0;
    window.dispatchEvent(new CustomEvent("cockpit-duck", { detail: 3000 }));
    const t0 = c.currentTime + 0.03;

    // 1) đề máy: tiếng mô-tơ đề + nhịp nén máy
    const starter = c.createOscillator();
    starter.type = "sawtooth";
    starter.frequency.setValueAtTime(150, t0);
    starter.frequency.linearRampToValueAtTime(205, t0 + 0.7);
    const sLp = c.createBiquadFilter();
    sLp.type = "lowpass";
    sLp.frequency.value = 900;
    const sG = c.createGain();
    sG.gain.setValueAtTime(0.0001, t0);
    sG.gain.exponentialRampToValueAtTime(0.06, t0 + 0.05);
    sG.gain.setValueAtTime(0.06, t0 + 0.66);
    sG.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.8);
    starter.connect(sLp).connect(sG).connect(master);
    starter.start(t0);
    starter.stop(t0 + 0.85);
    for (let i = 0; i < 7; i++) {
      const t = t0 + i * (0.105 - i * 0.004);
      tone(c, "square", 78, 60, t, 0.07, 0.18);
      noiseBurst(c, t, 0.06, 0.11, "bandpass", 700, 500, 2);
    }

    // 2) nổ máy
    const t1 = t0 + 0.72;
    tone(c, "sine", 70, 34, t1, 0.4, 0.75);
    noiseBurst(c, t1, 0.3, 0.35, "lowpass", 700, 200);

    // 3) thân tiếng máy: nhiều dao động theo vòng tua, qua méo + lọc
    const body = c.createGain();
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.Q.value = 5;
    const drive = shaper(c, 2.6);
    const out = c.createGain();
    drive.connect(lp).connect(out).connect(master);

    // vòng tua (Hz nổ): nổ → rồ ga → hạ → không tải
    const rpm: [number, number][] = [[0, 34], [0.08, 46], [0.34, 128], [0.62, 96], [0.95, 52], [1.25, 38], [2.1, 36]];
    const mk = (type: OscillatorType, mult: number, gain: number) => {
      const o = c.createOscillator();
      o.type = type;
      rpm.forEach(([dt, f], i) => (i === 0 ? o.frequency.setValueAtTime(f * mult, t1 + dt) : o.frequency.exponentialRampToValueAtTime(f * mult, t1 + dt)));
      const g = c.createGain();
      g.gain.value = gain;
      o.connect(g).connect(body);
      o.start(t1);
      o.stop(t1 + 2.3);
      return o;
    };
    mk("sawtooth", 1, 0.5);
    mk("sawtooth", 0.5, 0.45);
    mk("square", 1.5, 0.12);
    // "brập brập": điều biên theo nửa nhịp nổ
    const am = c.createGain();
    am.gain.value = 0.55;
    const lfo = c.createOscillator();
    lfo.type = "square";
    rpm.forEach(([dt, f], i) => (i === 0 ? lfo.frequency.setValueAtTime(f / 2, t1 + dt) : lfo.frequency.exponentialRampToValueAtTime(f / 2, t1 + dt)));
    const lfoG = c.createGain();
    lfoG.gain.value = 0.45;
    lfo.connect(lfoG).connect(am.gain);
    body.connect(am).connect(drive);
    lfo.start(t1);
    lfo.stop(t1 + 2.3);

    lp.frequency.setValueAtTime(260, t1);
    lp.frequency.exponentialRampToValueAtTime(2400, t1 + 0.34);
    lp.frequency.exponentialRampToValueAtTime(900, t1 + 0.8);
    lp.frequency.exponentialRampToValueAtTime(420, t1 + 1.3);
    out.gain.setValueAtTime(0.0001, t1);
    out.gain.exponentialRampToValueAtTime(0.42, t1 + 0.06);
    out.gain.setValueAtTime(0.5, t1 + 0.34);
    out.gain.exponentialRampToValueAtTime(0.3, t1 + 1.1);
    out.gain.setValueAtTime(0.3, t1 + 1.6);
    out.gain.exponentialRampToValueAtTime(0.0001, t1 + 2.25);

    // tiếng gầm trầm của ống xả
    const rumble = c.createBufferSource();
    rumble.buffer = noise;
    rumble.loop = true;
    const rb = c.createBiquadFilter();
    rb.type = "bandpass";
    rb.Q.value = 3;
    rb.frequency.setValueAtTime(90, t1);
    rb.frequency.exponentialRampToValueAtTime(260, t1 + 0.34);
    rb.frequency.exponentialRampToValueAtTime(110, t1 + 1.2);
    const rg = c.createGain();
    rg.gain.setValueAtTime(0.0001, t1);
    rg.gain.exponentialRampToValueAtTime(0.5, t1 + 0.1);
    rg.gain.exponentialRampToValueAtTime(0.25, t1 + 1.2);
    rg.gain.exponentialRampToValueAtTime(0.0001, t1 + 2.2);
    rumble.connect(rb).connect(rg).connect(master);
    rumble.start(t1);
    rumble.stop(t1 + 2.3);

    // 4) nổ pô khi nhả ga
    for (const dt of [0.66, 0.74, 0.8, 0.93, 1.02]) {
      const t = t1 + dt + Math.random() * 0.03;
      noiseBurst(c, t, 0.035, 0.32 + Math.random() * 0.2, "bandpass", 1300 + Math.random() * 900, 700, 0.8);
      tone(c, "sine", 110, 60, t, 0.05, 0.25);
    }
    return Math.round((t1 + 2.3 - c.currentTime) * 1000);
  },
};
