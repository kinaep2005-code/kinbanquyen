// Quay video "biệt thự" ban ngày, 12 giây, 60 khung/giây: camera bay một mạch từ trên cao quanh biệt thự,
// hạ xuống hồ bơi, qua khe cửa kính vào gara, dừng trước xe bục giữa dưới dàn đèn rọi (đường bay: path.cjs).
// Cách dùng: node capture.cjs <real|clay> <thư mục ra>   (real = app thật, clay = mô hình đất sét)
const fs = require('fs');
const path = require('path');
const B = require('../lib/browser.cjs');
const P = require('./path.cjs');

const MODE = process.argv[2];
const OUT = path.resolve(process.argv[3] || path.join(__dirname, '../out/villa-cap'));
if (!['real', 'clay'].includes(MODE)) throw new Error('usage: node capture.cjs <real|clay> [outDir]');
const FR = 1000 / 60;
const N = Math.round(P.DUR * 60);
const MAX = +process.env.MAX_FRAMES || Infinity;

// mẫu xe 3D của bạn, giống video Cockpit (BMW M4 Competition ở bục giữa)
const CARS_DIR = path.resolve(process.env.CARS_DIR || path.join(__dirname, '../out/assets/cars'));
const CARS = [
  { id: 'car-911', file: 'porsche_911_gt3rs.glb', name: 'Porsche 911 GT3 RS' },
  { id: 'car-m4c', file: 'bmw_m4_competition.glb', name: 'BMW M4 Competition' },
  { id: 'car-r8', file: 'audi_r8.glb', name: 'Audi R8' },
  { id: 'car-m4gt3', file: 'bmw_m4_gt3.glb', name: 'BMW M4 GT3' },
  { id: 'car-718', file: 'porsche_718_spyder.glb', name: 'Porsche 718 Spyder' },
];
const now = Date.now();
const storage = {
  'cockpit.perf': { fps: 60, quality: 'medium', showFps: false },
  'cockpit.weather': 'sunny', // nắng đẹp ban ngày
  'cockpit.daytime': 'day',
  'cockpit.intro': false, // vào thẳng gara, camera do kịch bản này điều khiển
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
  const prog = (s) => fs.writeFileSync(path.join(OUT, `progress-${MODE}.txt`), s);
  const { browser, page } = await B.open({
    w: 1400, h: 924,
    storage,
    routes: Object.fromEntries(CARS.map((c) => [`**/promo-assets/cars/${c.file}`, path.join(CARS_DIR, c.file)])),
    css: '.hint,.intro-skip{visibility:hidden !important}',
  });
  if (MODE === 'clay') await page.evaluate(() => document.body.classList.add('__clayui'));

  // tải biệt thự + xe: cho thời gian ảo chạy theo nhịp thật tới khi cảnh đứng yên, rồi thêm 25 giây ảo để
  // khu vườn chụp xong ánh phản chiếu môi trường (chụp lúc 6 và 16 giây sau khi dựng xong)
  const count = () => page.evaluate(() => { let n = 0; window.__st().scene.traverse(() => n++); return n; });
  let last = -1, still = 0;
  for (let i = 0; still < 30; i++) {
    if (i > 3000) throw new Error('tải quá lâu');
    await B.step(page, 100);
    await B.sleep(120);
    const n = await count();
    still = n === last ? still + 1 : 0;
    last = n;
    if (i % 10 === 0) prog(`đang tải… ${n} vật thể`);
  }
  for (let i = 0; i < 100; i++) { await B.step(page, 250); if (i % 10 === 0) prog(`đang chuẩn bị… ${i}/100`); }

  // đồng hồ của nước / thác / lửa (TIME, cộng dt mỗi khung) đặt theo số khung: hai lượt quay khớp nhau, và quay
  // tiếp sau khi bị ngắt (máy khởi động lại) cũng không bị giật vân nước
  await page.evaluate(async () => { window.__water = (await import('/src/showroom/garage/garden/water.ts')).TIME; });
  // kiểm tra đúng là đồng hồ app đang dùng (cùng một module)
  const w0 = await page.evaluate(() => window.__water.value);
  await B.step(page, FR);
  if (Math.abs((await page.evaluate(() => window.__water.value)) - w0) < 1e-6) throw new Error('không nắm được đồng hồ nước của app');
  const step = async (i) => {
    await page.evaluate(([c, clay, w]) => { window.__cam(c); window.__water.value = w; if (clay) window.__clay(true); }, [P.camAt(i / 60), MODE === 'clay', 100 + (i - 1) / 60]);
    await B.step(page, FR);
  };
  // quay tiếp từ khung đã có (nếu lần trước bị ngắt)
  const JSONF = path.join(OUT, `frames-${MODE}.json`);
  const have = fs.readdirSync(path.join(OUT, MODE)).filter((f) => f.endsWith('.jpg')).length;
  const frames = fs.existsSync(JSONF) ? JSON.parse(fs.readFileSync(JSONF, 'utf8')).frames.slice(0, have) : [];
  // FROM=a TO=b: chỉ quay lại các khung [a, b) (vd sau khi sửa một đoạn đường bay), giữ nguyên khung khác
  const from = process.env.FROM ? +process.env.FROM : frames.length;
  const to = process.env.TO ? +process.env.TO : Math.min(N, MAX);
  // vài khung làm nóng ở điểm bắt đầu (bóng đổ, bộ hậu kỳ)
  for (let k = 0; k < 8; k++) await step(from);
  for (let i = from; i < to; i++) {
    await step(i);
    await page.screenshot({ path: path.join(OUT, MODE, `${String(i).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 93 });
    frames[i] = { i, t: i / 60 * 1000, tag: 'villa', lum: +(await page.evaluate(() => window.__lum())).toFixed(1) };
    if (i % 10 === 0) { prog(`${i}/${N} ${new Date().toISOString()}`); fs.writeFileSync(JSONF, JSON.stringify({ frames })); }
  }
  fs.writeFileSync(JSONF, JSON.stringify({ frames }));
  prog(`xong khung ${from}–${to - 1}`);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
