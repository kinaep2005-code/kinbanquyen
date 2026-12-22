// Đường bay camera cho video biệt thự (toạ độ theo gara: xe bục giữa ở (0, 0), cửa kính trượt ở z = 12, x ≈ 1,2).
// Một cảnh liền: trên cao thấy cả biệt thự → lượn vòng hạ dần về phía hồ bơi → lướt mặt nước →
// qua khe cửa kính vào gara → chậm dần trước xe dưới đèn rọi.
// Nội suy Hermite theo thời gian (Catmull-Rom không đều): đi qua đúng từng điểm, tốc độ liền mạch.
const KEYS = [
  // t (giây), vị trí camera, điểm nhìn
  { t: 0.0, pos: [24, 50, -30], look: [4, 0, 4] },
  { t: 2.6, pos: [31, 34, -6], look: [4, 0, 4] },
  { t: 4.9, pos: [29, 19, 27], look: [3, 1, 4] },
  { t: 6.6, pos: [20, 4.5, 28], look: [2, 1.2, 4] },
  { t: 7.9, pos: [9, 2.2, 21.5], look: [1.5, 1.3, 6] },
  { t: 8.9, pos: [1.6, 1.8, 14.6], look: [1, 1.3, 6] },
  { t: 9.6, pos: [1.2, 1.5, 10], look: [0.3, 0.9, 2] },
  { t: 10.6, pos: [3.2, 1.25, 6.4], look: [0, 0.8, 0] },
  { t: 12.0, pos: [5.6, 1.0, 3.4], look: [0, 0.8, 0] },
];
const DUR = KEYS[KEYS.length - 1].t;
const FOV = 50;

const sub = (a, b) => a.map((v, i) => v - b[i]);
const scale = (a, k) => a.map((v) => v * k);
function tangent(i, key) {
  const n = KEYS.length;
  if (i === 0) return scale(sub(KEYS[1][key], KEYS[0][key]), 1 / (KEYS[1].t - KEYS[0].t));
  if (i === n - 1) return scale(sub(KEYS[n - 1][key], KEYS[n - 2][key]), 0.15 / (KEYS[n - 1].t - KEYS[n - 2].t)); // dừng êm, còn trôi nhẹ
  return scale(sub(KEYS[i + 1][key], KEYS[i - 1][key]), 1 / (KEYS[i + 1].t - KEYS[i - 1].t));
}
function interp(t, key) {
  t = Math.min(Math.max(t, 0), DUR);
  let i = 0;
  while (i < KEYS.length - 2 && t > KEYS[i + 1].t) i++;
  const a = KEYS[i], b = KEYS[i + 1], h = b.t - a.t, s = (t - a.t) / h;
  const m0 = tangent(i, key), m1 = tangent(i + 1, key);
  const h00 = 2 * s ** 3 - 3 * s ** 2 + 1, h10 = s ** 3 - 2 * s ** 2 + s, h01 = -2 * s ** 3 + 3 * s ** 2, h11 = s ** 3 - s ** 2;
  return a[key].map((p0, j) => h00 * p0 + h10 * h * m0[j] + h01 * b[key][j] + h11 * h * m1[j]);
}
const smooth = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
// né hàng cây cao bên phải biệt thự (tán ở x 24–34, cao 21–29 m) trong đoạn hạ độ cao: lùi vào trong 8 m, cao thêm
// 6 m (cách cành lá gần nhất ≥ 4,7 m, đo theo đỉnh lưới của cảnh)
const dodge = (t) => smooth(2.7, 3.4, t) * (1 - smooth(4.5, 5.3, t));
const camAt = (t) => { const pos = interp(t, 'pos'), k = dodge(t); pos[0] -= 8 * k; pos[1] += 6 * k; return { pos, look: interp(t, 'look'), fov: FOV }; };
module.exports = { camAt, DUR, KEYS };
