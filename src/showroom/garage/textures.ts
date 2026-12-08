import * as THREE from "three";

/* Vật liệu vẽ bằng code (không tải ảnh nào), tạo một lần rồi dùng chung. */

export function canvasTex(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void, srgb = true) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** số ngẫu nhiên có hạt giống: lần nào mở app cũng ra đúng một khu vườn */
export function rng(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const once = <T,>(make: () => T) => {
  let v: T | null = null;
  return () => (v ??= make());
};

/** đá granite đen bóng, ô 1 m (ron vẽ riêng ở lớp trên) */
export const tileTexture = once(() => {
  const r = rng(7);
  const N = 4, S = 1024, cell = S / N;
  const t = canvasTex(S, S, (x) => {
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++) {
        const v = 40 + r() * 8;
        x.fillStyle = `rgb(${v},${v},${v + 2})`;
        x.fillRect(i * cell, j * cell, cell, cell);
        for (let k = 0; k < 1400; k++) {
          x.fillStyle = `rgba(210,214,222,${r() * 0.1})`;
          x.fillRect(i * cell + r() * cell, j * cell + r() * cell, 1.3, 1.3);
        }
      }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
});

export const groutTexture = once(() => {
  const N = 4, S = 1024, cell = S / N;
  const t = canvasTex(S, S, (x) => {
    x.strokeStyle = "#fff";
    x.lineWidth = 2;
    for (let i = 0; i <= N; i++) {
      x.beginPath(); x.moveTo(i * cell, 0); x.lineTo(i * cell, S); x.stroke();
      x.beginPath(); x.moveTo(0, i * cell); x.lineTo(S, i * cell); x.stroke();
    }
  }, false);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
});

/** thép chống trượt satin trên mặt bục: gân hạt đậu xen kẽ */
function tread(bump: boolean) {
  const r = rng(bump ? 11 : 13);
  const S = 256, n = 4, cell = S / n;
  const t = canvasTex(S, S, (x) => {
    x.fillStyle = bump ? "#000" : "#7d8188";
    x.fillRect(0, 0, S, S);
    if (!bump)
      for (let k = 0; k < 5000; k++) {
        x.fillStyle = `rgba(255,255,255,${r() * 0.05})`;
        x.fillRect(r() * S, r() * S, 8 + r() * 18, 0.8);
      }
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        x.save();
        x.translate((i + 0.5) * cell, (j + 0.5) * cell);
        x.rotate((i + j) % 2 ? Math.PI / 4 : -Math.PI / 4);
        const g = x.createLinearGradient(0, -5, 0, 5);
        if (bump) { g.addColorStop(0, "#555"); g.addColorStop(0.5, "#fff"); g.addColorStop(1, "#555"); }
        else { g.addColorStop(0, "#c9cdd3"); g.addColorStop(0.5, "#a3a8b0"); g.addColorStop(1, "#5c6168"); }
        x.fillStyle = g;
        x.beginPath();
        x.ellipse(0, 0, cell * 0.3, cell * 0.06, 0, 0, Math.PI * 2);
        x.fill();
        x.restore();
      }
  }, !bump);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(14, 14);
  return t;
}
export const treadTexture = once(() => tread(false));
export const treadBump = once(() => tread(true));

/** thép xước ngang cho thành bục */
export const brushedTexture = once(() => {
  const r = rng(17);
  const t = canvasTex(512, 64, (x) => {
    x.fillStyle = "#9da2a9";
    x.fillRect(0, 0, 512, 64);
    for (let k = 0; k < 900; k++) {
      x.fillStyle = `rgba(${r() < 0.5 ? "255,255,255" : "0,0,0"},${r() * 0.12})`;
      x.fillRect(r() * 512, r() * 64, 40 + r() * 160, 0.7);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 1);
  return t;
});

/** ốp gỗ óc chó xẻ rãnh dọc */
export const walnutTexture = once(() => {
  const r = rng(19);
  const t = canvasTex(1024, 512, (x) => {
    const slat = 32;
    for (let i = 0; i < 1024; i += slat) {
      const g = x.createLinearGradient(i, 0, i + slat, 0);
      g.addColorStop(0, "#1a110b"); g.addColorStop(0.18, "#4a2f1d"); g.addColorStop(0.55, "#5a3a24"); g.addColorStop(0.85, "#3b2516"); g.addColorStop(1, "#140d08");
      x.fillStyle = g;
      x.fillRect(i, 0, slat, 512);
    }
    x.globalAlpha = 0.18;
    for (let k = 0; k < 700; k++) {
      x.strokeStyle = r() < 0.5 ? "#21150c" : "#7a5236";
      x.lineWidth = 0.6 + r() * 1.2;
      const sx = r() * 1024;
      x.beginPath(); x.moveTo(sx, 0);
      x.bezierCurveTo(sx + (r() - 0.5) * 8, 170, sx + (r() - 0.5) * 8, 340, sx + (r() - 0.5) * 6, 512);
      x.stroke();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
});

/** tranh mảng màu treo tường */
export function artTexture(cols: string[]) {
  return canvasTex(384, 512, (x) => {
    x.fillStyle = cols[0]; x.fillRect(0, 0, 384, 512);
    x.filter = "blur(10px)";
    x.fillStyle = cols[1]; x.fillRect(34, 40, 316, 250);
    x.fillStyle = cols[2]; x.fillRect(34, 320, 316, 150);
    x.filter = "none";
  });
}

/** vệt phản quang chéo trên kính (rất mờ, cộng sáng) cho kính có cảm giác dày và bóng */
export const glassSheen = once(() =>
  canvasTex(512, 512, (x) => {
    x.fillStyle = "#000";
    x.fillRect(0, 0, 512, 512);
    x.translate(256, 256);
    x.rotate(-0.55);
    for (const [o, w, a] of [[-150, 70, 0.22], [-60, 18, 0.32], [40, 120, 0.12], [170, 30, 0.2]] as const) {
      const g = x.createLinearGradient(o - w, 0, o + w, 0);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(0.5, `rgba(255,255,255,${a})`);
      g.addColorStop(1, "rgba(255,255,255,0)");
      x.fillStyle = g;
      x.fillRect(o - w, -400, w * 2, 800);
    }
  }),
);

/** thảm cỏ: hạt cỏ lốm đốm + vệt cắt cỏ, kèm vũng sáng của đèn sân vườn vẽ sẵn */
export function lawnTexture(size: number, lamps: { x: number; z: number; r: number; a: number }[], cx: number, cz: number) {
  const r = rng(23);
  const S = 2048;
  const px = (v: number, c: number) => ((v - c) / size + 0.5) * S;
  return canvasTex(S, S, (x) => {
    x.fillStyle = "#2f4a25";
    x.fillRect(0, 0, S, S);
    for (let k = 0; k < 60000; k++) {
      const l = 18 + r() * 22;
      x.fillStyle = `hsla(${88 + r() * 30},${35 + r() * 20}%,${l}%,${0.25 + r() * 0.3})`;
      x.fillRect(r() * S, r() * S, 1.5 + r() * 2.5, 1.5 + r() * 2.5);
    }
    // vệt cắt cỏ sáng tối xen kẽ
    for (let i = 0; i < S; i += 48) {
      x.fillStyle = (i / 48) % 2 ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.05)";
      x.fillRect(i, 0, 48, S);
    }
    x.globalCompositeOperation = "lighter";
    for (const l of lamps) {
      const g = x.createRadialGradient(px(l.x, cx), px(l.z, cz), 0, px(l.x, cx), px(l.z, cz), (l.r / size) * S);
      g.addColorStop(0, `rgba(255,190,120,${l.a})`);
      g.addColorStop(1, "rgba(255,190,120,0)");
      x.fillStyle = g;
      x.fillRect(0, 0, S, S);
    }
  });
}

/** đá lát sân hiên: tấm lớn màu kem, ron mảnh */
export const terraceTexture = once(() => {
  const r = rng(29);
  const t = canvasTex(1024, 1024, (x) => {
    const n = 4, c = 1024 / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const v = 168 + r() * 18;
        x.fillStyle = `rgb(${v},${v - 6},${v - 16})`;
        x.fillRect(i * c, j * c, c, c);
        for (let k = 0; k < 900; k++) {
          x.fillStyle = `rgba(${r() < 0.5 ? "255,255,255" : "70,60,50"},${r() * 0.08})`;
          x.fillRect(i * c + r() * c, j * c + r() * c, 2, 2);
        }
        x.fillStyle = "rgba(40,34,28,0.55)";
        x.fillRect(i * c, j * c, c, 3);
        x.fillRect(i * c, j * c, 3, c);
      }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
});

/** dải đồi và hàng cây xa tít ở chân trời (bóng tối trên nền trời chạng vạng) */
export const horizonTexture = once(() => {
  const r = rng(31);
  return canvasTex(4096, 512, (x) => {
    x.clearRect(0, 0, 4096, 512);
    const layer = (base: number, amp: number, col: string, bumps: number, crowns: boolean) => {
      x.fillStyle = col;
      x.beginPath();
      x.moveTo(0, 512);
      for (let i = 0; i <= 4096; i += 8) {
        let y = base + Math.sin(i / 600 + amp) * amp * 0.6 + Math.sin(i / 170 + base) * amp * 0.25;
        if (crowns) y -= Math.abs(Math.sin(i / bumps + r() * 0.3)) * 26 + r() * 6;
        x.lineTo(i, y);
      }
      x.lineTo(4096, 512);
      x.closePath();
      x.fill();
    };
    layer(300, 60, "#1b2a44", 90, false); // đồi xa, xanh mờ
    layer(360, 34, "#142133", 40, true); // rừng cây xa
    layer(410, 18, "#0d1622", 22, true); // hàng cây gần hơn
  });
});
