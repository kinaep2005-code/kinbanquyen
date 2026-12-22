#!/usr/bin/env bash
# Video "biệt thự" 9:16, 60 khung/giây, 12 giây: bay quanh biệt thự ban ngày, vào gara, xe bục giữa dưới đèn rọi.
# Kết quả: promo/out/villa-9x16-60fps.mp4 (có nhạc nếu có file trong promo/out/assets/music/) và bản -khong-nhac.
# ./make-villa.sh --ghep : chỉ ghép lại chữ / bố cục / tiếng từ lần quay trước (~3 phút)
# TIEP=1 ./make-villa.sh  : quay tiếp từ khung đã có (khi lần trước bị ngắt giữa chừng)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
OUT="$HERE/out"
CAP="$OUT/villa-cap"

if [ "${1:-}" != "--ghep" ]; then
CARS_DIR="${CARS_DIR:-$OUT/assets/cars}"
for f in porsche_911_gt3rs bmw_m4_competition audi_r8 bmw_m4_gt3 porsche_718_spyder; do
  [ -s "$CARS_DIR/$f.glb" ] || { echo "thiếu mẫu xe: $CARS_DIR/$f.glb"; exit 1; }
done
export CARS_DIR
[ -d "$ROOT/node_modules" ] || (cd "$ROOT" && npm ci --no-audit --no-fund)
if ! curl -fs -o /dev/null http://localhost:1420/; then
  (cd "$ROOT" && nohup npx vite --port 1420 > "$OUT/vite.log" 2>&1 &)
  for _ in $(seq 1 60); do curl -fs -o /dev/null http://localhost:1420/ && break; sleep 1; done
fi
# 1. quay app thật và mô hình đất sét song song
[ "${TIEP:-}" = 1 ] || rm -rf "$CAP"
mkdir -p "$CAP"
THREADS=$(( $(nproc) / 2 > 0 ? $(nproc) / 2 : 1 ))
LP_NUM_THREADS=$THREADS node "$HERE/villa/capture.cjs" real "$CAP" & P1=$!
LP_NUM_THREADS=$THREADS node "$HERE/villa/capture.cjs" clay "$CAP" & P2=$!
while kill -0 $P1 2>/dev/null || kill -0 $P2 2>/dev/null; do
  printf '\r  quay: real %s | clay %s      ' "$(cut -c1-40 "$CAP/progress-real.txt" 2>/dev/null)" "$(cut -c1-40 "$CAP/progress-clay.txt" 2>/dev/null)"
  sleep 20
done
wait $P1; wait $P2; echo
fi

# 2. ghép khung 9:16 (cùng bố cục video Cockpit, tiêu đề riêng trong villa/config.json)
cp "$CAP/frames-real.json" "$CAP/frames.json"
N=$(python3 -c "import json,sys; print(len(json.load(open(sys.argv[1]))['frames']))" "$CAP/frames.json")
rm -rf "$OUT/villa-comp"
node "$HERE/lib/compose.cjs" "$HERE/cockpit/layout.html" "$HERE/villa/config.json" "$CAP" "$OUT/villa-comp"

# 3. tiếng: hiệu ứng (+ nhạc nền: file đầu tiên trong out/assets/music/, hoặc MUSIC=... MUSIC_START=giây)
MUSIC="${MUSIC:-$(ls "$OUT"/assets/music/* 2>/dev/null | head -1)}"
rm -f "$OUT/villa-mix.wav"
python3 "$HERE/villa/sound.py" "$N" "$OUT/villa-sfx.wav" "$OUT/villa-mix.wav" "$MUSIC" "${MUSIC_START:-0}"

# 4. xuất mp4 (H.264 High, 1080x1920, 60 fps, AAC 48 kHz)
ffmpeg -v error -y -framerate 60 -i "$OUT/villa-comp/%04d.png" -i "$OUT/villa-sfx.wav" \
  -c:v libx264 -preset slow -crf 16 -maxrate 24M -bufsize 48M -pix_fmt yuv420p -profile:v high -level 4.2 \
  -r 60 -g 120 -c:a aac -b:a 192k -ar 48000 -shortest -movflags +faststart "$OUT/villa-9x16-60fps-khong-nhac.mp4"
if [ -n "$MUSIC" ] && [ -s "$OUT/villa-mix.wav" ]; then
  ffmpeg -v error -y -i "$OUT/villa-9x16-60fps-khong-nhac.mp4" -i "$OUT/villa-mix.wav" -map 0:v -map 1:a \
    -c:v copy -c:a aac -b:a 192k -ar 48000 -shortest -movflags +faststart "$OUT/villa-9x16-60fps.mp4"
else
  cp "$OUT/villa-9x16-60fps-khong-nhac.mp4" "$OUT/villa-9x16-60fps.mp4"
fi
echo "xong: $OUT/villa-9x16-60fps.mp4"
