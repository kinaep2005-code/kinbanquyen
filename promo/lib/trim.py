"""Bỏ các khung đen ở đầu, đánh số lại (liên kết tới ảnh gốc), ghép thông tin thời gian của 2 lượt quay.
Khung đen lẻ ở giữa (bộ hậu kỳ loé NaN ở vài góc máy, vẽ lại vẫn đen) được thay bằng khung trộn từ
hai khung lành gần nhất (60 khung/giây nên mắt không thấy).
Dùng: python3 trim.py <thư mục quay> <thư mục ra>"""
import json, os, sys
from PIL import Image, ImageStat

src, dst = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
J = json.load(open(f'{src}/frames-real.json'))
n_clay = len(json.load(open(f'{src}/frames-clay.json'))['frames']) if os.path.exists(f'{src}/frames-clay.json') else None
fr = J['frames']
if n_clay is not None and n_clay != len(fr):
    print(f'cảnh báo: số khung real={len(fr)} clay={n_clay}, lấy phần chung')
    fr = fr[:min(len(fr), n_clay)]
lum = lambda p: ImageStat.Stat(Image.open(p).convert('L').resize((100, 56))).mean[0]
start = next(i for i, f in enumerate(fr) if lum(f"{src}/real/{f['i']:04d}.jpg") > 12)
for d in ('real', 'clay'):
    os.makedirs(f'{dst}/{d}', exist_ok=True)
out = []
for n, f in enumerate(fr[start:]):
    for d in ('real', 'clay'):
        p = f'{dst}/{d}/{n:04d}.jpg'
        if os.path.lexists(p):
            os.remove(p)
        os.symlink(f"{src}/{d}/{f['i']:04d}.jpg", p)
    out.append({**f, 'i': n})
# thay khung đen giữa video bằng khung trộn
for d in ('real', 'clay'):
    paths = [f'{dst}/{d}/{n:04d}.jpg' for n in range(len(out))]
    bad = [n for n, p in enumerate(paths) if lum(p) < 6]
    for n in bad:
        a = max((k for k in range(n) if k not in bad), default=None)
        b = min((k for k in range(n + 1, len(paths)) if k not in bad), default=None)
        if a is None and b is None:
            continue
        if a is None or b is None:
            img = Image.open(paths[a if b is None else b]).convert('RGB')
        else:
            img = Image.blend(Image.open(paths[a]).convert('RGB'), Image.open(paths[b]).convert('RGB'), (n - a) / (b - a))
        os.remove(paths[n])
        img.save(paths[n], quality=93)
    if bad:
        print(f'{d}: thay {len(bad)} khung đen: {bad}')
J['frames'] = out
json.dump(J, open(f'{dst}/frames.json', 'w'))
print(f'bỏ {start} khung đầu; còn {len(out)} khung = {len(out) / 60:.2f} giây')
