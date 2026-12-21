"""Trộn nhạc nền vào tiếng hiệu ứng: lấy đoạn nhạc từ giây <start>, hạ nhạc xuống (ducking) lúc nổ máy và lúc
bấm CHƠI cho nghe rõ tiếng xe, nhạc tắt dần ở cuối video. Bài nào cũng được cân về cùng độ to.
Đoạn bay mở đầu tắt tiếng gió (chỉ còn nhạc), từ màn đèn rọi tiếng xe mới vào.
Dùng: python3 music.py <frames.json> <sfx.wav> <file nhạc (mp3/mp4/...)> <ra.wav> [start giây = 0] [nhạc dB = 0]"""
import json, subprocess, sys, wave
import numpy as np

SR = 48000
J = json.load(open(sys.argv[1]))
SFX, MUSIC, OUT = sys.argv[2], sys.argv[3], sys.argv[4]
START = float(sys.argv[5]) if len(sys.argv) > 5 else 0.0
GAIN = 10 ** ((float(sys.argv[6]) if len(sys.argv) > 6 else 0.0) / 20)

fr = J['frames']; N = len(fr); VID = N / 60  # độ dài video (giây)
vt = np.array([f['t'] for f in fr]); ot = np.arange(N) / 60
at = lambda v: float(np.interp(v, vt, ot))  # mốc thời gian ảo (ms) → giây trong video

with wave.open(SFX) as w:
    sfx = np.frombuffer(w.readframes(w.getnframes()), np.int16).reshape(-1, 2) / 32768.0
L = len(sfx)
raw = subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(START), '-i', MUSIC, '-vn', '-t', str(L / SR + 0.1),
                      '-f', 's16le', '-ac', '2', '-ar', str(SR), '-'], check=True, capture_output=True).stdout
mus = np.frombuffer(raw, np.int16).reshape(-1, 2) / 32768.0
mus = np.pad(mus, ((0, max(0, L - len(mus))), (0, 0)))[:L]
# cân âm lượng nhạc: đoạn dùng trong video về cùng độ to (RMS -16 dBFS) dù bài gốc to hay nhỏ
seg = mus[:int(VID * SR)].mean(1)
mus *= 10 ** (-16 / 20) / max(1e-6, float(np.sqrt(np.mean(seg ** 2))))

t = np.arange(L) / SR
# hạ nhạc quanh tiếng nổ máy (màn đèn rọi, 6 dB) và tiếng rồ ga (bấm CHƠI, 8 dB), lên xuống êm
def dip(t0, t1, db=-6.0, a=0.25, r=0.6):
    k = np.clip((t - (t0 - a)) / a, 0, 1) * np.clip(((t1 + r) - t) / r, 0, 1)
    return 1 + (10 ** (db / 20) - 1) * k
engine = at(J['introAt'] + 350)
launch = at(J['launchT'])
duck = dip(engine - 0.05, engine + 1.3) * dip(launch, launch + 2.0, -8.0)
# vào nhạc không bị "tách", tắt dần 0,8 giây cuối video
fade = np.clip(t / 0.03, 0, 1) * np.clip((VID - t) / 0.8, 0, 1)
# tiếng hiệu ứng: gần như tắt lúc bay (gió), lên đủ ngay trước tiếng nổ máy
intro = at(J['introAt'])
sfx_k = 0.06 + 0.94 * np.clip((t - intro) / 0.25, 0, 1)
mix = sfx * (0.5 * sfx_k)[:, None] + mus * (GAIN * duck * fade)[:, None]
mix = np.tanh(mix * 1.3) / np.tanh(1.3)
mix *= 0.89 / max(1e-6, np.abs(mix).max())
with wave.open(OUT, 'w') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype(np.int16).tobytes())
print(f'nhạc từ {START:.1f}s, {VID:.2f}s; hạ nhạc lúc nổ máy {engine:.2f}s và bấm CHƠI {launch:.2f}s')
