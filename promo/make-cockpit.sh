#!/usr/bin/env bash
# Làm video giới thiệu Cockpit 9:16, 60 khung/giây. Kết quả: promo/out/cockpit-9x16-60fps.mp4
# Cần: Node, Python 3 (numpy, pillow), ffmpeg, Playwright + Chromium, Mesa (libegl-mesa0) để dựng hình bằng CPU.
# Mất khoảng 40–50 phút trên máy 4 nhân (dựng 2 lượt ~730 khung bằng CPU).
# ./make-cockpit.sh --ghep : chỉ ghép lại chữ / bố cục và xuất mp4 từ lần quay trước (~3 phút)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
OUT="$HERE/out"
mkdir -p "$OUT/assets"

if [ "${1:-}" != "--ghep" ]; then
# mẫu xe 3D của bạn (.glb, xem danh sách CARS trong cockpit/capture.cjs): chép vào promo/out/assets/cars
CARS_DIR="${CARS_DIR:-$OUT/assets/cars}"
for f in porsche_911_gt3rs bmw_m4_competition audi_r8 bmw_m4_gt3 porsche_718_spyder; do
  [ -s "$CARS_DIR/$f.glb" ] || { echo "thiếu mẫu xe: $CARS_DIR/$f.glb"; exit 1; }
done
export CARS_DIR

# app ở chế độ trình duyệt (dữ liệu mẫu)
[ -d "$ROOT/node_modules" ] || (cd "$ROOT" && npm ci --no-audit --no-fund)
if ! curl -fs -o /dev/null http://localhost:1420/; then
  (cd "$ROOT" && nohup npx vite --port 1420 > "$OUT/vite.log" 2>&1 &)
  for _ in $(seq 1 60); do curl -fs -o /dev/null http://localhost:1420/ && break; sleep 1; done
fi

# 1. quay: app thật và mô hình đất sét, chạy song song (mỗi bên một nửa số nhân)
rm -rf "$OUT/cap" && mkdir -p "$OUT/cap"
THREADS=$(( $(nproc) / 2 > 0 ? $(nproc) / 2 : 1 ))
LP_NUM_THREADS=$THREADS node "$HERE/cockpit/capture.cjs" real "$OUT/cap" & P1=$!
LP_NUM_THREADS=$THREADS node "$HERE/cockpit/capture.cjs" clay "$OUT/cap" & P2=$!
while kill -0 $P1 2>/dev/null || kill -0 $P2 2>/dev/null; do
  printf '\r  quay: real %s | clay %s      ' "$(cat "$OUT/cap/progress-real.txt" 2>/dev/null | cut -c1-40)" "$(cat "$OUT/cap/progress-clay.txt" 2>/dev/null | cut -c1-40)"
  sleep 20
done
wait $P1; wait $P2; echo
fi

# 2. cắt khung đen đầu, 3. ghép khung 9:16, 4. dựng tiếng
[ "${1:-}" = "--ghep" ] || python3 "$HERE/lib/trim.py" "$OUT/cap" "$OUT/cut"
rm -rf "$OUT/comp"
node "$HERE/lib/compose.cjs" "$HERE/cockpit/layout.html" "$HERE/cockpit/config.json" "$OUT/cut" "$OUT/comp"
python3 "$HERE/lib/sfx.py" "$OUT/cut/frames.json" "$OUT/sfx.wav" bmw  # tiếng BMW M4 Competition (xe bục giữa)

# 5. xuất mp4 (H.264 High, 1080x1920, 60 fps, AAC 48 kHz) — hợp TikTok, Reels, YouTube Shorts
#    bản chỉ có tiếng hiệu ứng: cockpit-9x16-60fps-khong-nhac.mp4
ffmpeg -v error -y -framerate 60 -i "$OUT/comp/%04d.png" -i "$OUT/sfx.wav" \
  -c:v libx264 -preset slow -crf 16 -maxrate 24M -bufsize 48M -pix_fmt yuv420p -profile:v high -level 4.2 \
  -r 60 -g 120 -c:a aac -b:a 192k -ar 48000 -shortest -movflags +faststart "$OUT/cockpit-9x16-60fps-khong-nhac.mp4"

# 6. nhạc nền (nếu có file): MUSIC=đường/dẫn/nhạc.mp3 MUSIC_START=giây ./make-cockpit.sh --ghep
#    mặc định: file đầu tiên trong promo/out/assets/music/, lấy từ đầu bài
MUSIC="${MUSIC:-$(ls "$OUT"/assets/music/* 2>/dev/null | head -1)}"
if [ -n "$MUSIC" ] && [ -s "$MUSIC" ]; then
  python3 "$HERE/lib/music.py" "$OUT/cut/frames.json" "$OUT/sfx.wav" "$MUSIC" "$OUT/mix.wav" "${MUSIC_START:-0}"
  ffmpeg -v error -y -i "$OUT/cockpit-9x16-60fps-khong-nhac.mp4" -i "$OUT/mix.wav" -map 0:v -map 1:a \
    -c:v copy -c:a aac -b:a 192k -ar 48000 -shortest -movflags +faststart "$OUT/cockpit-9x16-60fps.mp4"
else
  cp "$OUT/cockpit-9x16-60fps-khong-nhac.mp4" "$OUT/cockpit-9x16-60fps.mp4"
fi
echo "xong: $OUT/cockpit-9x16-60fps.mp4"
