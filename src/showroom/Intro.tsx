/**
 * Màn mở đầu sau khi bay vào gara (~4,2 giây): gara tối om → nổ máy, đèn pha chớp sáng → "cạch" một cái,
 * dàn đèn trần rọi thẳng xuống xe → camera lùi ra, đèn phòng bật lần lượt từng dãy, chữ KINBANQUYEN hiện lên.
 */
export const INTRO = {
  engineAt: 0.35, // nổ máy
  spotAt: 1.15, // đèn rọi bật, chiếu lên xe
  cameraBack: 1.75, // camera bắt đầu lùi về chỗ cũ
  clunks: [2.45, 2.75, 3.05], // đèn phòng bật từng dãy
  end: 4.2,
};

/** Đèn rọi 0..1: tối, bật "cạch" sáng bừng một chút rồi dịu về mức thường. */
export function introSpot(t: number) {
  const s = t - INTRO.spotAt;
  if (s < 0) return 0;
  if (s < 0.06) return s / 0.06;
  return 1 + 0.25 * Math.max(0, 1 - (s - 0.06) / 0.35);
}

/** Đèn trong phòng 0..1: tối hẳn, rồi bật từng dãy (mỗi dãy sáng bừng rồi dịu lại một chút). */
export function introRoom(t: number) {
  let k = 0.02;
  INTRO.clunks.forEach((at, i) => {
    if (t >= at) {
      const step = (i + 1) / INTRO.clunks.length;
      const flash = Math.max(0, 1 - (t - at) / 0.18) * 0.12;
      k = Math.max(k, step + flash);
    }
  });
  return Math.min(1.1, k);
}

/** Đèn xe 0..1: chớp một cái lúc nổ máy rồi sáng hẳn, đèn phòng bật xong thì dịu dần. */
export function introLights(t: number) {
  const s = t - INTRO.engineAt;
  if (s < 0.25) return 0;
  if (s < 0.34) return 1;
  if (s < 0.48) return 0.1;
  if (t < 3.3) return Math.min(1, 0.1 + 0.9 * ((s - 0.48) / 0.4));
  return Math.max(0, 1 - (t - 3.3) / 1.1);
}
