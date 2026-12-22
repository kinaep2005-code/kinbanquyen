// Đường bay camera "tour biệt thự" (toạ độ theo gara: xe bục giữa ở (0, 0), mặt kính trước gara ở z = 17,4,
// khe cửa trượt đang mở ở x ≈ 0,6 … 1,8). Một cảnh liền, đi qua từng khu:
//   trên cao → khu bậc nước (hồ cạn có ghế nằm, hố ngồi bàn lửa, bể sục, thác tràn) → góc hồ trước (đảo sofa)
//   → dãy nhà kính bên kia hồ (phòng khách lò sưởi) → khe cửa kính vào gara → chậm dần trước xe dưới đèn rọi.
// Làm mượt để không giật: đường cong Catmull-Rom (centripetal) qua các điểm mốc, đi theo độ dài cung với tốc độ
// đổi dần (không tăng giảm đột ngột); hướng nhìn nội suy theo tiến độ trên đường rồi lọc Gauss theo thời gian.
process.noDeprecation = true;
const THREE = require('three');

const FPS = 60;
const FOV = 55;
// điểm mốc: vị trí camera, điểm nhìn, tốc độ tại đó (m/s)
const WP = [
  { pos: [30, 24, -16], look: [15, 0, 4], v: 7.0 }, // trên cao, góc đông bắc: thấy cả biệt thự
  { pos: [26.5, 10, -5], look: [21, 0.5, 3], v: 5.6 }, // hạ xuống khu bậc nước
  { pos: [24.2, 6.8, 3.5], look: [15, 1.8, 6], v: 5.0 }, // trên mép hồ cạn (trên hàng ô liu), nhìn hố lửa + hồ trên
  { pos: [26.3, 5.6, 13.0], look: [18, 0.7, 5.5], v: 5.0 }, // nhìn qua bể sục, hố lửa, thác tràn về phía gara
  { pos: [19.5, 4.2, 27], look: [6, 1.2, 24], v: 4.6 }, // góc hồ trước: nhìn dọc hồ, đảo sofa, dãy nhà kính bên trái
  { pos: [10, 3.4, 23.2], look: [-4, 1.4, 22], v: 3.4 }, // qua đảo sofa, nhìn dọc hồ: gara bên phải, dãy nhà kính bên trái
  { pos: [4.5, 2.9, 22.2], look: [0, 1.6, 19.5], v: 2.7 }, // quay dần về phía cửa gara (nửa vòng quay)
  { pos: [1.22, 2.0, 20.0], look: [1.1, 1.5, 12], v: 2.6 }, // thẳng hàng với khe cửa
  { pos: [1.22, 1.7, 17.4], look: [0.9, 1.35, 10], v: 2.6 }, // qua khe cửa
  { pos: [1.4, 1.5, 14.5], look: [0.5, 1.1, 6], v: 2.5 },
  { pos: [2.4, 1.35, 9.0], look: [0, 0.85, 0], v: 2.0 }, // tiến vào đầu xe
  { pos: [3.0, 1.2, 6.2], look: [0, 0.8, 0], v: 0.9 }, // dừng trước xe (góc 3/4 phía trước), còn trôi nhẹ
];

const V3 = (a) => new THREE.Vector3(...a);
const curve = new THREE.CatmullRomCurve3(WP.map((w) => V3(w.pos)), false, 'centripetal');
curve.arcLengthDivisions = 20000; // bảng độ dài cung mịn: tốc độ không lắc theo bước chia
const lookCurve = new THREE.CatmullRomCurve3(WP.map((w) => V3(w.look)), false, 'centripetal');
const n = WP.length;
// độ dài cung tại từng điểm mốc
const DIV = 20000;
const lens = curve.getLengths(DIV);
const L = lens[DIV];
const sAt = WP.map((_, i) => lens[Math.round((i / (n - 1)) * DIV)]);
const smooth = (x) => x * x * x * (x * (x * 6 - 15) + 10); // smootherstep: gia tốc liền mạch
const speedAt = (s) => {
  let i = 0;
  while (i < n - 2 && s > sAt[i + 1]) i++;
  const f = Math.min(1, Math.max(0, (s - sAt[i]) / (sAt[i + 1] - sAt[i])));
  return WP[i].v + (WP[i + 1].v - WP[i].v) * smooth(f);
};
// thời gian theo độ dài cung: t(s) = ∫ ds / v
const K = 100000;
const tOf = new Float64Array(K + 1);
for (let k = 1; k <= K; k++) {
  const s0 = ((k - 1) / K) * L, s1 = (k / K) * L;
  tOf[k] = tOf[k - 1] + (s1 - s0) / ((speedAt(s0) + speedAt(s1)) / 2);
}
const DUR = tOf[K];
const N = Math.floor(DUR * FPS);
const sOfT = (t) => {
  let lo = 0, hi = K;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tOf[m] <= t) lo = m; else hi = m; }
  const f = (t - tOf[lo]) / Math.max(1e-9, tOf[hi] - tOf[lo]);
  return ((lo + Math.min(1, Math.max(0, f))) / K) * L;
};
// điểm nhìn theo tiến độ trên đường (đoạn i → i+1 của đường ứng với đoạn i → i+1 của điểm nhìn)
const lookAtS = (s) => {
  let i = 0;
  while (i < n - 2 && s > sAt[i + 1]) i++;
  const f = Math.min(1, Math.max(0, (s - sAt[i]) / (sAt[i + 1] - sAt[i])));
  return lookCurve.getPoint((i + f) / (n - 1));
};

// tính sẵn từng khung
const pos = [], dir = [];
for (let i = 0; i <= N; i++) {
  const s = sOfT(i / FPS);
  const p = curve.getPointAt(Math.min(1, s / L));
  pos.push(p);
  dir.push(lookAtS(s).sub(p).normalize());
}
// lọc Gauss hướng nhìn (σ = 0,75 s): camera xoay êm như gimbal, không giật theo điểm mốc
const SIG = 0.75 * FPS, R = Math.ceil(SIG * 3);
const w = Array.from({ length: 2 * R + 1 }, (_, k) => Math.exp(-((k - R) ** 2) / (2 * SIG * SIG)));
const sdir = dir.map((_, i) => {
  const acc = new THREE.Vector3();
  for (let k = -R; k <= R; k++) {
    let j = i + k;
    if (j < 0) j = -j; // phản xạ ở hai đầu
    if (j > N) j = 2 * N - j;
    acc.addScaledVector(dir[Math.min(N, Math.max(0, j))], w[k + R]);
  }
  return acc.normalize();
});

const camAt = (t) => {
  const i = Math.min(N, Math.max(0, Math.round(t * FPS)));
  const p = pos[i], d = sdir[i];
  return { pos: [p.x, p.y, p.z], look: [p.x + d.x * 8, p.y + d.y * 8, p.z + d.z * 8], fov: FOV };
};
module.exports = { camAt, DUR: N / FPS, N, FPS, WP, sAt, L };
