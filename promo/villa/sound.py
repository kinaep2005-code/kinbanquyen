"""Tiếng cho video biệt thự: nhạc nền (tự cân độ to), tiếng gió lướt ngắn khi camera qua khe cửa kính vào gara,
tiếng rồ ga BMW (thu thật trong public/sounds) khi tới trước xe; nhạc hạ xuống quanh tiếng rồ ga.
Dùng: python3 sound.py <số khung> <ra-hiệu-ứng.wav> <ra-có-nhạc.wav> [file nhạc] [nhạc bắt đầu từ giây]"""
import os, subprocess, sys, wave
import numpy as np

SR = 48000
HERE = os.path.dirname(os.path.abspath(__file__))
SOUNDS = os.path.join(HERE, '..', '..', 'public', 'sounds')
N = int(sys.argv[1]); OUT_SFX, OUT_MIX = sys.argv[2], sys.argv[3]
MUSIC = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4] else None
START = float(sys.argv[5]) if len(sys.argv) > 5 else 0.0
VID = N / 60; L = int((VID + 0.25) * SR); t = np.arange(L) / SR
DOOR, REV = 9.0, 9.75  # giây: qua khe cửa (path.cjs: z = 12 lúc ~9,1 s), tới gần xe thì rồ ga
rng = np.random.default_rng(11)

def dec(path, ss=0.0, dur=None):
    cmd = ['ffmpeg', '-v', 'error', '-ss', str(ss), '-i', path, '-vn'] + (['-t', str(dur)] if dur else []) + ['-f', 's16le', '-ac', '2', '-ar', str(SR), '-']
    return np.frombuffer(subprocess.run(cmd, check=True, capture_output=True).stdout, np.int16).reshape(-1, 2) / 32768.0
def onepole(x, fc):
    fc = np.broadcast_to(np.asarray(fc, float), x.shape); k = 1 - np.exp(-2 * np.pi * fc / SR)
    y = np.empty_like(x); acc = 0.0
    for i in range(len(x)): acc += k[i] * (x[i] - acc); y[i] = acc
    return y
def add(mix, sig, at, gain=1.0):
    i = int(at * SR); n = min(len(sig), L - i)
    if n > 0: mix[i:i + n] += sig[:n] * gain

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
fade = np.clip((VID - t) / 0.8, 0, 1)[:, None]
sfx *= fade

def write(path, x):
    x = np.tanh(x * 1.3) / np.tanh(1.3); x *= 0.89 / max(1e-6, np.abs(x).max())
    with wave.open(path, 'w') as f:
        f.setnchannels(2); f.setsampwidth(2); f.setframerate(SR); f.writeframes((x * 32767).astype(np.int16).tobytes())

write(OUT_SFX, sfx * 0.5)
if MUSIC:
    mus = dec(MUSIC, START, VID + 0.35)
    mus = np.pad(mus, ((0, max(0, L - len(mus))), (0, 0)))[:L]
    seg = mus[:int(VID * SR)].mean(1)
    mus *= 10 ** (-16 / 20) / max(1e-6, float(np.sqrt(np.mean(seg ** 2))))  # cùng độ to như video Cockpit
    # hạ nhạc 8 dB quanh tiếng rồ ga, lên xuống êm
    k = np.clip((t - (REV - 0.3)) / 0.3, 0, 1) * np.clip(((REV + 2.2) - t) / 0.6, 0, 1)
    duck = 1 + (10 ** (-8 / 20) - 1) * k
    mfade = np.clip(t / 0.03, 0, 1) * np.clip((VID - t) / 0.8, 0, 1)
    write(OUT_MIX, sfx * 0.5 + mus * (duck * mfade)[:, None])
print(f'tiếng {VID:.2f}s: qua cửa {DOOR}s, rồ ga {REV}s' + (f', nhạc từ {START}s' if MUSIC else ''))
