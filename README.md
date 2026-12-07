# kinbanquyen

(tên dự án trong code: Cockpit)

Launcher cá nhân chạy trên máy tính, làm bằng **Tauri 2 + React + Three.js**.
Giao diện **Showroom 3D**: mỗi game, app, công cụ là một chiếc xe đứng trên bục xoay, sàn bóng, đèn rọi.
Rê chuột lên xe nào thì đèn rọi vào xe đó và ảnh bìa game hiện lớn trên tường phía sau; bấm vào xe để camera zoom lại gần.

![Showroom](docs/screenshot-showroom.png)

**Đã có:**
- **Intro khi mở app** (~4 giây): gara tối, cửa cuốn đóng → nổ máy, đèn pha chớp sáng lọt qua khe cửa → cửa cuốn kéo lên → camera lùi ra, đèn showroom bật từng dãy rồi vào giao diện chính. Bấm phím / chuột bất kỳ để bỏ qua; tắt được trong Cài đặt
- **Quét máy**: tìm game Steam (kèm ảnh bìa có sẵn trên máy), Epic, và shortcut trong Start Menu / Desktop (Riot, Battle.net, phần mềm chuột phím, Discord…), tick chọn rồi thêm một lần
- Thư viện game / ứng dụng / công cụ: thêm tay từ file `.exe`, `.lnk`, `.url`; lọc theo danh mục; tìm kiếm
- **Điều khiển tự do**: kéo chuột trên xe để xoay xe (thả tay xe còn trôi nhẹ), kéo chỗ trống hoặc chuột phải để xoay camera vòng quanh xe, lăn chuột để lại gần / ra xa (lăn ra hết cỡ là về hàng xe), Esc để thu lại
- Mỗi mục là một chiếc xe; **rê chuột** để rọi đèn và hiện ảnh bìa trên tường sau, **bấm** để chọn và zoom camera vào xe (Esc / bấm ra sàn / lăn chuột để thu lại), **nháy đúp / Enter / CHƠI** để mở
- **Màn khởi động** khi bấm CHƠI: xe đứng tại chỗ ngừng xoay, quay đầu vào camera, chính các cụm đèn pha / đèn hậu trên mẫu xe 3D chớp rồi sáng lên, xe rung theo tiếng pô, camera hạ thấp đẩy vào đầu xe, viền phim đen trên dưới
- Chuyển động mượt cho giao diện: vạch chân trượt theo tab, bảng thông tin hiện lần lượt, hộp thoại/bảng bên phải trượt vào, xe mới hiện ra nảy nhẹ; gợn sóng tại chỗ bấm, nút phát nhạc đổi hình mượt, đĩa nhạc quay/dừng êm, danh sách hiện lần lượt
- **Trước khi chơi**: mỗi game có danh sách bước riêng, chạy trước khi mở game. Ví dụ Forza: mở Hola VPN → nhắc bấm Connect → bấm Xong là vào game. Mở ở menu ⋯ → "Trước khi chơi"
- **Gara xe**: nhập mẫu xe 3D (.glb hoặc .zip từ Sketchfab, nhiều file một lúc), mục nào cũng chọn được; thêm mục mới thì app tự gợi ý xe ít được dùng nhất
- Đèn rọi chỉ bật khi rê chuột lên xe và lướt theo xe đó: luồng sáng chiếu xuống bục, đèn chéo phía trước, đèn viền phía sau; xe giữ nguyên màu gốc
- Sàn có vạch lát gạch, vòng ray đỏ nối các bục, dải đèn dẫn vào bục chính
- Đổi ảnh bìa, sửa tên/loại/màu, mở thư mục chứa file, xóa khỏi thư viện
- Thư viện, ảnh bìa, mẫu xe lưu trong AppData nên còn nguyên khi cập nhật
- **Tài khoản Riot**: lưu nhiều tài khoản (mật khẩu nằm trong Windows Credential Manager), bấm Đăng nhập là tự gõ vào Riot Client; không đụng file game hay Vanguard. Valorant/LMHT: chọn sẵn tài khoản cạnh nút CHƠI, bấm CHƠI là tự đăng nhập tài khoản đó
- **Trình phát nhạc**: thêm file hoặc cả thư mục nhạc (file để nguyên chỗ cũ), nút chế độ kiểu Spotify (lần lượt → ngẫu nhiên → lặp lại bài đang nghe), phím media; nhạc vẫn chạy khi đang chơi game
- **Âm thanh hiệu ứng**: tiếng pô thu thật: **nổ máy** khi bấm CHƠI, **rồ ga** khi bấm vào xe để zoom; xe Audi R8, Porsche (911, 718…), BMW tự nhận tiếng thu thật của đúng hãng, xe khác dùng tiếng BMW M4; tiếng bấm, lướt xe; bật/tắt, chỉnh âm lượng, hoặc đổi tiếng CHƠI sang tiếng tự tạo / file riêng (mp3, m4a, wav…) trong Cài đặt; mỗi xe trong gara có thể có tiếng nổ máy / rồ ga riêng (nút loa trong bảng Đổi xe)
- 3D tự ngừng vẽ khi cửa sổ bị ẩn hoặc không dùng tới (đang chơi game) để không tốn GPU
- Khay hệ thống, tự chạy cùng máy, tự cập nhật

**Sắp làm:** hồ sơ chuột/phím tự đổi khi bật game.

## Nhập mẫu xe 3D

1. Tìm mẫu xe, ví dụ trên [Sketchfab](https://sketchfab.com): tìm tên xe, bật bộ lọc **Downloadable**, tải bản **glTF (.zip)** hoặc **glTF Binary (.glb)**. Xem giấy phép của mẫu (nhiều mẫu chỉ cho dùng cá nhân).
2. Trong Cockpit: chọn mục → nút **⋯** → **Đổi xe…** → **+ Nhập xe vào gara** và chọn thẳng các file tải về (không cần giải nén, chọn nhiều file được). Xe đầu tiên được gắn luôn cho mục đang chọn.
3. Trong bảng **Đổi xe**: bấm xe nào là xe đó lên bục ngay để xem thử; nút ⟲ xoay đầu xe 180° nếu bị ngược; nút thùng rác xóa xe khỏi gara.
4. Khi **+ Thêm** game/app mới, ô **Xe trưng bày** đã chọn sẵn xe trong gara ít được dùng nhất, đổi được.
5. Màu sơn trong **Sửa** chỉ áp dụng cho xe tự dựng; xe nhập giữ nguyên màu gốc.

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
    persisted.ts           lưu danh sách vào library.json (AppData)
    useLibrary.ts          thư viện game/app, mở chương trình
    useGarage.ts           gara xe: nhập, xoay, xóa, gợi ý xe cho mục mới
    covers.ts              ảnh bìa tự vẽ, nạp ảnh bìa người dùng chọn, ảnh nền tường sau
  showroom/Car.tsx         xe tự dựng bằng code + bảng màu sơn
  showroom/ModelCar.tsx    nạp mẫu xe .glb/.gltf, tự căn kích thước/hướng
  showroom/CarLights.tsx   đèn pha, đèn hậu, nhịp màn khởi động khi bấm CHƠI
  components/
    TopBar.tsx             danh mục, tìm kiếm, CPU/RAM, nút Thêm, Cài đặt
    CarPicker.tsx          bảng "Đổi xe" bên phải
    InfoPanel.tsx          tên, nút CHƠI, menu thao tác
    PrepPanel.tsx          bảng "Trước khi chơi" (sửa các bước của từng game)
    PrepRunner.tsx         chạy lần lượt các bước khi bấm CHƠI
    ItemDialog.tsx         hộp thoại thêm/sửa
    MiniPlayer.tsx         trình nhạc mini
    MusicPanel.tsx, AccountsPanel.tsx, ScanDialog.tsx
    SettingsDrawer.tsx, TitleBar.tsx
  lib/                     updater, autostart, số liệu hệ thống, tiện ích
src-tauri/
  src/scan.rs              quét Steam / Epic / shortcut (có test)
  src/accounts.rs          tài khoản Riot: Credential Manager, gõ vào Riot Client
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
