# Cockpit

Launcher cá nhân chạy trên máy tính, làm bằng **Tauri 2 + React + Three.js**.
Giao diện **Showroom 3D**: mỗi game, app, công cụ là một chiếc xe đứng trên bục xoay, sàn bóng, đèn rọi.
Rê chuột lên xe nào thì ảnh bìa game đó hiện lớn trên tường phía sau.

![Showroom](docs/screenshot-showroom.png)

**Đã có (v0.3.0):**
- Thư viện game / ứng dụng / công cụ: thêm từ file `.exe`, `.lnk`, `.url`; lọc theo danh mục; tìm kiếm
- Mỗi mục là một chiếc xe; **rê chuột** để hiện ảnh bìa trên tường sau, **bấm** để chọn (bục xoay, đèn rọi), **nháy đúp / Enter / CHƠI** để mở
- **Nhập mẫu xe 3D (.glb hoặc .zip từ Sketchfab)** riêng cho từng mục; chưa nhập thì dùng xe tự dựng. Chọn màu sơn được cho cả xe nhập
- Đổi ảnh bìa, sửa tên/loại/màu, mở thư mục chứa file, xóa khỏi thư viện
- Thư viện, ảnh bìa, mẫu xe lưu trong AppData nên còn nguyên khi cập nhật
- 3D tự ngừng vẽ khi cửa sổ bị ẩn hoặc không dùng tới (đang chơi game) để không tốn GPU
- Khay hệ thống, tự chạy cùng máy, tự cập nhật

**Sắp làm:** trình phát nhạc; hồ sơ chuột/phím tự đổi khi bật game; tự quét game Steam/Epic.

## Nhập mẫu xe 3D

1. Tìm mẫu xe, ví dụ trên [Sketchfab](https://sketchfab.com): tìm tên xe, bật bộ lọc **Downloadable**, tải bản **glTF (.zip)** hoặc **glTF Binary (.glb)**. Xem giấy phép của mẫu (nhiều mẫu chỉ cho dùng cá nhân).
2. Trong Cockpit: chọn mục → nút **⋯** → **Nhập mẫu xe 3D (.glb, .zip)…** và chọn thẳng file tải về (không cần giải nén).
3. Đầu xe quay ngược thì chọn **Xoay mẫu xe 180°**.
4. Muốn đổi màu sơn: **⋯** → **Sửa** → chọn màu. Chỉ đổi được với mẫu có vật liệu sơn tên "paint"/"body" và không có ảnh livery.

Mẫu xe được chép vào AppData trên máy bạn, **không đưa lên GitHub**. Nên chọn mẫu dưới ~50 MB để showroom mượt;
hỗ trợ cả mẫu nén Draco và Meshopt. Kính kiểu "transmission" được đổi sang kính trong thường cho nhẹ GPU.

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
  App.tsx                  ghép mọi thứ: thư viện, chọn thẻ, bàn phím, hộp thoại
  styles.css               giao diện các bảng nổi (màu, font ở :root)
  showroom/Showroom.tsx    cảnh 3D: phòng, sàn bóng, đèn, vòng xe trên bục xoay, ảnh bìa trên tường sau
  library/
    types.ts               kiểu dữ liệu, danh mục
    useLibrary.ts          đọc/ghi thư viện (library.json), mở chương trình
    covers.ts              ảnh bìa tự vẽ, nạp ảnh bìa người dùng chọn, ảnh nền tường sau
  showroom/Car.tsx         xe tự dựng bằng code + bảng màu sơn
  showroom/ModelCar.tsx    nạp mẫu xe .glb/.gltf, tự căn kích thước/hướng, sơn lại thân xe
  components/
    TopBar.tsx             danh mục, tìm kiếm, CPU/RAM, nút Thêm, Cài đặt
    InfoPanel.tsx          tên, nút CHƠI, menu thao tác
    ItemDialog.tsx         hộp thoại thêm/sửa
    MiniPlayer.tsx         trình nhạc mini (chưa phát thật)
    SettingsDrawer.tsx, TitleBar.tsx
  lib/                     updater, autostart, số liệu hệ thống, tiện ích
src-tauri/
  src/lib.rs               khay hệ thống, plugin, lệnh system_stats / save_asset
  tauri.conf.json          cấu hình cửa sổ, updater, quyền đọc ảnh bìa
  capabilities/default.json  quyền của giao diện
.github/workflows/release.yml
```

## 6. Tùy chỉnh nhanh

- Màu nhấn: `--accent` trong `src/styles.css` và `ACCENT` trong `src/showroom/Showroom.tsx`
- Khoảng cách xe, độ cong vòng, cỡ xe, cỡ/độ cao ảnh nền tường sau (`BACK_*`): các hằng số đầu file `Showroom.tsx`
- Ánh sáng: hàm `Room()` trong `Showroom.tsx`

## Hành vi cửa sổ

- Nút **✕**: ẩn app xuống khay hệ thống (nhạc, stream vẫn chạy). Bấm biểu tượng dưới khay để mở lại.
- Muốn tắt hẳn: chuột phải biểu tượng dưới khay → **Thoát hẳn**, hoặc vào Cài đặt.
- Mở app lần nữa khi nó đang chạy: chỉ hiện lại cửa sổ cũ, không mở thêm bản mới.
