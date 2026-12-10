import * as THREE from "three";
import { rng } from "../textures";

/*
 * Ảnh vật liệu vẽ bằng code: mỗi vật liệu có ảnh màu và ảnh độ cao (vẽ song song),
 * ảnh pháp tuyến được suy ra từ độ cao để mặt đá, thớ gỗ, sợi vải có gồ ghề thật dưới ánh đèn.
 * Mọi nét vẽ gần mép được lặp sang mép đối diện để ảnh lát liền không thấy đường nối.
 */

type Ctx = CanvasRenderingContext2D;
export type Pair = { map: THREE.Texture; normalMap: THREE.Texture };

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** vẽ lặp quanh mép để ảnh lát liền */
function wrap(W: number, H: number, x: number, y: number, rad: number, fn: (x: number, y: number) => void) {
  for (const ox of [-W, 0, W])
    for (const oy of [-H, 0, H]) {
      const px = x + ox, py = y + oy;
      if (px + rad < 0 || px - rad > W || py + rad < 0 || py - rad > H) continue;
      fn(px, py);
    }
}

function heightToNormal(hc: HTMLCanvasElement, strength: number) {
  const W = hc.width, H = hc.height;
  const src = hc.getContext("2d")!.getImageData(0, 0, W, H).data;
  const out = canvas(W, H);
  const ctx = out.getContext("2d")!;
  const img = ctx.createImageData(W, H);
  const d = img.data;
  const h = (x: number, y: number) => src[(((y + H) % H) * W + ((x + W) % W)) * 4] / 255;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const dx = (h(x + 1, y - 1) + 2 * h(x + 1, y) + h(x + 1, y + 1) - h(x - 1, y - 1) - 2 * h(x - 1, y) - h(x - 1, y + 1)) * strength;
      const dy = (h(x - 1, y + 1) + 2 * h(x, y + 1) + h(x + 1, y + 1) - h(x - 1, y - 1) - 2 * h(x, y - 1) - h(x + 1, y - 1)) * strength;
      // canvas y đi xuống = v đi lên (ảnh bị lật khi nạp) → đổi dấu theo trục v
      let nx = -dx, ny = dy, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l;
      ny /= l;
      nz /= l;
      const i = (y * W + x) * 4;
      d[i] = (nx * 0.5 + 0.5) * 255;
      d[i + 1] = (ny * 0.5 + 0.5) * 255;
      d[i + 2] = (nz * 0.5 + 0.5) * 255;
      d[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return out;
}

function toTex(c: HTMLCanvasElement, srgb: boolean, meters: [number, number]) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.repeat.set(1 / meters[0], 1 / meters[1]);
  return t;
}

/** vẽ cặp ảnh màu + độ cao, trả về map + normalMap (lặp mỗi `meters` mét) */
function pair(W: number, H: number, meters: [number, number], strength: number, seed: number, draw: (a: Ctx, h: Ctx, r: () => number) => void): Pair {
  const ac = canvas(W, H), hc = canvas(W, H);
  const a = ac.getContext("2d")!, h = hc.getContext("2d")!;
  h.fillStyle = "rgb(128,128,128)";
  h.fillRect(0, 0, W, H);
  draw(a, h, rng(seed));
  return { map: toTex(ac, true, meters), normalMap: toTex(heightToNormal(hc, strength), false, meters) };
}

const rgba = (r: number, g: number, b: number, a: number) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
const grey = (v: number, a: number) => rgba(v, v, v, a);

function blobs(c: Ctx, r: () => number, W: number, H: number, n: number, r0: number, r1: number, col: () => string) {
  for (let i = 0; i < n; i++) {
    const rad = r0 + r() * (r1 - r0), x = r() * W, y = r() * H, cs = col();
    wrap(W, H, x, y, rad, (px, py) => {
      const g = c.createRadialGradient(px, py, 0, px, py, rad);
      g.addColorStop(0, cs);
      g.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = g;
      c.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    });
  }
}
function dots(c: Ctx, r: () => number, W: number, H: number, n: number, s0: number, s1: number, col: () => string) {
  for (let i = 0; i < n; i++) {
    c.fillStyle = col();
    const s = s0 + r() * (s1 - s0);
    c.fillRect(r() * W, r() * H, s, s);
  }
}
/** nhiễu hạt mịn bằng ImageData (nhanh hơn vẽ từng chấm) */
function grain(c: Ctx, W: number, H: number, amt: number, r: () => number, mono = true) {
  const img = c.getImageData(0, 0, W, H), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const k = (r() - 0.5) * amt;
    d[i] += k;
    d[i + 1] += mono ? k : (r() - 0.5) * amt;
    d[i + 2] += mono ? k : (r() - 0.5) * amt;
  }
  c.putImageData(img, 0, 0);
}

/* ---------- từng vật liệu ---------- */

/** đá vôi mài mờ màu kem: vân mây, mảnh vỏ hoá thạch, lỗ rỗ li ti */
function limestone(): Pair {
  const W = 1024;
  return pair(W, W, [2, 2], 2.2, 201, (a, h, r) => {
    a.fillStyle = "#d8d1c2";
    a.fillRect(0, 0, W, W);
    blobs(a, r, W, W, 260, 30, 160, () => (r() < 0.5 ? rgba(170, 158, 138, 0.09) : rgba(246, 242, 232, 0.1)));
    blobs(h, r, W, W, 120, 60, 200, () => grey(r() < 0.5 ? 110 : 150, 0.25));
    // vân mảnh chạy chéo
    for (let i = 0; i < 26; i++) {
      let x = r() * W, y = r() * W;
      const ang = -0.4 + r() * 0.3;
      a.strokeStyle = rgba(185, 172, 150, 0.12 + r() * 0.1);
      a.lineWidth = 0.6 + r() * 1.4;
      a.beginPath();
      a.moveTo(x, y);
      for (let k = 0; k < 14; k++) {
        x += Math.cos(ang) * 22 + (r() - 0.5) * 10;
        y += Math.sin(ang) * 22 + (r() - 0.5) * 10;
        a.lineTo(x, y);
      }
      a.stroke();
    }
    // mảnh vỏ hoá thạch: cung sáng nhỏ
    for (let i = 0; i < 420; i++) {
      const x = r() * W, y = r() * W, s = 1.5 + r() * 4, ang = r() * 6.28;
      wrap(W, W, x, y, s, (px, py) => {
        a.strokeStyle = rgba(240, 234, 220, 0.35 + r() * 0.3);
        a.lineWidth = 0.8 + r();
        a.beginPath();
        a.arc(px, py, s, ang, ang + 1.2 + r() * 1.5);
        a.stroke();
        h.strokeStyle = grey(160, 0.6);
        h.beginPath();
        h.arc(px, py, s, ang, ang + 1.4);
        h.stroke();
      });
    }
    // lỗ rỗ
    for (let i = 0; i < 1100; i++) {
      const x = r() * W, y = r() * W, s = 0.4 + Math.pow(r(), 4) * 2.2;
      wrap(W, W, x, y, s, (px, py) => {
        a.fillStyle = rgba(130, 118, 100, 0.32);
        a.beginPath();
        a.arc(px, py, s, 0, 6.28);
        a.fill();
        h.fillStyle = grey(70, 0.8);
        h.beginPath();
        h.arc(px, py, s, 0, 6.28);
        h.fill();
      });
    }
    grain(a, W, W, 14, r);
    grain(h, W, W, 22, r);
  });
}

/** đá granite xám than mặt khò lửa (viền hồ, bậc, hố ngồi): hạt tinh thể, mặt sần */
function granite(): Pair {
  const W = 512;
  return pair(W, W, [0.9, 0.9], 3.2, 203, (a, h, r) => {
    a.fillStyle = "#3d3e41";
    a.fillRect(0, 0, W, W);
    blobs(a, r, W, W, 120, 10, 60, () => (r() < 0.5 ? rgba(20, 20, 22, 0.25) : rgba(90, 90, 94, 0.15)));
    dots(a, r, W, W, 16000, 1, 3, () => {
      const v = r();
      return v < 0.55 ? rgba(15, 15, 17, 0.7) : v < 0.9 ? rgba(110, 110, 114, 0.6) : rgba(200, 198, 194, 0.7);
    });
    dots(h, r, W, W, 30000, 1, 3, () => grey(r() * 255, 0.5));
    blobs(h, r, W, W, 200, 4, 18, () => grey(r() < 0.5 ? 70 : 190, 0.35));
    grain(h, W, W, 50, r);
    grain(a, W, W, 16, r);
  });
}

/** đá đen gân sóng ngang (mặt đứng các tầng nước) */
function ribbed(): Pair {
  const W = 512;
  return pair(W, W, [1.2, 1.2], 4.5, 205, (a, h, r) => {
    a.fillStyle = "#26272a";
    a.fillRect(0, 0, W, W);
    const tau = (Math.PI * 2) / W;
    const rows = 48;
    const dy = W / rows;
    for (let row = 0; row < rows; row++) {
      const y = row * dy;
      const p1 = r() * 6.28, p2 = r() * 6.28, k1 = 1 + Math.floor(r() * 3), k2 = 4 + Math.floor(r() * 5), amp = 1.5 + r() * 2.2;
      const yy = (px: number) => y + Math.sin(px * tau * k1 + p1) * amp + Math.sin(px * tau * k2 + p2) * 0.8;
      // sống gân: dải sáng ở giữa, tối ở rãnh
      for (let s = 0; s < 5; s++) {
        const off = (s - 2) * (dy / 5);
        const v = Math.cos(((s - 2) / 2.5) * Math.PI * 0.5);
        h.strokeStyle = grey(60 + v * 170, 1);
        a.strokeStyle = rgba(30 + v * 28, 31 + v * 28, 34 + v * 30, 1);
        h.lineWidth = a.lineWidth = dy / 5 + 0.8;
        for (const c of [h, a]) {
          c.beginPath();
          for (let px = 0; px <= W; px += 4) {
            const py = yy(px) + off;
            if (px === 0) c.moveTo(px, py);
            else c.lineTo(px, py);
          }
          c.stroke();
        }
      }
    }
    // mép trên dưới lặp lại để liền ảnh
    a.drawImage(a.canvas, 0, W - 6, W, 6, 0, -6, W, 6);
    dots(a, r, W, W, 6000, 1, 2, () => rgba(160, 160, 168, r() * 0.25));
    grain(h, W, W, 26, r);
    grain(a, W, W, 10, r);
  });
}

/** bê tông đổ khuôn ván: vệt ván ngang, lỗ khí, loang màu; lỗ ty ở đúng vị trí mỗi tấm 2.4 × 1.2 m */
function concrete(): Pair {
  const W = 1024, H = 512;
  return pair(W, H, [2.4, 1.2], 2.4, 207, (a, h, r) => {
    a.fillStyle = "#c4beb3";
    a.fillRect(0, 0, W, H);
    blobs(a, r, W, H, 220, 40, 160, () => (r() < 0.55 ? rgba(150, 142, 130, 0.06) : rgba(225, 220, 210, 0.07)));
    // ván khuôn: dải ngang 10 cm lệch màu, thớ gỗ in vào mặt
    const bh = H / 12;
    for (let b = 0; b < 12; b++) {
      const v = (r() - 0.5) * 12;
      a.fillStyle = rgba(128 + v, 122 + v, 112 + v, 0.08);
      a.fillRect(0, b * bh, W, bh);
      h.fillStyle = grey(128 + (r() - 0.5) * 30, 0.6);
      h.fillRect(0, b * bh, W, bh);
      h.fillStyle = grey(70, 0.8);
      h.fillRect(0, b * bh, W, 1.5);
      for (let k = 0; k < 18; k++) {
        const gy = b * bh + r() * bh;
        h.strokeStyle = grey(r() < 0.5 ? 100 : 160, 0.5);
        h.lineWidth = 1;
        h.beginPath();
        h.moveTo(0, gy);
        for (let x = 0; x <= W; x += 64) h.lineTo(x, gy + Math.sin(x * 0.01 + k) * 2);
        h.stroke();
      }
    }
    // lỗ khí li ti
    for (let i = 0; i < 1600; i++) {
      const x = r() * W, y = r() * H, s = 0.7 + Math.pow(r(), 3) * 3;
      a.fillStyle = rgba(90, 85, 78, 0.6);
      a.beginPath();
      a.arc(x, y, s, 0, 6.28);
      a.fill();
      h.fillStyle = grey(30, 0.9);
      h.beginPath();
      h.arc(x, y, s, 0, 6.28);
      h.fill();
    }
    // lỗ ty: 3 × 2 lỗ tròn có nắp nhựa xám
    for (const fx of [0.125, 0.5, 0.875])
      for (const fy of [0.25, 0.75]) {
        const x = fx * W, y = fy * H;
        a.fillStyle = "rgba(92,88,82,0.9)";
        a.beginPath();
        a.arc(x, y, 7, 0, 6.28);
        a.fill();
        a.fillStyle = "rgba(150,146,140,1)";
        a.beginPath();
        a.arc(x, y, 4.5, 0, 6.28);
        a.fill();
        h.fillStyle = grey(20, 1);
        h.beginPath();
        h.arc(x, y, 7, 0, 6.28);
        h.fill();
        h.fillStyle = grey(90, 1);
        h.beginPath();
        h.arc(x, y, 4.5, 0, 6.28);
        h.fill();
      }
    // vệt nước mưa chảy dọc
    for (let i = 0; i < 40; i++) {
      const x = r() * W, len = 60 + r() * 300;
      const g = a.createLinearGradient(0, 0, 0, len);
      g.addColorStop(0, "rgba(110,104,96,0.12)");
      g.addColorStop(1, "rgba(110,104,96,0)");
      a.fillStyle = g;
      a.fillRect(x, 0, 2 + r() * 8, len);
    }
    grain(a, W, H, 16, r);
    grain(h, W, H, 30, r);
  });
}

/** gỗ teak dầu: thớ dọc theo u, mắt gỗ, ánh vàng mật ong */
function teak(dark = false): Pair {
  const W = 1024, H = 256;
  return pair(W, H, [1.6, 0.4], 1.6, dark ? 213 : 211, (a, h, r) => {
    const base = dark ? [120, 88, 62] : [182, 146, 108];
    a.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`;
    a.fillRect(0, 0, W, H);
    blobs(a, r, W, H, 80, 20, 90, () => (r() < 0.5 ? rgba(base[0] * 0.7, base[1] * 0.7, base[2] * 0.7, 0.2) : rgba(base[0] * 1.2, base[1] * 1.2, base[2] * 1.15, 0.15)));
    for (let i = 0; i < 260; i++) {
      const y = r() * H;
      const dk = r() < 0.6;
      a.strokeStyle = dk ? rgba(base[0] * 0.55, base[1] * 0.5, base[2] * 0.45, 0.12 + r() * 0.22) : rgba(base[0] * 1.25, base[1] * 1.2, base[2] * 1.15, 0.1 + r() * 0.15);
      h.strokeStyle = grey(dk ? 90 : 165, 0.5);
      a.lineWidth = h.lineWidth = 0.6 + r() * 1.6;
      const ph = r() * 6.28, amp = 1 + r() * 4, fq = (2 * Math.PI * (1 + Math.floor(r() * 3))) / W;
      for (const c of [a, h]) {
        c.beginPath();
        for (let x = 0; x <= W; x += 16) {
          const yy = y + Math.sin(x * fq + ph) * amp;
          if (x === 0) c.moveTo(x, yy);
          else c.lineTo(x, yy);
        }
        c.stroke();
      }
    }
    // mắt gỗ
    for (let i = 0; i < 4; i++) {
      const x = r() * W, y = r() * H;
      wrap(W, H, x, y, 30, (px, py) => {
        for (let k = 0; k < 6; k++) {
          a.strokeStyle = rgba(base[0] * 0.5, base[1] * 0.45, base[2] * 0.4, 0.25);
          a.beginPath();
          a.ellipse(px, py, 4 + k * 4, 2 + k * 1.5, 0, 0, 6.28);
          a.stroke();
        }
      });
    }
    grain(a, W, H, 10, r);
    grain(h, W, H, 20, r);
  });
}

/** vải dệt ngoài trời (Sunbrella): sợi đan chéo */
function fabric(): Pair {
  const W = 256;
  return pair(W, W, [0.12, 0.12], 2.5, 217, (a, h, r) => {
    a.fillStyle = "#f2efe8";
    a.fillRect(0, 0, W, W);
    const s = 4;
    for (let y = 0; y < W; y += s)
      for (let x = 0; x < W; x += s) {
        const over = ((x / s + y / s) % 2) === 0;
        const v = 128 + (over ? 60 : -60);
        const g = h.createLinearGradient(x, y, over ? x + s : x, over ? y : y + s);
        g.addColorStop(0, grey(v - 40, 1));
        g.addColorStop(0.5, grey(v + 20, 1));
        g.addColorStop(1, grey(v - 40, 1));
        h.fillStyle = g;
        h.fillRect(x, y, s, s);
        a.fillStyle = rgba(0, 0, 0, over ? 0.02 : 0.07);
        a.fillRect(x, y, s, s);
      }
    grain(a, W, W, 10, r);
  });
}

/** đất phủ vỏ thông vụn trong bồn cây */
function mulch(): Pair {
  const W = 512;
  return pair(W, W, [0.8, 0.8], 3, 219, (a, h, r) => {
    a.fillStyle = "#2a1f17";
    a.fillRect(0, 0, W, W);
    for (let i = 0; i < 2600; i++) {
      const x = r() * W, y = r() * W, l = 4 + r() * 12, w = 2 + r() * 4, ang = r() * 6.28;
      const v = r();
      wrap(W, W, x, y, l, (px, py) => {
        for (const [c, col] of [[a, rgba(70 + v * 60, 45 + v * 40, 28 + v * 25, 1)], [h, grey(90 + r() * 140, 1)]] as const) {
          c.save();
          c.translate(px, py);
          c.rotate(ang);
          c.fillStyle = col;
          c.fillRect(-l / 2, -w / 2, l, w);
          c.restore();
        }
      });
    }
  });
}

/** sỏi cuội trắng xám rải quanh gốc cây */
function pebbles(): Pair {
  const W = 512;
  return pair(W, W, [0.6, 0.6], 4, 221, (a, h, r) => {
    a.fillStyle = "#4a4743";
    a.fillRect(0, 0, W, W);
    h.fillStyle = grey(30, 1);
    h.fillRect(0, 0, W, W);
    for (let i = 0; i < 1800; i++) {
      const x = r() * W, y = r() * W, rx = 4 + r() * 9, ry = rx * (0.6 + r() * 0.35), ang = r() * 6.28;
      const v = 150 + r() * 90;
      wrap(W, W, x, y, rx, (px, py) => {
        const g = a.createRadialGradient(px - rx * 0.3, py - ry * 0.3, 0, px, py, rx);
        g.addColorStop(0, rgba(v + 10, v + 6, v, 1));
        g.addColorStop(1, rgba(v * 0.6, v * 0.58, v * 0.55, 1));
        a.fillStyle = g;
        a.beginPath();
        a.ellipse(px, py, rx, ry, ang, 0, 6.28);
        a.fill();
        const gh = h.createRadialGradient(px, py, 0, px, py, rx);
        gh.addColorStop(0, grey(255, 1));
        gh.addColorStop(1, grey(60, 1));
        h.fillStyle = gh;
        h.beginPath();
        h.ellipse(px, py, rx, ry, ang, 0, 6.28);
        h.fill();
      });
    }
  });
}

/** thảm cây bụi phủ đồi */
function scrub(): Pair {
  const W = 1024;
  return pair(W, W, [7, 7], 2, 223, (a, h, r) => {
    a.fillStyle = "#3a4a2c";
    a.fillRect(0, 0, W, W);
    blobs(a, r, W, W, 260, 40, 140, () => (r() < 0.5 ? rgba(95, 82, 58, 0.35) : rgba(26, 38, 20, 0.4)));
    for (let i = 0; i < 30000; i++) {
      const x = r() * W, y = r() * W, ang = r() * 6.28, l = 5 + r() * 6;
      const col = `hsla(${70 + r() * 50},${20 + r() * 30}%,${16 + r() * 40}%,0.8)`;
      const hv = grey(80 + r() * 175, 0.8);
      for (const [c, cl] of [[a, col], [h, hv]] as const) {
        c.save();
        c.translate(x, y);
        c.rotate(ang);
        c.fillStyle = cl;
        c.fillRect(-l / 2, -1.2, l, 2.4);
        c.restore();
      }
    }
  });
}

/** vỏ bạch đàn: trắng kem, mảng bong nâu vàng / xám xanh, vết nứt dọc */
function eucBark(): Pair {
  const W = 256, H = 512;
  return pair(W, H, [1, 1.5], 3, 225, (a, h, r) => {
    a.fillStyle = "#e0dace";
    a.fillRect(0, 0, W, H);
    for (let i = 0; i < 160; i++) {
      const x = r() * W, y = r() * H, rx = 6 + r() * 26, ry = 20 + r() * 80, ang = (r() - 0.5) * 0.3;
      const tone = r() < 0.5 ? rgba(176, 146, 104, 0.3 + r() * 0.35) : rgba(142, 154, 142, 0.25 + r() * 0.3);
      const hv = grey(r() < 0.5 ? 100 : 165, 0.6);
      wrap(W, H, x, y, ry, (px, py) => {
        for (const [c, cl] of [[a, tone], [h, hv]] as const) {
          c.fillStyle = cl;
          c.beginPath();
          c.ellipse(px, py, rx, ry, ang, 0, 6.28);
          c.fill();
        }
      });
    }
    for (let i = 0; i < 380; i++) {
      const x = r() * W, y = r() * H, l = 10 + r() * 60;
      a.fillStyle = rgba(90, 80, 70, r() * 0.25);
      a.fillRect(x, y, 1, l);
      h.fillStyle = grey(40, 0.7);
      h.fillRect(x, y, 1.2, l);
    }
    grain(h, W, H, 30, r);
  });
}

/** vỏ ô liu: xám nâu sần sùi, nứt dọc sâu */
function oliveBark(): Pair {
  const W = 256, H = 512;
  return pair(W, H, [0.6, 1], 5, 227, (a, h, r) => {
    a.fillStyle = "#8c8272";
    a.fillRect(0, 0, W, H);
    for (let i = 0; i < 220; i++) {
      const x = r() * W, y = r() * H, l = 30 + r() * 140, w = 2 + r() * 5;
      wrap(W, H, x, y, l, (px, py) => {
        a.fillStyle = rgba(55, 48, 40, 0.55);
        a.fillRect(px, py, w, l);
        h.fillStyle = grey(20, 1);
        h.fillRect(px, py, w, l);
      });
    }
    blobs(a, r, W, H, 80, 8, 40, () => (r() < 0.5 ? rgba(140, 140, 120, 0.25) : rgba(60, 70, 50, 0.25)));
    grain(h, W, H, 60, r);
    grain(a, W, H, 20, r);
  });
}

/* ---------- lá (ảnh có kênh trong suốt) ---------- */
function leafTex(W: number, H: number, seed: number, draw: (c: Ctx, r: () => number) => void) {
  const c = canvas(W, H);
  const x = c.getContext("2d")!;
  draw(x, rng(seed));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** một chiếc lá hình mác có gân giữa, tô chuyển sắc */
function leaf(c: Ctx, x: number, y: number, len: number, wid: number, ang: number, col: [number, number, number], curve = 0) {
  c.save();
  c.translate(x, y);
  c.rotate(ang);
  const g = c.createLinearGradient(0, -wid, 0, wid);
  g.addColorStop(0, `hsl(${col[0]},${col[1]}%,${col[2] * 0.82}%)`);
  g.addColorStop(0.5, `hsl(${col[0]},${col[1]}%,${Math.min(95, col[2] * 1.12)}%)`);
  g.addColorStop(1, `hsl(${col[0]},${col[1]}%,${col[2] * 0.7}%)`);
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(0, 0);
  c.quadraticCurveTo(len * 0.35, -wid * 1.25 + curve, len, curve * 2);
  c.quadraticCurveTo(len * 0.35, wid * 1.25 + curve, 0, 0);
  c.fill();
  c.strokeStyle = `hsla(${col[0]},${col[1] * 0.6}%,${Math.min(95, col[2] * 1.3)}%,0.55)`;
  c.lineWidth = Math.max(0.6, wid * 0.12);
  c.beginPath();
  c.moveTo(0, 0);
  c.quadraticCurveTo(len * 0.5, curve, len * 0.95, curve * 2);
  c.stroke();
  c.restore();
}

function twig(c: Ctx, pts: [number, number][], w: number, col: string) {
  c.strokeStyle = col;
  c.lineWidth = w;
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
  c.stroke();
}

/** cành bạch đàn rủ: cuống mảnh, lá mác dài thõng xuống (ảnh dọc, gốc ở trên) */
function eucLeaves() {
  return leafTex(512, 512, 231, (c, r) => {
    for (let s = 0; s < 5; s++) {
      const x0 = 60 + s * 95 + (r() - 0.5) * 30;
      const pts: [number, number][] = [];
      for (let k = 0; k <= 8; k++) pts.push([x0 + Math.sin(k * 0.7 + s) * 14, 10 + k * 58]);
      twig(c, pts, 2.2, "rgba(120,90,70,0.9)");
      for (let k = 1; k < 26; k++) {
        const t = k / 26, p = pts[Math.min(7, Math.floor(t * 8))];
        const side = k % 2 ? 1 : -1;
        const hue = 88 + r() * 25, sat = 12 + r() * 16, l = 44 + r() * 28;
        leaf(c, p[0], p[1] + (t * 8 - Math.floor(t * 8)) * 58, 60 + r() * 40, 7 + r() * 4, Math.PI / 2 + side * (0.25 + r() * 0.35), [hue, sat, l], side * 3);
      }
    }
  });
}

/** lá cây bụi nhỏ dày (ảnh tròn) */
function shrubLeaves(hue: number, sat: number, lum: number, seed: number) {
  return leafTex(512, 512, seed, (c, r) => {
    for (let i = 0; i < 900; i++) {
      const a = r() * 6.28, d = Math.sqrt(r()) * 225;
      const x = 256 + Math.cos(a) * d, y = 256 + Math.sin(a) * d;
      const dark = 1 - (d / 225) * 0.15 + (r() - 0.5) * 0.3;
      leaf(c, x, y, 14 + r() * 12, 4 + r() * 3, r() * 6.28, [hue + (r() - 0.5) * 22, sat + (r() - 0.5) * 14, lum * dark], 0);
    }
  });
}

/** lá ô liu: hẹp dài, mặt trên xanh xám, mặt dưới bạc */
function oliveLeaves() {
  return leafTex(512, 512, 233, (c, r) => {
    for (let s = 0; s < 14; s++) {
      const a0 = r() * 6.28, x0 = 256 + Math.cos(a0) * 80 * r(), y0 = 256 + Math.sin(a0) * 80 * r();
      const a1 = a0 + (r() - 0.5);
      const x1 = x0 + Math.cos(a1) * 180, y1 = y0 + Math.sin(a1) * 180;
      twig(c, [[x0, y0], [x1, y1]], 1.6, "rgba(90,80,64,0.9)");
      for (let k = 0; k < 18; k++) {
        const t = k / 18, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
        const silver = r() < 0.4;
        leaf(c, x, y, 34 + r() * 18, 3.2 + r() * 1.5, a1 + (k % 2 ? 1 : -1) * (0.5 + r() * 0.4), silver ? [70, 8, 78] : [80, 14, 46 + r() * 14], 0);
      }
    }
  });
}

/** lá hoàng dương: nhỏ tròn xanh đậm bóng, rất dày */
function boxLeaves() {
  return leafTex(256, 256, 235, (c, r) => {
    for (let i = 0; i < 1400; i++) {
      const a = r() * 6.28, d = Math.sqrt(r()) * 120;
      leaf(c, 128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 7 + r() * 4, 3 + r() * 1.5, r() * 6.28, [95 + r() * 20, 35 + r() * 20, 22 + r() * 18], 0);
    }
  });
}

/** lá cau quạt / cau lông chim */
function frondTex() {
  return leafTex(256, 512, 237, (c, r) => {
    c.lineCap = "round";
    for (let y = 500; y > 10; y -= 6) {
      for (const s of [-1, 1]) {
        const len = 118 * (0.8 + r() * 0.2) * Math.sin(Math.PI * Math.min(1, (y / 512) * 1.1 + 0.05));
        leaf(c, 128, y, len, 4 + r() * 1.5, s > 0 ? -0.35 : Math.PI + 0.35, [80 + r() * 25, 22 + r() * 18, 36 + r() * 22], s * 4);
      }
    }
    twig(c, [[128, 512], [128, 0]], 4, "hsl(60,25%,52%)");
  });
}

/* ---------- mặt nước: ảnh độ dốc sóng lát liền (dùng trong shader nước) ---------- */
function waterSlopes() {
  const N = 256;
  const data = new Uint8Array(N * N * 4);
  const r = rng(241);
  const waves: { kx: number; ky: number; a: number; p: number }[] = [];
  for (let i = 0; i < 48; i++) {
    const k = 2 + Math.floor(Math.pow(r(), 1.6) * 26);
    const ang = r() * Math.PI * 2;
    const kx = Math.round(Math.cos(ang) * k), ky = Math.round(Math.sin(ang) * k);
    if (!kx && !ky) continue;
    waves.push({ kx, ky, a: 1 / Math.pow(Math.hypot(kx, ky), 1.3), p: r() * 6.28 });
  }
  const sx = new Float32Array(N * N), sy = new Float32Array(N * N);
  let mx = 0;
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let gx = 0, gy = 0;
      for (const w of waves) {
        const ph = ((w.kx * x + w.ky * y) / N) * Math.PI * 2 + w.p;
        // sóng hơi nhọn đỉnh: đạo hàm của sin bị lệch
        const c = Math.cos(ph) * (1 + 0.35 * Math.sin(ph));
        gx += w.a * w.kx * c;
        gy += w.a * w.ky * c;
      }
      sx[y * N + x] = gx;
      sy[y * N + x] = gy;
      mx = Math.max(mx, Math.abs(gx), Math.abs(gy));
    }
  for (let i = 0; i < N * N; i++) {
    data[i * 4] = (sx[i] / mx) * 127 + 128;
    data[i * 4 + 1] = (sy[i] / mx) * 127 + 128;
    data[i * 4 + 2] = 128;
    data[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export type GardenTex = ReturnType<typeof makeAll>;
let CACHE: GardenTex | null = null;

function makeAll(steps: Record<string, unknown>) {
  return steps as {
    limestone: Pair; granite: Pair; ribbed: Pair; concrete: Pair; teak: Pair; teakDark: Pair; fabric: Pair; mulch: Pair; pebbles: Pair;
    scrub: Pair; eucBark: Pair; oliveBark: Pair;
    eucLeaf: THREE.Texture; shrubLeafA: THREE.Texture; shrubLeafB: THREE.Texture; shrubLeafC: THREE.Texture; oliveLeaf: THREE.Texture; boxLeaf: THREE.Texture; frond: THREE.Texture;
    water: THREE.DataTexture;
  };
}

/** tạo mọi ảnh theo từng bước, nhường luồng giữa các bước */
export async function gardenTextures(yieldFn: () => Promise<void>): Promise<GardenTex> {
  if (CACHE) return CACHE;
  const jobs: [string, () => unknown][] = [
    ["limestone", limestone], ["granite", granite], ["ribbed", ribbed], ["concrete", concrete], ["teak", () => teak()], ["teakDark", () => teak(true)],
    ["fabric", fabric], ["mulch", mulch], ["pebbles", pebbles], ["scrub", scrub], ["eucBark", eucBark], ["oliveBark", oliveBark],
    ["eucLeaf", eucLeaves], ["shrubLeafA", () => shrubLeaves(100, 32, 38, 243)], ["shrubLeafB", () => shrubLeaves(80, 22, 44, 245)], ["shrubLeafC", () => shrubLeaves(115, 28, 30, 247)],
    ["oliveLeaf", oliveLeaves], ["boxLeaf", boxLeaves], ["frond", frondTex], ["water", waterSlopes],
  ];
  const out: Record<string, unknown> = {};
  for (const [k, f] of jobs) {
    out[k] = f();
    await new Promise<void>((r) => setTimeout(r, 0));
    await yieldFn();
  }
  CACHE = makeAll(out);
  return CACHE;
}

/** sàn gỗ sồi trong nhà: ảnh chụp thật (Poly Haven, CC0), một ô ảnh = 1,7 m; nạp một lần */
let OAK: Promise<{ map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture }> | null = null;
export function oakFloor() {
  if (OAK) return OAK;
  const L = new THREE.TextureLoader();
  OAK = Promise.all(["diff", "nor", "rough"].map((n) => L.loadAsync(`/textures/wood_floor/${n}.jpg`))).then(([map, normalMap, roughnessMap]) => {
    for (const t of [map, normalMap, roughnessMap]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(1 / 1.7, 1 / 1.7);
      t.anisotropy = 8;
    }
    map.colorSpace = THREE.SRGBColorSpace;
    return { map, normalMap, roughnessMap };
  });
  return OAK;
}
