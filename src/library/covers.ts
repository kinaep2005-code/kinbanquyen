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

/** Ảnh bìa người dùng chọn (đường dẫn trong AppData) → texture; lỗi thì dùng ảnh tự vẽ. */
export function loadCoverTexture(item: LibraryItem): Promise<THREE.Texture> {
  if (!item.cover) return Promise.resolve(generatedTexture(item));
  const url = item.cover.startsWith("http") || item.cover.startsWith("data:") ? item.cover : convertFileSrc(item.cover);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      // cắt giữa cho đúng tỉ lệ 2:3
      const c = document.createElement("canvas");
      c.width = COVER_W;
      c.height = COVER_H;
      const ctx = c.getContext("2d")!;
      const scale = Math.max(COVER_W / img.width, COVER_H / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.drawImage(img, (COVER_W - w) / 2, (COVER_H - h) / 2, w, h);
      resolve(toTexture(c));
    };
    img.onerror = () => resolve(generatedTexture(item));
    img.src = url;
  });
}
