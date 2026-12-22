// Mở app (npm run dev) trong Chromium không màn hình để quay từng khung hình.
// Dựng hình bằng Mesa llvmpipe (CPU, nhiều nhân) và chạy app theo "thời gian ảo" (lib/vt-shim.js):
// mỗi khung cách nhau đúng 1/60 giây dù máy vẽ chậm cỡ nào, nên video ra mượt tuyệt đối.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const SHIM = fs.readFileSync(path.join(__dirname, 'vt-shim.js'), 'utf8');
const BACKENDS = {
  // Mesa llvmpipe: dùng mọi nhân CPU (cần gói libegl-mesa0)
  egl: ['--use-gl=angle', '--use-angle=gl-egl'],
  // dự phòng: SwiftShader có sẵn trong Chromium nhưng chỉ chạy 1 nhân
  swiftshader: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {object} o
 * @param {number} o.w  @param {number} o.h  kích thước cửa sổ app (px CSS)
 * @param {number} o.dsf tỉ lệ điểm ảnh: ảnh chụp ra = w*dsf x h*dsf
 * @param {object} o.storage localStorage đặt sẵn (khoá → giá trị, tự JSON.stringify)
 * @param {object} o.routes đường dẫn URL → file trên máy (vd mẫu xe .glb)
 * @param {string} o.css CSS chèn thêm (ẩn chữ hướng dẫn…)
 */
async function open({ url = 'http://localhost:1420/', w = 1400, h = 788, dsf = 1000 / 1400, storage = {}, routes = {}, css = '', backend = 'egl', log = false } = {}) {
  const browser = await chromium.launch({
    args: [...BACKENDS[backend], '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-gpu-watchdog', '--disable-gpu-process-crash-limit'],
  });
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dsf });
  for (const [pattern, file] of Object.entries(routes)) await ctx.route(pattern, (r) => r.fulfill({ path: file }));
  const init =
    `(() => { const p = ${JSON.stringify(storage)}; for (const k in p) localStorage.setItem(k, JSON.stringify(p[k])); })();\n` +
    (css ? `document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(css)}; document.head.appendChild(s); });\n` : '') +
    SHIM + '\n__vt.engage();';
  await ctx.addInitScript(init);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  if (log) page.on('console', (m) => m.type() === 'error' && console.log('[console]', m.text().slice(0, 300)));
  await page.goto(url);
  await sleep(1500);
  await hook(page);
  return { browser, ctx, page };
}

/** Lấy trạng thái React-Three-Fiber + THREE trong trang; thêm chế độ "đất sét" (mô hình 3D trắng) và đo độ sáng. */
async function hook(page) {
  await page.evaluate(async () => {
    const urls = performance.getEntriesByType('resource').map((e) => e.name);
    const F = await import(urls.find((u) => /deps\/@react-three_fiber\.js/.test(u)));
    const T = await import(urls.find((u) => /deps\/three\.js/.test(u)));
    window.__T = T;
    window.__st = () => [...F._roots.values()][0].store.getState();
    // camera tự điều khiển (quay phim): chạy sau camera của app, trước bộ hậu kỳ vẽ (ưu tiên 0.5)
    // __cam({ pos: [x,y,z], look: [x,y,z], fov }) — null = trả camera cho app. Gắn khi gọi lần đầu (app đã dựng xong).
    window.__camOv = null;
    let camHooked = false;
    window.__cam = (o) => {
      if (!camHooked) {
        const store = [...F._roots.values()][0].store;
        store.getState().internal.subscribe({ current: (st) => {
          const v = window.__camOv;
          if (!v) return;
          const c = st.camera;
          c.position.set(v.pos[0], v.pos[1], v.pos[2]);
          c.lookAt(v.look[0], v.look[1], v.look[2]);
          if (v.fov && Math.abs(c.fov - v.fov) > 1e-6) { c.fov = v.fov; c.updateProjectionMatrix(); }
        } }, 0.5, store);
        camHooked = true;
      }
      window.__camOv = o;
    };
    const clay = {};
    const clayFor = (m) => {
      if (!(m.alphaTest > 0 && m.map)) return (clay[m.side] ??= new T.MeshStandardMaterial({ color: 0xd4d4d4, roughness: 0.82, metalness: 0, side: m.side }));
      // lá cây (ảnh cắt theo alpha): giữ hình lá từ kênh alpha của ảnh, bỏ màu → lá đất sét trắng
      const k = `leaf|${m.side}|${m.alphaTest}|${m.map.uuid}`;
      if (!clay[k]) {
        const c = new T.MeshStandardMaterial({ color: 0xcfcfcf, emissive: 0x5a5a5a, roughness: 0.9, metalness: 0, side: m.side, map: m.map, alphaTest: m.alphaTest });
        c.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#ifdef USE_MAP\n diffuseColor.a *= texture2D( map, vMapUv ).a;\n#endif'); };
        c.customProgramCacheKey = () => 'clay-leaf';
        clay[k] = c;
      }
      return clay[k];
    };
    // đổi sang đất sét: vật liệu đục thông thường; giữ kính, nước, shader riêng và đèn phát sáng
    const ok = (m) => m && !m.isShaderMaterial && !(m.transparent && m.opacity < 0.98) && !(m.transmission > 0) &&
      (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial || (m.isMeshBasicMaterial && m.map)) &&
      !(m.emissive && m.emissiveIntensity > 0.2 && m.emissive.r + m.emissive.g + m.emissive.b > 0.3);
    window.__clay = (on) => {
      window.__clayOn = on;
      window.__st().scene.traverse((o) => {
        if (!o.isMesh) return;
        if (on) {
          if (o.userData.__orig || Array.isArray(o.material) || !ok(o.material)) return;
          o.userData.__orig = o.material;
          o.material = clayFor(o.material);
        } else if (o.userData.__orig) {
          o.material = o.userData.__orig;
          delete o.userData.__orig;
        }
      });
    };
    // độ sáng trung bình 3 hàng điểm ảnh của khung vừa vẽ (0..255)
    window.__lum = () => {
      const g = window.__st().gl.getContext();
      const w = g.drawingBufferWidth, h = g.drawingBufferHeight, px = new Uint8Array(w * 4);
      let t = 0;
      for (const fy of [0.3, 0.55, 0.8]) {
        g.readPixels(0, Math.floor(h * fy), w, 1, g.RGBA, g.UNSIGNED_BYTE, px);
        for (let q = 0; q < px.length; q += 4) t += px[q] + px[q + 1] + px[q + 2];
      }
      return t / (w * 9);
    };
    const st = document.createElement('style');
    st.textContent = 'body.__clayui * { visibility: hidden !important; } body.__clayui canvas { visibility: visible !important; }';
    document.head.appendChild(st);
  });
}

/** tiến thời gian ảo ms mili-giây rồi vẽ một khung */
const step = (page, ms) => page.evaluate((ms) => __vt.step(ms), ms);
const vnow = (page) => page.evaluate(() => __vt.t);

module.exports = { open, hook, step, vnow, sleep };
