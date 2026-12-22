"""Tiếng cho video biệt thự (tour): nhạc nền (tự cân độ to, tự nối vòng đúng nhịp nếu bài ngắn hơn video),
tiếng gió lướt ngắn khi camera qua khe cửa kính vào gara, tiếng rồ ga BMW (thu thật trong public/sounds) khi
tiến vào xe; nhạc hạ xuống quanh tiếng rồ ga. Mốc thời gian lấy từ đường bay (path.cjs).
Dùng: python3 sound.py <số khung> <ra-hiệu-ứng.wav> <ra-có-nhạc.wav> [file nhạc] [nhạc bắt đầu từ giây]"""
import json, os, subprocess, sys, wave
import numpy as np

SR = 48000
HERE = os.path.dirname(os.path.abspath(__file__))
SOUNDS = os.path.join(HERE, '..', '..', 'public', 'sounds')
N = int(sys.argv[1]); OUT_SFX, OUT_MIX = sys.argv[2], sys.argv[3]
MUSIC = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4] else None
START = float(sys.argv[5]) if len(sys.argv) > 5 else 0.0
VID = N / 60; L = int((VID + 0.25) * SR); t = np.arange(L) / SR
rng = np.random.default_rng(11)

# mốc từ đường bay: lúc qua mặt kính trước gara (z = 17,4) và lúc tới gần xe (z = 10)
js = r"""
const P = require(process.argv[1]); let door = null, near = null;
for (let i = 1; i <= P.N; i++) { const a = P.camAt((i - 1) / 60).pos, b = P.camAt(i / 60).pos;
  if (door === null && a[2] >= 17.4 && b[2] < 17.4) door = i / 60;
  if (near === null && a[2] >= 10 && b[2] < 10) near = i / 60; }
console.log(JSON.stringify({ door, near }));
"""
M = json.loads(subprocess.run(['node', '-e', js, os.path.join(HERE, 'path.cjs')], check=True, capture_output=True, text=True,
                              env={**os.environ, 'NODE_NO_WARNINGS': '1'}).stdout)
DOOR = M['door'] or VID * 0.75
REV = (M['near'] or VID - 3) - 0.6  # rồ ga ngay trước khi tới gần xe: tiếng gầm đầu tiên (+1,25 s) lúc đang tiến vào

def dec(path, ss=0.0, dur=None, sr=SR, ch=2):
    cmd = ['ffmpeg', '-v', 'error', '-ss', str(ss), '-i', path, '-vn'] + (['-t', str(dur)] if dur else []) + ['-f', 's16le', '-ac', str(ch), '-ar', str(sr), '-']
    a = np.frombuffer(subprocess.run(cmd, check=True, capture_output=True).stdout, np.int16) / 32768.0
    return a.reshape(-1, ch) if ch > 1 else a
def onepole(x, fc):
    fc = np.broadcast_to(np.asarray(fc, float), x.shape); k = 1 - np.exp(-2 * np.pi * fc / SR)
    y = np.empty_like(x); acc = 0.0
    for i in range(len(x)): acc += k[i] * (x[i] - acc); y[i] = acc
    return y
def add(mix, sig, at, gain=1.0):
    i = int(at * SR); n = min(len(sig), L - i)
    if n > 0: mix[i:i + n] += sig[:n] * gain

def beat_grid(path):
    """chu kỳ nhịp chính (0,55–0,95 s, nhịp 4/4 thường gặp) và pha, từ độ biến thiên phổ (spectral flux)"""
    sr, H, NF = 22050, 256, 2048
    x = dec(path, START, None, sr, 1)
    win = np.hanning(NF)
    S = np.abs(np.fft.rfft(np.array([x[i:i + NF] * win for i in range(0, len(x) - NF, H)]), axis=1))
    f = np.fft.rfftfreq(NF, 1 / sr); e = np.geomspace(40, 10000, 25)
    LB = np.log1p(100 * np.stack([S[:, (f >= e[i]) & (f < e[i + 1])].mean(1) for i in range(24)], 1))
    flux = np.concatenate([[0], np.maximum(0, np.diff(LB, axis=0)).sum(1)]); fr = sr / H; T = len(flux) / fr
    sc = lambda P, o: np.interp(np.arange(o, T - 0.05, P) * fr, np.arange(len(flux)), flux).mean()
    best = max(((sc(P, o), P, o) for P in np.arange(0.55, 0.95, 0.0005) for o in np.arange(0, P, 0.004)))
    return best[1], best[2], len(x) / sr

sfx = np.zeros((L, 2))
# gió lướt qua khe cửa: nhiễu lọc, quét tần số lên rồi xuống, lệch trái → phải
n = int(1.3 * SR); u = np.arange(n) / n
fc = 400 + 2600 * np.sin(np.pi * u) ** 2
x = rng.standard_normal(n); lp = onepole(x, fc)
w = lp - onepole(lp, 180)  # dải tần giữa 180 Hz và fc
env = np.sin(np.pi * u) ** 2
add(sfx, np.stack([w * env * (1 - 0.5 * u), w * env * (0.5 + 0.5 * u)], 1), DOOR - 0.65, 1.2)
# rồ ga BMW (bộ tiếng của xe bục giữa)
add(sfx, dec(os.path.join(SOUNDS, 'bmw-ro-ga.mp3')), REV, 0.9)
sfx *= np.clip((VID - t) / 0.8, 0, 1)[:, None]

def write(path, x):
    x = np.tanh(x * 1.3) / np.tanh(1.3); x *= 0.89 / max(1e-6, np.abs(x).max())
    with wave.open(path, 'w') as f:
        f.setnchannels(2); f.setsampwidth(2); f.setframerate(SR); f.writeframes((x * 32767).astype(np.int16).tobytes())

write(OUT_SFX, sfx * 0.5)
note = ''
if MUSIC:
    src = dec(MUSIC, START)
    need = L / SR
    if len(src) / SR >= need:
        mus = src[:L]
    else:
        # bài ngắn hơn video: tới đầu ô nhịp cuối cùng thì chuyển mượt (1 nhịp) về đầu một ô nhịp trước đó,
        # chạy tiếp lại đoạn sau — nhịp khớp nhịp nên nghe như bài dài thêm một vòng
        P, ph, dur = beat_grid(MUSIC)
        bar = 4 * P
        T1 = ph + np.floor((dur - 0.4 - ph) / bar) * bar
        k = int(np.ceil((need - dur) / bar))
        T0 = T1 - k * bar
        xf = int(P * SR); h = xf // 2
        a, b = int(T1 * SR), int(T0 * SR)
        head, tail = src[:a + h], src[b - h:]
        g = np.sin(np.linspace(0, np.pi / 2, xf))[:, None]  # chuyển công suất đều
        mus = np.concatenate([head[:-xf], head[-xf:] * g[::-1] + tail[:xf] * g, tail[xf:]])
        mus = np.pad(mus, ((0, max(0, L - len(mus))), (0, 0)))[:L]
        note = f', nối vòng nhạc {T1:.3f}s → {T0:.3f}s (nhịp {60 / P:.1f} BPM)'
    seg = mus[:int(VID * SR)].mean(1)
    mus = mus * (10 ** (-16 / 20) / max(1e-6, float(np.sqrt(np.mean(seg ** 2)))))  # cùng độ to như video Cockpit
    # hạ nhạc 8 dB quanh tiếng rồ ga, lên xuống êm
    kk = np.clip((t - (REV - 0.3)) / 0.3, 0, 1) * np.clip(((REV + 2.2) - t) / 0.6, 0, 1)
    duck = 1 + (10 ** (-8 / 20) - 1) * kk
    mfade = np.clip(t / 0.03, 0, 1) * np.clip((VID - t) / 0.8, 0, 1)
    write(OUT_MIX, sfx * 0.5 + mus * (duck * mfade)[:, None])
print(f'tiếng {VID:.2f}s: qua cửa {DOOR:.2f}s, rồ ga {REV:.2f}s' + (f', nhạc từ {START}s' if MUSIC else '') + note)
