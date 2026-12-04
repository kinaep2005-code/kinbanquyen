import * as THREE from "three";
import { convertFileSrc } from "@tauri-apps/api/core";
import { TYPE_LABEL, type LibraryItem } from "./types";

export const COVER_W = 512;
export const COVER_H = 768;

function hashHue(s: string) {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 360;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number) {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

/** Ảnh bìa tự vẽ khi chưa có ảnh: màu theo tên, chữ lớn kiểu poster. */
export function drawCover(name: string, label: string, accent = "#e10a1e") {
  const c = document.createElement("canvas");
  c.width = COVER_W;
  c.height = COVER_H;
  const ctx = c.getContext("2d")!;
  const hue = hashHue(name);

  const g = ctx.createLinearGradient(0, 0, COVER_W, COVER_H);
  g.addColorStop(0, `hsl(${hue} 55% 26%)`);
  g.addColorStop(0.55, `hsl(${(hue + 30) % 360} 60% 12%)`);
  g.addColorStop(1, `hsl(${(hue + 50) % 360} 70% 5%)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, COVER_W, COVER_H);

  // vệt sáng chéo
  ctx.save();
  ctx.globalAlpha = 0.09;
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.moveTo(COVER_W * 0.55, 0);
  ctx.lineTo(COVER_W, 0);
  ctx.lineTo(COVER_W * 0.25, COVER_H);
  ctx.lineTo(-COVER_W * 0.2, COVER_H);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // chữ cái lớn mờ phía sau
  ctx.save();
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = "#fff";
  ctx.font = `700 520px "Barlow Condensed", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(name.trim().charAt(0).toUpperCase() || "?", COVER_W * 0.56, COVER_H * 0.42);
  ctx.restore();

  // vạch nhấn + nhãn loại
  ctx.fillStyle = accent;
  ctx.fillRect(40, 48, 56, 6);
  ctx.fillStyle = "rgba(255,255,255,.75)";
  ctx.font = `600 26px "Barlow Condensed", sans-serif`;
  ctx.textBaseline = "top";
  ctx.fillText(label.toUpperCase().split("").join(" "), 40, 70);

  // tên
  ctx.fillStyle = "#fff";
  ctx.font = `700 76px "Barlow Condensed", sans-serif`;
  ctx.textBaseline = "alphabetic";
  const lines = wrap(ctx, name.toUpperCase(), COVER_W - 80).slice(0, 4);
  const lh = 74;
  lines.forEach((l, i) => ctx.fillText(l, 40, COVER_H - 56 - (lines.length - 1 - i) * lh));

  // viền mảnh
  ctx.strokeStyle = "rgba(255,255,255,.12)";
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, COVER_W - 4, COVER_H - 4);
  return c;
}

function toTexture(src: HTMLCanvasElement | HTMLImageElement) {
  const t = src instanceof HTMLCanvasElement ? new THREE.CanvasTexture(src) : new THREE.Texture(src);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export function generatedTexture(item: Pick<LibraryItem, "name" | "type">) {
  return toTexture(drawCover(item.name, TYPE_LABEL[item.type]));
}

export function addCardTexture() {
  const c = document.createElement("canvas");
  c.width = COVER_W;
  c.height = COVER_H;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#0d0d10";
  ctx.fillRect(0, 0, COVER_W, COVER_H);
  ctx.setLineDash([18, 14]);
  ctx.strokeStyle = "rgba(255,255,255,.35)";
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, COVER_W - 48, COVER_H - 48);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.font = `300 220px "Barlow Condensed", sans-serif`;
  ctx.fillText("+", COVER_W / 2, COVER_H / 2 + 40);
  ctx.font = `600 40px "Barlow Condensed", sans-serif`;
  ctx.fillText("THÊM GAME / APP", COVER_W / 2, COVER_H / 2 + 140);
  return toTexture(c);
}

/** Đường dẫn file trên máy → URL webview đọc được; URL sẵn (http, data, /test/...) giữ nguyên. */
export const toUrl = (p: string) => (/^(https?:|data:|blob:|\/)/.test(p) ? p : convertFileSrc(p));

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = toUrl(src);
  });
}

/** Vẽ ảnh phủ kín khung, cắt phần thừa. `ay` = điểm neo dọc (0 trên, 0.5 giữa). */
function drawFill(ctx: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, W: number, H: number, ay = 0.5) {
  const scale = Math.max(W / img.width, H / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.drawImage(img, (W - w) / 2, (H - h) * ay, w, h);
}

/** Ảnh bìa dọc 2:3 (thẻ "Thêm", hoặc chỗ nào cần bìa dọc). */
export async function loadCoverTexture(item: LibraryItem): Promise<THREE.Texture> {
  const img = item.cover ? await loadImage(item.cover) : null;
  if (!img) return generatedTexture(item);
  const c = document.createElement("canvas");
  c.width = COVER_W;
  c.height = COVER_H;
  drawFill(c.getContext("2d")!, img, COVER_W, COVER_H);
  return toTexture(c);
}

/* ---------- Ảnh nền lớn trên tường phía sau ---------- */

export const BACK_W = 2048;
export const BACK_H = 872; // ~2.35:1, rộng hơn 16:9 để phủ ngang tường mà không cao quá

/** Banner ngang tự vẽ cho mục chưa có ảnh bìa. */
function drawBanner(ctx: CanvasRenderingContext2D, name: string, label: string) {
  const hue = hashHue(name);
  const g = ctx.createLinearGradient(0, 0, BACK_W, BACK_H);
  g.addColorStop(0, `hsl(${hue} 50% 22%)`);
  g.addColorStop(0.6, `hsl(${(hue + 30) % 360} 55% 10%)`);
  g.addColorStop(1, `hsl(${(hue + 50) % 360} 65% 4%)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, BACK_W, BACK_H);

  ctx.save();
  ctx.globalAlpha = 0.08;
  ctx.fillStyle = "#fff";
  ctx.font = `700 760px "Barlow Condensed", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(name.trim().charAt(0).toUpperCase() || "?", BACK_W * 0.72, BACK_H * 0.5);
  ctx.restore();

  ctx.fillStyle = "rgba(255,255,255,.9)";
  ctx.textAlign = "center";
  ctx.font = `700 150px "Barlow Condensed", sans-serif`;
  const lines = wrap(ctx, name.toUpperCase(), BACK_W * 0.6).slice(0, 2);
  lines.forEach((l, i) => ctx.fillText(l, BACK_W / 2, BACK_H * 0.5 + (i - (lines.length - 1) / 2) * 140));
  ctx.fillStyle = "rgba(255,255,255,.55)";
  ctx.font = `600 40px "Barlow Condensed", sans-serif`;
  ctx.fillText(label.toUpperCase().split("").join(" "), BACK_W / 2, BACK_H * 0.5 - 140 - (lines.length - 1) * 70);
}

/** Làm mờ dần bốn cạnh để ảnh hòa vào tường tối, không thành khung chữ nhật cứng. */
function fadeEdges(ctx: CanvasRenderingContext2D) {
  ctx.save();
  ctx.globalCompositeOperation = "destination-in";
  const h = ctx.createLinearGradient(0, 0, BACK_W, 0);
  h.addColorStop(0, "rgba(0,0,0,0)");
  h.addColorStop(0.16, "rgba(0,0,0,1)");
  h.addColorStop(0.84, "rgba(0,0,0,1)");
  h.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = h;
  ctx.fillRect(0, 0, BACK_W, BACK_H);
  const v = ctx.createLinearGradient(0, 0, 0, BACK_H);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(0.14, "rgba(0,0,0,1)");
  v.addColorStop(0.62, "rgba(0,0,0,1)");
  v.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, BACK_W, BACK_H);
  ctx.restore();
}

/**
 * Ảnh nền ngang cho tường sau. Ảnh ngang thì phủ kín; ảnh dọc (bìa game kiểu poster)
 * thì đặt giữa, hai bên là chính ảnh đó phóng to làm mờ.
 */
export async function loadBackdropTexture(item: LibraryItem): Promise<THREE.Texture> {
  const c = document.createElement("canvas");
  c.width = BACK_W;
  c.height = BACK_H;
  const ctx = c.getContext("2d")!;
  // ưu tiên ảnh ngang lớn (hero của Steam), không có thì dùng ảnh bìa
  const img = (item.hero ? await loadImage(item.hero) : null) ?? (item.cover ? await loadImage(item.cover) : null);
  if (!img) drawBanner(ctx, item.name, TYPE_LABEL[item.type]);
  else if (img.width / img.height >= 1.3) drawFill(ctx, img, BACK_W, BACK_H, 0.3);
  else {
    ctx.filter = "blur(36px) brightness(0.55)";
    drawFill(ctx, img, BACK_W, BACK_H);
    ctx.filter = "none";
    const h = BACK_H;
    const w = (img.width / img.height) * h;
    ctx.drawImage(img, (BACK_W - w) / 2, 0, w, h);
  }
  fadeEdges(ctx);
  return toTexture(c);
}
