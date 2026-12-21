// Quay video giới thiệu Cockpit, một cảnh liền mạch ~12 giây, 60 khung/giây:
//   1. bay qua hồ bơi vào gara  2. gara tối, đèn rọi bật, xe nổ máy  3. kéo chuột xoay camera quanh xe
//   4. bấm CHƠI: xe quay đầu, đèn pha bật, camera lao vào
// Cách dùng: node capture.cjs <real|clay> <thư mục ra>
//   real = app thật (có giao diện), clay = cùng cảnh nhưng vật liệu đất sét trắng ("mô hình 3D")
// Chạy hai chế độ song song (2 tiến trình) thay vì xen kẽ trong một trang: xen kẽ làm lẫn trạng thái
// ánh sáng giữa hai lượt vẽ, khung "mô hình" bị nháy sáng tối.
const fs = require('fs');
const path = require('path');
const B = require('../lib/browser.cjs');

const MODE = process.argv[2];
const OUT = path.resolve(process.argv[3] || path.join(__dirname, '../out/cap'));
if (!['real', 'clay'].includes(MODE)) throw new Error('usage: node capture.cjs <real|clay> [outDir]');
// mẫu xe 3D của bạn (file .glb), đặt trong promo/out/assets/cars (hoặc CARS_DIR=...)
const CARS_DIR = path.resolve(process.env.CARS_DIR || path.join(__dirname, '../out/assets/cars'));
const CARS = [
  { id: 'car-911', file: 'porsche_911_gt3rs.glb', name: 'Porsche 911 GT3 RS' },
  { id: 'car-m4c', file: 'bmw_m4_competition.glb', name: 'BMW M4 Competition' },
  { id: 'car-r8', file: 'audi_r8.glb', name: 'Audi R8' },
  { id: 'car-m4gt3', file: 'bmw_m4_gt3.glb', name: 'BMW M4 GT3' },
  { id: 'car-718', file: 'porsche_718_spyder.glb', name: 'Porsche 718 Spyder' },
];
const FR = 1000 / 60;
const MAX = +process.env.MAX_FRAMES || Infinity; // thử nhanh: dừng sau N khung
const K = 1.4; // px CSS trên mỗi px ảnh ra (cửa sổ 1400 px CSS, ảnh 1000 px)

// cửa sổ app 1400x924 px CSS, ảnh ra 1000x660 (đúng khung trong video)
const VW = 1400, VH = 924;
const DIAG = !!process.env.DIAG; // ghi thêm số liệu từng khung (tìm lỗi nháy)

// thư viện mẫu: Valorant (bục giữa) và 4 game khác, mỗi game một mẫu xe của bạn
const now = Date.now();
const storage = {
  'cockpit.perf': { fps: 60, quality: 'medium', showFps: false },
  'cockpit.weather': 'clear',
  'cockpit.daytime': 'night',
  'cockpit.intro': true,
  'cockpit.sfx': false,
  'cockpit.scanPrompted': true,
  'cockpit.garage': CARS.map((c, k) => ({ id: c.id, name: c.name, path: `/promo-assets/cars/${c.file}`, addedAt: k + 1 })),
  'cockpit.library': [
    { id: 'd1', name: 'Valorant', path: 'C:\\Riot Games\\VALORANT.exe', type: 'game', addedAt: 1, lastLaunched: now - 3600e3, car: 'car-m4c' },
    { id: 'd3', name: 'GTA V', path: 'C:\\Games\\GTA5.exe', type: 'game', addedAt: 3, lastLaunched: now - 86400e3, car: 'car-911' },
    { id: 'd5', name: 'Forza Horizon 5', path: 'C:\\Games\\ForzaHorizon5.exe', type: 'game', addedAt: 5, car: 'car-r8' },
    { id: 'd2', name: 'Counter-Strike 2', path: 'C:\\Steam\\cs2.exe', type: 'game', addedAt: 2, car: 'car-m4gt3' },
    { id: 'd4', name: 'Liên Minh Huyền Thoại', path: 'C:\\Riot Games\\LeagueClient.exe', type: 'game', addedAt: 4, car: 'car-718' },
  ],
};

(async () => {
  fs.mkdirSync(path.join(OUT, MODE), { recursive: true });
  const { browser, page } = await B.open({
    w: VW, h: VH,
    storage,
    routes: Object.fromEntries(CARS.map((c) => [`**/promo-assets/cars/${c.file}`, path.join(CARS_DIR, c.file)])),
    css: '.hint,.intro-skip{visibility:hidden !important}',
  });
  const prog = (s) => fs.writeFileSync(path.join(OUT, `progress-${MODE}.txt`), s);
  if (MODE === 'clay') await page.evaluate(() => document.body.classList.add('__clayui'));
  const step = async (ms) => {
    if (MODE === 'clay') await page.evaluate(() => window.__clay(true)); // phủ cả vật mới hiện ra
    await B.step(page, ms);
  };

  // chạy thời gian ảo theo nhịp thật trong lúc app tải, tới khi chuyến bay mở đầu bắt đầu
  // (app hẹn giờ ~10 giây cho chuyến bay → bắt đúng lúc đó)
  let flyAt = null;
  for (let n = 0; flyAt === null; n++) {
    if (n > 20000) throw new Error('không thấy chuyến bay mở đầu');
    flyAt = await page.evaluate(async () => {
      await __vt.step(1000 / 60);
      const e = __vt.log.find(([, ms]) => ms > 8000 && ms < 11000);
      return e ? e[0] + e[1] - 10000 : null;
    });
    if (n % 30 === 0) prog(`đang tải… ${n}`);
    await B.sleep(8);
  }

  // bỏ qua đoạn trên cao (ban đêm tối đen), vào thẳng lúc nhìn thấy hồ bơi
  while ((await B.vnow(page)) < flyAt + 4400 - 260) await step(250);
  const rest = flyAt + 4400 - (await B.vnow(page));
  if (rest > 0) await step(rest);

  const frames = [];
  let i = 0, fixes = 0;
  const diag = () => page.evaluate(() => {
    const st = window.__st(), sc = st.scene, gl = st.gl;
    let lights = 0, env = 0, n = 0;
    sc.traverse((o) => {
      if (o.isLight && o.visible) lights += o.intensity;
      const m = o.material;
      if (o.isMesh && m && !Array.isArray(m) && m.isMeshStandardMaterial && m.envMap) { env += m.envMapIntensity; n++; }
    });
    return { lum: window.__lum(), lights: +lights.toFixed(3), envI: +sc.environmentIntensity.toFixed(4), matEnv: n ? +(env / n).toFixed(4) : 0,
      envId: sc.environment?.uuid?.slice(0, 6), progs: gl.info.programs?.length, calls: gl.info.render.calls, tm: gl.toneMapping };
  });
  const shot = async (tag) => {
    // khung đen lẻ (NaN loé lên trong bộ hậu kỳ): vẽ lại đúng thời điểm đó, tối đa 2 lần
    let fixed = 0;
    if (tag !== 'fly' || i > 20) {
      for (let r = 0; r < 2; r++) {
        if ((await page.evaluate(() => window.__lum())) > 1.5) break;
        fixes++; fixed++;
        await page.evaluate(() => { if (window.__clayOn) window.__clay(true); window.__st().advance(__vt.t / 1000); });
      }
    }
    await page.screenshot({ path: path.join(OUT, MODE, `${String(i).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 93 });
    frames.push({ i, t: await B.vnow(page), tag, ...(DIAG ? { fixed, ...(await diag()) } : {}) });
    if (DIAG) fs.writeFileSync(path.join(OUT, `frames-${MODE}.json`), JSON.stringify({ flyAt, frames }));
    i++;
    if (i >= MAX) throw Object.assign(new Error('MAX_FRAMES'), { stop: true });
    if (i % 10 === 0) prog(`${i} ${tag} sửa-đen=${fixes} ${new Date().toISOString()}`);
  };
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  // 1. bay: nhanh 1,35x lúc lướt hồ, tăng lên 3,2x đoạn chậm cuối trong gara tối
  await shot('fly');
  for (;;) {
    const ft = ((await B.vnow(page)) - flyAt) / 1000;
    if (ft >= 10) break;
    const sp = 1.35 + (3.2 - 1.35) * smooth(6.4, 7.2, ft);
    const dt = Math.min(sp * FR, flyAt + 10000 - (await B.vnow(page)) + 0.001);
    await step(Math.max(dt, 0.5));
    await shot('fly');
  }
  // 2. màn đèn rọi (4,2 giây) ở 1,25x
  const introAt = flyAt + 10000;
  while (((await B.vnow(page)) - introAt) / 1000 < 4.45) { await step(1.25 * FR); await shot('intro'); }
  // 3. kéo chuột trên sàn: camera xoay quanh xe, thả tay còn trôi
  const x0 = 520 * K, y0 = 330 * K, dist = 440 * K, N = 84;
  await page.mouse.move(x0, y0);
  await step(FR); await shot('orbit');
  await page.mouse.down();
  for (let j = 1; j <= N; j++) {
    const e = smooth(0, 1, j / N);
    await page.mouse.move(x0 - dist * e, y0 + 20 * K * e);
    await step(FR); await shot('orbit');
  }
  await page.mouse.up();
  for (let j = 0; j < 30; j++) { await step(FR); await shot('orbit'); }
  // 4. bấm CHƠI
  await page.mouse.move(68 * K, 527 * K);
  await step(FR); await shot('orbit');
  // bấm Enter (= nút CHƠI của game đang chọn); lượt clay ẩn giao diện nên không bấm chuột vào nút được,
  // hai lượt cùng dùng phím để giống hệt nhau
  await page.keyboard.press('Enter');
  const launchT = await B.vnow(page);
  for (let j = 0; j < 236; j++) { await step(FR); await shot('launch'); }

  fs.writeFileSync(path.join(OUT, `frames-${MODE}.json`), JSON.stringify({ flyAt, introAt, launchT, frames }));
  prog(`xong ${i} khung, sửa-đen=${fixes}`);
  await browser.close();
})().catch((e) => {
  if (e.stop) { console.log('dừng thử ở', MAX, 'khung'); process.exit(0); }
  console.error(e);
  process.exit(1);
});
