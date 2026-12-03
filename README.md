# Cockpit

Bảng điều khiển cá nhân chạy trên máy tính, làm bằng **Tauri 2 + React + TypeScript**.
Giao diện lấy cảm hứng từ khoang lái xe thể thao.

**Giai đoạn 1 (đã xong):** khung dashboard, cụm đồng hồ CPU/RAM/giờ, khay hệ thống, tự chạy cùng máy, tự cập nhật.
Các widget Nhạc, Ghi chú, Livestream mới có giao diện, sẽ hoàn thiện ở giai đoạn 2–4.

---

## 1. Cài công cụ (làm một lần)

Windows:
1. [Node.js LTS](https://nodejs.org)
2. [Rust](https://rustup.rs)
3. [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/), chọn gói **Desktop development with C++**

macOS: chạy `xcode-select --install`, rồi cài Node.js và Rust như trên.

## 2. Chạy khi đang code

```bash
npm install
npm run tauri dev
```

Sửa file trong `src/` thì giao diện đổi ngay, không cần build lại.
Chỉ muốn chỉnh giao diện trên trình duyệt (dữ liệu giả): `npm run dev` rồi mở http://localhost:1420

## 3. Thiết lập tự cập nhật (làm một lần, trước khi cài bản đầu tiên)

**a) Tạo khóa ký.** Khóa này dùng để app chỉ nhận bản cập nhật do chính bạn phát hành.

```bash
npm run tauri signer generate -- -w ~/.tauri/cockpit.key
```

Lệnh này tạo ra 2 file: `cockpit.key` (khóa bí mật, **cất kỹ, không commit, mất là không phát hành cập nhật được nữa**) và `cockpit.key.pub` (khóa công khai).

**b) Sửa `src-tauri/tauri.conf.json`:**
- `plugins.updater.pubkey` → dán **nội dung** file `cockpit.key.pub`
- `plugins.updater.endpoints` → thay `TEN_GITHUB/TEN_REPO` bằng repo của bạn

**c) Thêm secrets vào repo GitHub** (Settings → Secrets and variables → Actions):
- `TAURI_SIGNING_PRIVATE_KEY` = nội dung file `cockpit.key`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` = mật khẩu bạn đặt ở bước a (để trống nếu không đặt)

> Repo phải để **public** thì app mới tải được `latest.json`. Nếu muốn giữ code riêng tư, tạo thêm một repo public chỉ để chứa bản phát hành.

**d) Phát hành bản đầu tiên:**

```bash
git push
npm version patch      # 0.1.0 → 0.1.1, tự tạo tag v0.1.1
git push --follow-tags
```

GitHub Actions sẽ build trong khoảng 10 phút. Vào tab **Releases**, tải file `.exe` (hoặc `.msi`) về và cài. Đây là **lần cài tay duy nhất**.

## 4. Từ đó về sau, mỗi lần cập nhật

```bash
# sửa code, commit
npm version patch      # hoặc minor / major
git push --follow-tags
```

App trên máy sẽ tự phát hiện bản mới (khi mở app và mỗi 6 tiếng). Pill vàng **"Có bản x.y.z · Cập nhật"** hiện trên thanh tiêu đề, bấm vào là app tải, cài và khởi động lại.
Dữ liệu (ghi chú, cài đặt) nằm trong thư mục AppData nên **không bị mất** khi cập nhật.

## 5. Cấu trúc thư mục

```
src/
  App.tsx                  bố cục chính
  styles.css               toàn bộ giao diện (đổi màu, font ở :root)
  components/
    Cluster.tsx            cụm đồng hồ + đèn báo
    Gauge.tsx, ClockGauge.tsx, dial.tsx   đồng hồ kim (SVG)
    TitleBar.tsx           thanh tiêu đề tự vẽ
    SettingsDrawer.tsx     bảng cài đặt
    WidgetCard.tsx         khung chung của widget
  lib/
    useUpdater.ts          kiểm tra / cài bản mới
    useAutostart.ts        bật/tắt tự chạy cùng máy
    useSystemStats.ts      đọc CPU/RAM từ Rust
  widgets/
    registry.ts            danh sách widget, thêm widget mới ở đây
    music/ notes/ stream/
src-tauri/
  src/lib.rs               khay hệ thống, plugin, lệnh system_stats
  tauri.conf.json          cấu hình cửa sổ, updater
  capabilities/default.json  quyền của giao diện
.github/workflows/release.yml
```

## 6. Thêm một widget mới

1. Tạo `src/widgets/ten-widget/TenWidget.tsx` (xem các widget có sẵn để làm mẫu)
2. Thêm một dòng vào `src/widgets/registry.ts`

## Hành vi cửa sổ

- Nút **✕**: ẩn app xuống khay hệ thống (nhạc, stream vẫn chạy). Bấm biểu tượng dưới khay để mở lại.
- Muốn tắt hẳn: chuột phải biểu tượng dưới khay → **Thoát hẳn**, hoặc vào Cài đặt.
- Mở app lần nữa khi nó đang chạy: chỉ hiện lại cửa sổ cũ, không mở thêm bản mới.
