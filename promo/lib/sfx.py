"""Dựng tiếng cho video từ frames.json (mốc thời gian ảo của từng khung → giây trong video):
gió lúc bay, tiếng "cạch" đèn bật, tiếng nổ máy / rồ ga thu thật có sẵn trong app (public/sounds).
Dùng: python3 sfx.py <frames.json> <ra.wav> [bộ tiếng: bmw | 911 | r8 | m4, mặc định bmw = xe ở bục giữa]"""
import json, os, subprocess, sys, wave
import numpy as np
SOUNDS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'sounds')
SR = 48000
J = json.load(open(sys.argv[1])); OUT = sys.argv[2]; CAR = sys.argv[3] if len(sys.argv) > 3 else 'bmw'
fr = J['frames']; N = len(fr); DUR = N / 60 + 0.25
vt = np.array([f['t'] for f in fr]); ot = np.arange(N) / 60
def at(v):  # virtual ms -> output seconds
    return float(np.interp(v, vt, ot))
rng = np.random.default_rng(7)
L = int(DUR * SR); mix = np.zeros((L, 2))
def add(sig, t, gain=1.0, pan=0.0):
    i = int(t * SR)
    if sig.ndim == 1: sig = np.stack([sig * (1 - max(0, pan)), sig * (1 + min(0, pan))], 1)
    n = min(len(sig), L - i)
    if n > 0 and i >= 0: mix[i:i + n] += sig[:n] * gain
def wav(name):  # giải mã mp3 của app thành mảng stereo 48 kHz
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(SOUNDS, name), '-f', 's16le', '-ac', '2', '-ar', str(SR), '-'],
                         check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.int16).reshape(-1, 2) / 32768.0
def env(n, a, d, s=0.0):
    t = np.arange(n) / SR; e = np.minimum(1, t / max(a, 1e-4)); return e * np.exp(-np.maximum(0, t - a) / d) * (1 - s) + s * e
def onepole(x, fc):  # lowpass, fc may be array
    fc = np.broadcast_to(np.asarray(fc, float), x.shape)
    k = 1 - np.exp(-2 * np.pi * fc / SR); y = np.empty_like(x); acc = 0.0
    for i in range(len(x)): acc += k[i] * (x[i] - acc); y[i] = acc
    return y
def band(x, lo, hi): return onepole(x, hi) - onepole(onepole(x, hi), lo)
def tone(f0, f1, dur, typ='sine'):
    n = int(dur * SR); f = np.linspace(f0, f1, n); ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) if typ == 'sine' else (2 / np.pi) * np.arcsin(np.sin(ph))
# 1) wind during flight: band-passed noise, sweep, swell then settle into garage
t_fly_end = at(J['introAt'])
n = int((t_fly_end + 0.9) * SR); x = rng.standard_normal(n)
tt = np.arange(n) / SR; u = tt / (t_fly_end + 0.9)
fc_hi = 500 + 1400 * np.sin(np.pi * np.clip(u * 1.1, 0, 1)) ** 2
w = onepole(x, fc_hi) - onepole(onepole(x, fc_hi), 160)
g = np.clip(tt / 0.25, 0, 1) * (0.55 + 0.45 * np.sin(np.pi * np.clip(u, 0, 1))) * np.clip((t_fly_end + 0.9 - tt) / 0.9, 0, 1)
wl = w * g; wr = np.roll(w, 900) * g
add(np.stack([wl, wr], 1), 0, 0.55)
# water shimmer while low over the pool (first ~1.2 s)
n2 = int(1.6 * SR); s2 = band(rng.standard_normal(n2), 2500, 7000) * env(n2, 0.3, 0.7) * 0.5
add(np.stack([s2, np.roll(s2, 400)], 1), 0.05, 0.25)
# 2) intro: engine start at +0.35 s (virtual), spotlight clunk +1.15, room clunks
def clunk(i, big=False):
    n = int(0.6 * SR)
    c = np.zeros(n)
    hp = rng.standard_normal(int(0.018 * SR)); hp = hp - onepole(hp, 2500); c[:len(hp)] += hp * 0.16
    th = tone(140 - i * 12, 55, 0.22) * env(int(0.22 * SR), 0.002, 0.07); c[:len(th)] += th * 0.32
    lo = onepole(rng.standard_normal(int(0.09 * SR)), 900) * env(int(0.09 * SR), 0.001, 0.03); c[240:240 + len(lo)] += lo * 0.5
    hum = tone(100, 100, 0.5) * env(int(0.5 * SR), 0.01, 0.25); c[1900:1900 + len(hum)] += hum * 0.03
    return c * (2.2 if big else 1.6)
ia = J['introAt']
start = wav(f'{CAR}-no-may.mp3'); add(start, at(ia + 350) - 0.05, 0.95)
add(clunk(0, True), at(ia + 1150), 1.0)
for i, ms in enumerate([2450, 2750, 3050]): add(clunk(i), at(ia + ms), 0.9, pan=(-0.25, 0.25, 0)[i])
# 3) orbit: soft whoosh following the drag
orb = [f for f in fr if f['tag'] == 'orbit']
t0 = orb[0]['i'] / 60; d = (orb[-1]['i'] - orb[0]['i']) / 60
n3 = int(d * SR); x3 = rng.standard_normal(n3); u3 = np.arange(n3) / n3
fc3 = 300 + 1500 * np.sin(np.pi * np.clip(u3 * 1.4, 0, 1)) ** 2
s3 = (onepole(x3, fc3) - onepole(onepole(x3, fc3), 200)) * np.sin(np.pi * np.clip(u3 * 1.4, 0, 1)) ** 1.5
add(np.stack([s3 * np.linspace(0.4, 1, n3), s3 * np.linspace(1, 0.4, n3)], 1), t0, 0.5)
# 4) launch: button click, rev (real recording), low boom
tl = at(J['launchT'])
ck = tone(950, 480, 0.05, 'tri') * env(int(0.05 * SR), 0.001, 0.02); add(ck, tl, 0.25)
rev = wav(f'{CAR}-ro-ga.mp3'); add(rev, tl + 0.04, 1.0)
boom = tone(70, 38, 1.4) * env(int(1.4 * SR), 0.005, 0.45); add(boom, tl + 0.08, 0.45)
# riser into the launch
n4 = int(0.9 * SR); r4 = band(rng.standard_normal(n4), 600, 5000) * (np.arange(n4) / n4) ** 2.2
add(np.stack([r4, np.roll(r4, 300)], 1), tl - 0.9, 0.22)
# sub bed for glue
nb = L; tb = np.arange(nb) / SR
bed = (np.sin(2 * np.pi * 43 * tb) * 0.5 + onepole(rng.standard_normal(nb), 120) * 0.6) * np.clip(tb / 0.4, 0, 1) * np.clip((DUR - tb) / 0.6, 0, 1)
add(bed, 0, 0.06)
# master: fade tail, soft limiter, normalize to -1 dBFS peak
fade = np.clip((DUR - np.arange(L) / SR) / 0.35, 0, 1)[:, None]; mix *= fade
mix = np.tanh(mix * 1.15) / np.tanh(1.15)
mix *= 0.89 / max(1e-6, np.abs(mix).max())
with wave.open(OUT, 'w') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype(np.int16).tobytes())
print('audio', DUR, 's; intro', round(at(ia), 2), 'launch', round(tl, 2))
