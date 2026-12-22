# Video quảng cáo 9:16

Bộ công cụ quay video dọc (1080×1920, 60 khung/giây) giới thiệu app, để đăng TikTok / Reels / YouTube Shorts.
Hình lấy **trực tiếp từ app** (chạy bằng `npm run dev` trong Chromium không màn hình), không phải dựng lại.

```bash
./promo/make-cockpit.sh
```

Kết quả: `promo/out/cockpit-9x16-60fps.mp4` (~12 giây). Thư mục `promo/out/` không đưa lên GitHub.

## Video Cockpit gồm gì

Một cảnh quay liền mạch, 4 đoạn (không chữ chú thích):

1. **Bay vào biệt thự**: lướt qua hồ bơi, vào gara (màn mở đầu thật của app, tua nhanh)
2. **Đèn rọi bật, xe nổ máy**: gara tối, đèn rọi, đèn phòng bật từng dãy
3. **Kéo chuột xoay 360°**: kéo chuột trên sàn, camera xoay quanh xe
4. **Bấm CHƠI là nổ máy**: xe quay đầu, đèn pha, camera lao vào, viền phim

Bố cục: khung trên là **mô hình 3D** (cùng cảnh, vật liệu đất sét trắng), khung dưới là **app** thật có giao diện.

## Video biệt thự (ban ngày)

```bash
./promo/make-villa.sh
```

Kết quả: `promo/out/villa-9x16-60fps.mp4` (~12 giây). Camera bay một mạch: trên cao thấy cả biệt thự → lượn vòng hạ
dần về phía hồ bơi → lướt mặt nước → qua khe cửa kính vào gara → chậm dần trước xe bục giữa dưới dàn đèn rọi.
Đường bay sửa trong `villa/path.cjs` (các điểm mốc: giây, vị trí camera, điểm nhìn), tiêu đề trong `villa/config.json`,
tiếng trong `villa/sound.py`. Ghép lại chữ / tiếng không cần quay lại: `./promo/make-villa.sh --ghep`.

## Sửa chữ, tên tài khoản, lời kêu gọi

Sửa `cockpit/config.json` (tag, @tên, tiêu đề, nhãn 2 khung, sticker, chân trang)
rồi chỉ cần ghép lại, không phải quay lại (~3 phút): `./promo/make-cockpit.sh --ghep`, hoặc từng bước:

```bash
node promo/lib/compose.cjs promo/cockpit/layout.html promo/cockpit/config.json promo/out/cut promo/out/comp
```

và chạy lại bước xuất mp4 (dòng `ffmpeg` cuối `make-cockpit.sh`).

## Cách hoạt động

- `lib/vt-shim.js`: **thời gian ảo**. Thay `performance.now`, `requestAnimationFrame`, `setTimeout`… để app
  chỉ chạy tới khi được bảo "tiến 1/60 giây". Máy vẽ chậm (dựng bằng CPU, 2–3 giây một khung) mà video
  vẫn mượt đúng 60 khung/giây.
- `lib/browser.cjs`: mở app, dựng hình bằng Mesa llvmpipe (dùng mọi nhân CPU), chế độ đất sét, đo khung đen.
- `cockpit/capture.cjs`: kịch bản quay (tốc độ từng đoạn, thao tác chuột). Chạy 2 lượt song song: `real` và `clay`.
- `lib/trim.py` → `lib/compose.cjs` (+ `cockpit/layout.html`) → `lib/sfx.py` (gió, tiếng đèn, tiếng nổ máy /
  rồ ga thu thật trong `public/sounds`, bộ tiếng BMW của xe bục giữa) → `ffmpeg`.

Video chỉ có tiếng hiệu ứng, không có nhạc nền: thêm nhạc đang thịnh hành ngay trên TikTok / Reels sẽ được đề xuất tốt hơn.

## Mẫu xe

Video dùng 5 mẫu xe 3D của bạn (`.glb`), chép vào `promo/out/assets/cars/` trước khi chạy:
`bmw_m4_competition.glb` (bục giữa), `porsche_911_gt3rs.glb`, `audi_r8.glb`, `bmw_m4_gt3.glb`, `porsche_718_spyder.glb`.
Đổi xe / game nào đứng ở đâu: sửa `CARS` và `cockpit.library` trong `cockpit/capture.cjs`.
Video không ghi công trong hình: ghi công tác giả các mẫu xe trong phần mô tả bài đăng.
