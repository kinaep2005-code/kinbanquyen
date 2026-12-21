// Ghép khung 1080x1920: bố cục (layout.html) + 2 khung hình quay (clay ở trên, real ở dưới) + chữ theo đoạn.
// Dùng: node compose.cjs <layout.html> <config.json> <thư mục cut> <thư mục ra> [khung,khung,...]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const [layout, configPath, cut, out, only] = process.argv.slice(2).map((a, i) => (i < 4 ? path.resolve(a) : a));
fs.mkdirSync(out, { recursive: true });
const FONTS = path.resolve(__dirname, '../../node_modules/@fontsource/barlow-condensed/files');
const VI = 'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB';
const fontCss = [600, 700, 800].map((w) =>
  `@font-face{font-family:BC;font-weight:${w};src:url(file://${FONTS}/barlow-condensed-vietnamese-${w}-normal.woff2) format('woff2');unicode-range:${VI}}` +
  `@font-face{font-family:BC;font-weight:${w};src:url(file://${FONTS}/barlow-condensed-latin-${w}-normal.woff2) format('woff2')}`).join('\n');

(async () => {
  const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const J = JSON.parse(fs.readFileSync(path.join(cut, 'frames.json'), 'utf8'));
  const tags = J.frames.map((f) => f.tag);
  const total = tags.length;
  // mỗi chú thích bắt đầu ở khung đầu tiên của đoạn tương ứng; chú thích đầu hiện sẵn ngay khung 0
  const caps = cfg.captions.map((c, k) => ({ ...c, from: k === 0 ? 0 : Math.max(0, tags.indexOf(c.tag)), instant: k === 0 }));
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1080, height: 1920 } });
  await p.goto('file://' + layout);
  await p.addStyleTag({ content: fontCss });
  await p.evaluate(() => document.fonts.ready);
  await p.evaluate(({ cut, total, caps, text }) => {
    const pad = (i) => String(i).padStart(4, '0');
    window.setup({ total, caps, flashes: [], text, clay: (f) => `file://${cut}/clay/${pad(f)}.jpg`, real: (f) => `file://${cut}/real/${pad(f)}.jpg` });
  }, { cut, total, caps, text: cfg.text });
  await p.evaluate(() => document.fonts.ready);
  const list = only ? only.split(',').map(Number) : [...Array(total).keys()];
  const t0 = Date.now();
  for (const f of list) {
    await p.evaluate((f) => window.frame(f), f);
    await p.screenshot({ path: path.join(out, `${String(f).padStart(4, '0')}.png`) });
    if (f % 60 === 0) process.stdout.write(`\r  ghép ${f}/${total}`);
  }
  console.log(`\r  ghép xong ${list.length} khung trong ${((Date.now() - t0) / 1000).toFixed(0)} giây`);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
