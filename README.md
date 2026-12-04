# Cockpit

Bảng điều khiển cá nhân chạy trên máy tính, làm bằng **Tauri 2 + React + TypeScript**.
Giao diện lấy cảm hứng từ khoang lái xe thể thao.

![Chế độ COMFORT](docs/screenshot-comfort.png)

**Giai đoạn 1 (đã xong):**
- Bố cục khoang lái: **taplo** (3 đồng hồ kim) ở trên, **màn hình trung tâm** ở dưới với cột ứng dụng và **núm xoay chọn chế độ lái**
- 3 chế độ lái: **COMFORT** (làm việc, nghe nhạc) · **SPORT** (chơi game, theo dõi hiệu năng) · **LIVE** (livestream). Mỗi chế độ đổi đồng hồ hiển thị gì, mở ứng dụng nào và màu nhấn
- Kim quét hết vòng mỗi lần mở app hoặc đổi chế độ
- Số liệu thật: CPU, RAM, tốc độ mạng lên/xuống, thời gian bật máy
- Khay hệ thống, tự chạy cùng máy, tự cập nhật

Ứng dụng Âm nhạc, Ghi chú, Livestream mới có giao diện (nút LIVE chạy chế độ thử), sẽ hoàn thiện ở giai đoạn 2–4.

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

## 3. Thiết lập tự cập nhật

Đã cấu hình sẵn trong `src-tauri/tauri.conf.json`: khóa công khai (`pubkey`) và đường dẫn kiểm tra bản mới
(`https://github.com/kinaep2005-code/kinbanquyen/releases/latest/download/latest.json`).

Chỉ còn một việc làm trên trình duyệt: thêm **khóa bí mật** vào GitHub
(repo → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**):

- Name: `TAURI_SIGNING_PRIVATE_KEY`
- Secret: toàn bộ nội dung file `cockpit.key` (file sao lưu được gửi riêng, **không bao giờ commit vào repo**)

Khóa không có mật khẩu nên không cần tạo `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

> Cất file `cockpit.key` ở nơi an toàn (Google Drive cá nhân, USB). Mất khóa thì không phát hành bản cập nhật được nữa,
> phải tạo khóa mới và cài lại app bằng tay một lần.
> Repo phải để **public** thì app mới tải được `latest.json`.

**Phát hành bản đầu tiên:** vào tab **Actions** → **Release** → **Run workflow**, hoặc đẩy một tag:

```bash
git tag v0.1.0
git push origin v0.1.0
```

Khoảng 10–15 phút sau, vào tab **Releases**, tải file `.exe` (hoặc `.msi`) về và cài. Đây là **lần cài tay duy nhất**.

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
  App.tsx                  bố cục chính, trạng thái chế độ lái
  modes.ts                 định nghĩa các chế độ lái (đồng hồ nào, ứng dụng nào)
  metrics.ts               các số liệu gắn được lên đồng hồ (CPU, RAM, mạng, ON AIR…)
  styles.css               toàn bộ giao diện; màu nhấn từng chế độ ở [data-mode]
  components/
    Cluster.tsx            taplo: 3 đồng hồ + đèn báo + hiệu ứng kim quét
    Console.tsx            màn hình trung tâm: cột ứng dụng · màn hình · núm xoay
    ModeKnob.tsx           núm xoay chọn chế độ lái
    Gauge.tsx, ClockGauge.tsx, dial.tsx   đồng hồ kim (SVG)
    TitleBar.tsx, icons.tsx
  apps/
    registry.ts            danh sách ứng dụng ở cột trái
    media/ live/ notes/ system/ settings/
  lib/
    cockpit.tsx            trạng thái dùng chung (useCockpit)
    useUpdater.ts, useAutostart.ts, useSystemStats.ts, format.ts, storage.ts
src-tauri/
  src/lib.rs               khay hệ thống, plugin, lệnh system_stats / system_info
  tauri.conf.json          cấu hình cửa sổ, updater
  capabilities/default.json  quyền của giao diện
.github/workflows/release.yml
```

## 6. Mở rộng

**Thêm ứng dụng mới vào màn hình trung tâm:**
1. Tạo `src/apps/ten-app/TenApp.tsx` (lấy các app có sẵn làm mẫu, dùng `useCockpit()` để lấy dữ liệu chung)
2. Thêm id vào `AppId` và thêm một dòng vào `src/apps/registry.ts`

**Đổi đồng hồ của một chế độ:** sửa `dials` trong `src/modes.ts`.

**Thêm số liệu mới cho đồng hồ:** thêm một mục vào `src/metrics.ts`.

**Thêm chế độ lái mới:** thêm vào `modes` trong `src/modes.ts` và thêm màu ở `[data-mode="..."]` trong `styles.css`.

## Hành vi cửa sổ

- Nút **✕**: ẩn app xuống khay hệ thống (nhạc, stream vẫn chạy). Bấm biểu tượng dưới khay để mở lại.
- Muốn tắt hẳn: chuột phải biểu tượng dưới khay → **Thoát hẳn**, hoặc vào Cài đặt.
- Mở app lần nữa khi nó đang chạy: chỉ hiện lại cửa sổ cũ, không mở thêm bản mới.
