import * as THREE from "three";
import { SUN_DAY, W } from "./weather";
import { MOON, SUN } from "./core";

/*
 * Shader nước:
 *  - mặt hồ: ba lớp sóng lăn tăn trôi theo dòng (ảnh độ dốc lát liền), sóng tròn lan ra nơi màn nước / tia
 *    phun rơi xuống, bọt trắng bị đẩy ra xa chỗ rơi; phản chiếu cảnh thật quanh hồ (bản chụp cube map
 *    chiếu theo hộp để đúng vị trí), khúc xạ xuống đáy gạch mosaic có vân sáng và đèn âm thành hồ;
 *  - màn nước tràn: mép tràn trong như kính, rơi càng xa càng tơi thành sợi trắng, tốc độ tăng theo
 *    trọng lực, đáy vỡ thành tia;
 *  - tia phun vồng, ngọn lửa, hạt nước bắn / hơi sương / hơi nóng bể sục (điểm sprite).
 */

export const TIME = { value: 0 };
/** bản chụp môi trường quanh hồ: dùng chung cho mọi shader nước */
export const ENVU = {
  cube: { value: null as THREE.CubeTexture | null },
  ready: { value: 0 },
  probe: { value: new THREE.Vector3() },
  bmin: { value: new THREE.Vector3(-50, -1, -50) },
  bmax: { value: new THREE.Vector3(50, 20, 50) },
};

export const NOISE_GLSL = `
  float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
  float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a * vn(p); p *= 2.03; a *= 0.5; } return s; }`;

export const SKY_GLSL = `
  uniform vec3 sun;
  vec3 skyCol(vec3 d){
    float h = max(d.y, 0.0);
    vec3 c = mix(vec3(0.13, 0.16, 0.29), vec3(0.05, 0.095, 0.22), smoothstep(0.0, 0.25, h));
    c = mix(c, vec3(0.012, 0.028, 0.08), smoothstep(0.25, 0.9, h));
    float sa = max(0.0, dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), sun));
    c += vec3(1.0, 0.45, 0.18) * pow(sa, 6.0) * exp(-h * 8.0) * 0.9;
    c += vec3(0.45, 0.25, 0.12) * pow(sa, 2.5) * exp(-h * 5.0) * 0.35;
    return c;
  }`;

/*
 * Chặn NaN / vô cực ở đầu ra các shader nước tự viết (như cockpitGuard trong Showroom.tsx cho vật liệu dựng sẵn):
 * ở vài góc nhìn phép tính phản chiếu (pow của số âm rất nhỏ, chia cho thành phần 0 của tia phản xạ) ra NaN,
 * bộ hậu kỳ toả sáng nhoè nó ra cả khung → màn hình đen. Kiểm tra theo bit (trình dịch shader không bỏ được).
 */
export const SAFE_GLSL = `
  vec4 cgSafe(vec4 c){
    uvec4 b = floatBitsToUint(c) & uvec4(0x7f800000u);
    if (any(equal(b, uvec4(0x7f800000u)))) return vec4(0.0);
    return vec4(min(c.rgb, vec3(64.0)), c.a);
  }`;

export const ENV_GLSL = `
  uniform samplerCube envCube; uniform float envReady; uniform vec3 probe; uniform vec3 bmin; uniform vec3 bmax;
  vec3 envBox(vec3 P, vec3 R, float lod){
    vec3 tA = (bmax - P) / R, tB = (bmin - P) / R;
    vec3 tf = max(tA, tB);
    float d = min(min(tf.x, tf.y), tf.z);
    vec3 dir = P + R * d - probe;
    vec3 e = textureLod(envCube, dir, lod).rgb;
    // trước khi có bản chụp: trời + bóng đồi tối
    vec3 f = mix(vec3(0.02, 0.03, 0.03), skyCol(R), smoothstep(0.15, 0.45, R.y));
    return mix(f, e, envReady);
  }`;

const sunU = () => ({ value: new THREE.Vector3(SUN.x, 0, SUN.z).normalize() });
export const envUniforms = () => ({ envCube: ENVU.cube, envReady: ENVU.ready, probe: ENVU.probe, bmin: ENVU.bmin, bmax: ENVU.bmax, sun: sunU() });

/*
 * Trời đêm xanh (giờ xanh sau hoàng hôn) nhìn từ biệt thự sườn đồi:
 *  - ráng chiều còn sót sau đồi, ánh đèn thành phố hắt lên chân trời;
 *  - trăng có vết biển trăng, tối dần ở mép, quầng sáng; mây mỏng trôi chậm được trăng viền bạc;
 *  - sao nhiều cỡ sáng, màu ấm lạnh khác nhau, lấp lánh; dải Ngân Hà mờ có vệt bụi tối;
 *  - ba lớp núi xa mờ dần trong sương, lớp gần có rặng cây lởm chởm, lác đác đèn nhà trên sườn.
 */
export const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: { sun: sunU(), moon: { value: MOON.clone() }, time: TIME, wCloud: W.cloud, wRain: W.rain, wFog: W.fog, wFlash: W.flash, flashDir: W.flashDir, wDay: W.day, sunDay: { value: SUN_DAY } },
  // hướng nhìn thật từ camera (trời ở vô cực): nội suy tuyến tính trên tam giác vẫn đúng hướng tia,
  // không gãy theo cạnh lưới cầu như khi lấy toạ độ đỉnh
  vertexShader: `varying vec3 vDir; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vDir = w.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `
    varying vec3 vDir;
    uniform vec3 moon; uniform float time;
    uniform float wCloud; uniform float wRain; uniform float wFog; uniform float wFlash; uniform vec3 flashDir;
    uniform float wDay; uniform vec3 sunDay;
    ${SKY_GLSL}
    ${NOISE_GLSL}
    // nhiễu mây: xoay mỗi tầng để không lộ ô lưới thẳng của nhiễu giá trị
    float cfbm(vec2 p){ float s = 0.0, a = 0.5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6); for (int i = 0; i < 5; i++){ s += a * vn(p); p = m * p + 7.3; a *= 0.5; } return s; }
    float h31(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
    vec3 h33(vec3 p){ return vec3(h31(p), h31(p + 19.19), h31(p + 47.7)); }
    // sao: một lớp lưới 3D trên mặt cầu, mỗi ô tối đa một sao lệch ngẫu nhiên, khử răng cưa theo cỡ điểm ảnh
    vec3 starLayer(vec3 d, float sc, float dens, float seed){
      vec3 p = d * sc, id = floor(p), f = fract(p);
      vec3 h = h33(id + seed);
      if (h.x > dens) return vec3(0.0);
      vec3 o = 0.2 + 0.6 * h33(id + seed + 7.0);
      float px = max(fwidth(p.x), fwidth(p.y)) * 0.9 + 1e-4;
      float r = max(0.035, px);
      float k = exp(-dot(f - o, f - o) / (r * r)) * (0.035 * 0.035) / (r * r);
      float b = pow(h.y, 4.0) * 2.6 + 0.14;
      float tw = 0.7 + 0.3 * sin(time * (1.5 + h.z * 4.0) + h.y * 60.0);
      vec3 col = mix(vec3(0.7, 0.8, 1.0), vec3(1.0, 0.86, 0.68), h.z);
      return col * k * b * tw;
    }
    // độ cao rặng núi theo hướng (toạ độ vòng tròn để liền mạch quanh 360°)
    float ridge(float az, float f, float seed, float base, float amp){
      vec2 c = vec2(cos(az), sin(az)) * f + seed;
      float n = fbm(c) - 0.5;
      n += (vn(c * 3.7 + 11.0) - 0.5) * 0.25;
      return base + amp * n;
    }
    void main(){
      vec3 d = normalize(vDir);
      float h = d.y;
      vec3 c = skyCol(d);
      // ánh đèn thành phố dưới thung lũng hắt lên chân trời (ấm, không đều theo hướng)
      float az = atan(d.z, d.x);
      float town = 0.55 + 0.45 * vn(vec2(cos(az), sin(az)) * 2.5 + 3.0);
      c += vec3(0.16, 0.095, 0.06) * town * exp(-max(h, 0.0) * 14.0) * 0.8;

      // Ngân Hà: dải dọc một vòng tròn lớn, vệt bụi tối
      vec3 mwN = normalize(vec3(-0.35, 0.55, 0.76));
      float band = exp(-pow(dot(d, mwN) / 0.16, 2.0));
      // toạ độ trên mặt phẳng dải (liền mạch, không dùng atan để khỏi lộ đường nối)
      vec3 e1 = normalize(cross(mwN, vec3(0.0, 1.0, 0.0))), e2 = cross(mwN, e1);
      vec2 mwUV = vec2(dot(d, e1), dot(d, e2)) * 3.0 + dot(d, mwN) * vec2(5.0, -3.0);
      float dust = smoothstep(0.42, 0.7, fbm(mwUV * 2.2 + 5.0));
      float mw = band * (0.55 + 0.6 * fbm(mwUV * 4.0)) * (1.0 - 0.75 * dust);

      // độ tối của trời: sao/Ngân Hà chìm dần gần chân trời, gần trăng và phía còn ráng chiều
      float cm = dot(d, moon);
      float ang = sqrt(max(0.0, 2.0 - 2.0 * cm));
      float glowLum = dot(c, vec3(0.3, 0.59, 0.11));
      float dark = smoothstep(0.03, 0.3, h) * (1.0 - smoothstep(0.08, 0.25, glowLum)) * smoothstep(0.05, 0.5, ang);
      vec3 st = starLayer(d, 140.0, 0.16, 1.0) + starLayer(d, 260.0, 0.1 + 0.25 * band, 9.0) * 0.6 + starLayer(d, 420.0, 0.05 + 0.4 * band, 23.0) * 0.4;
      c += (st + vec3(0.05, 0.055, 0.075) * mw * 0.35) * dark;

      // mây mỏng: chiếu lên mặt phẳng trên cao, kéo dài theo gió, trôi chậm
      vec2 cu = d.xz / (h + 0.09) * 0.55;
      cu = vec2(cu.x * 0.8 + cu.y * 0.15, cu.y) + vec2(time * 0.0035, time * 0.0012);
      float cl = cfbm(cu * 2.6) * 0.7 + cfbm(cu * 7.5 + 3.1) * 0.3;
      // mây dày lên theo thời tiết: từ vài dải mỏng tới phủ kín cả bầu trời
      float ov = smoothstep(0.5, 1.0, wCloud);
      float dens = smoothstep(0.46 - wCloud * 0.42, 0.86 - wCloud * 0.3, cl + ov * ov * 0.25) * mix(smoothstep(0.02, 0.22, h) * (1.0 - smoothstep(0.75, 1.0, h)), 1.0, ov);
      // trăng soi xuyên mây mỏng: rìa mây gần trăng sáng bạc
      float lit = exp(-ang * 4.0) * 1.4 + exp(-ang * 1.2) * 0.25;
      vec3 cloudCol = c * 0.55 + vec3(0.07, 0.08, 0.1) + vec3(0.55, 0.58, 0.64) * lit * (1.0 - dens * 0.6) * 0.5;
      cloudCol += vec3(0.25, 0.12, 0.06) * exp(-max(h, 0.0) * 6.0) * pow(max(0.0, dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), sun)), 3.0);
      // mây dày (u ám): xám xanh, ánh đèn thành phố hắt cam lên đáy mây gần chân trời, có vệt sáng tối cuộn
      float cl2 = cfbm(cu * 0.7 + 9.0);
      vec3 heavy = vec3(0.04, 0.046, 0.058) * (0.2 + 2.6 * cl * cl2) + vec3(0.075, 0.052, 0.036) * town * exp(-max(h, 0.0) * 4.5) * (0.4 + 0.6 * cl);
      heavy += vec3(0.06, 0.066, 0.078) * exp(-ang * 2.6) * (1.0 - wRain * 0.6) * cl;
      heavy *= 1.0 - wRain * 0.3;
      cloudCol = mix(cloudCol, heavy, smoothstep(0.3, 0.95, wCloud));
      float cover = dens * mix(0.85, 1.0, ov);

      // trăng: đĩa có biển trăng, tối ở mép; quầng sáng rộng
      float R = 0.02;
      vec3 mU = normalize(cross(moon, vec3(0.0, 1.0, 0.0))), mV = cross(mU, moon);
      vec2 mp = vec2(dot(d, mU), dot(d, mV)) / R;
      float rr = length(mp);
      float disc = 1.0 - smoothstep(1.0 - 2.0 * fwidth(rr), 1.0, rr);
      float maria = fbm(mp * 1.6 + 4.0) * 0.7 + vn(mp * 5.0) * 0.3;
      vec3 moonCol = vec3(1.0, 0.97, 0.9) * (0.62 + 0.38 * smoothstep(0.35, 0.65, maria)) * (0.55 + 0.45 * sqrt(max(0.0, 1.0 - rr * rr))) * 3.2;
      c = mix(c, moonCol, disc * (1.0 - cover * 0.7));
      c += vec3(0.6, 0.65, 0.75) * (exp(-ang * 30.0) * 0.18 + exp(-ang * 7.0) * 0.05 + exp(-ang * 2.0) * 0.015) * (1.0 - disc);

      c = mix(c, cloudCol, cover);

      // chớp: mây loé sáng quanh hướng sét, tia sét ngoằn ngoèo từ chân mây xuống đường chân trời
      if (wFlash > 0.001) {
        float fa = acos(clamp(dot(d, flashDir), -1.0, 1.0));
        c += vec3(0.55, 0.6, 0.78) * wFlash * (0.08 + cover * 0.5) * (0.25 + exp(-fa * 2.2) * 1.8);
        float faz = atan(flashDir.z, flashDir.x), seed = floor(flashDir.x * 977.0 + flashDir.z * 311.0);
        float dz = mod(az - faz + 3.14159, 6.28318) - 3.14159;
        float top = 0.42;
        float path = (vn(vec2(h * 9.0, seed)) - 0.5) * 0.09 + (vn(vec2(h * 34.0, seed + 5.0)) - 0.5) * 0.025 + (vn(vec2(h * 110.0, seed + 9.0)) - 0.5) * 0.007;
        float w = abs(dz - path) * cos(asin(clamp(h, -1.0, 1.0)));
        float px = fwidth(dz) * 1.5 + 6e-4;
        float core = smoothstep(px, 0.0, w) + exp(-w / 0.006) * 0.35;
        // nhánh phụ: tách ra ở nửa trên
        float br = abs(dz - path - (top - h) * 0.25 - (vn(vec2(h * 40.0, seed + 2.0)) - 0.5) * 0.015);
        core += (smoothstep(px, 0.0, br) * 0.6 + exp(-br / 0.005) * 0.2) * step(top * 0.55, h);
        float span = step(-0.01, h) * (1.0 - smoothstep(top - 0.03, top, h));
        c += vec3(0.85, 0.9, 1.0) * core * span * smoothstep(0.35, 0.9, wFlash) * 6.0;
      }

      // núi xa: ba lớp, càng xa càng nhạt vào sương; lớp gần có rặng cây lởm chởm
      vec3 hazeTop = skyCol(vec3(d.x, 0.02, d.z)) + vec3(0.16, 0.095, 0.06) * town * 0.7;
      float r3 = ridge(az, 1.3, 2.0, 0.07, 0.12);
      float r2 = ridge(az, 2.1, 7.0, 0.045, 0.1);
      float r1 = ridge(az, 3.2, 13.0, 0.02, 0.09) + (vn(vec2(az * 260.0, 1.0)) - 0.5) * 0.004 + (vn(vec2(az * 90.0, 4.0)) - 0.5) * 0.006;
      float aa = fwidth(h) * 1.2;
      vec3 m3 = mix(hazeTop, vec3(0.03, 0.04, 0.07), 0.45);
      vec3 m2 = mix(hazeTop, vec3(0.02, 0.028, 0.05), 0.68);
      vec3 m1 = mix(hazeTop, vec3(0.012, 0.016, 0.028), 0.86);
      // đèn nhà dân lác đác trên sườn núi
      vec2 lg = vec2(az * 520.0, h * 520.0);
      vec2 li = floor(lg), lf = fract(lg) - 0.5;
      float lh = h21(li + 3.3);
      float lamp = step(0.985, lh) * exp(-dot(lf, lf) * 14.0) * (0.75 + 0.25 * sin(time * 0.7 + lh * 90.0));
      vec3 lampCol = mix(vec3(1.0, 0.72, 0.42), vec3(0.9, 0.92, 1.0), step(0.996, lh)) * 1.1;
      m2 += lampCol * lamp * 0.5 * smoothstep(r2 - 0.002, r2 - 0.03, h);
      m1 += lampCol * lamp * 0.9 * smoothstep(r1 - 0.004, r1 - 0.025, h) * step(0.0, h + 0.15);
      // sương chân núi: càng xuống thấp càng hòa vào ánh thành phố
      float mist = exp(-max(h + 0.02, 0.0) * 30.0) * 0.5;
      m3 = mix(m3, hazeTop, mist); m2 = mix(m2, hazeTop, mist * 0.8); m1 = mix(m1, hazeTop, mist * 0.6);
      c = mix(c, m3, 1.0 - smoothstep(r3 - aa, r3 + aa, h));
      c = mix(c, m2, 1.0 - smoothstep(r2 - aa, r2 + aa, h));
      c = mix(c, m1, 1.0 - smoothstep(r1 - aa, r1 + aa, h));
      // sương mù / màn mưa: núi xa chìm dần, chân trời thành một màu xám
      float vis = clamp(wFog + wRain * 0.45, 0.0, 1.0);
      vec3 fogSky = vec3(0.052, 0.057, 0.067) + vec3(0.035, 0.026, 0.018) * town;
      c = mix(c, fogSky, vis * max(exp(-max(h, 0.0) * mix(9.0, 1.5, wFog)), wFog * 0.55) * 0.95);
      c += vec3(0.4, 0.43, 0.5) * wFlash * vis * exp(-max(h, 0.0) * 4.0) * 0.12;

      // ---- ban ngày: trời xanh, mặt trời, mây trắng bông được nắng chiếu, núi xa xanh mờ ----
      if (wDay > 0.001) {
        float hh = max(h, 0.0);
        vec3 zen = vec3(0.14, 0.3, 0.64), hor = vec3(0.56, 0.66, 0.78);
        vec3 dc = mix(hor, zen, pow(smoothstep(0.0, 0.9, hh), 0.55));
        float sa = max(dot(d, sunDay), 0.0);
        dc += vec3(1.0, 0.88, 0.68) * (pow(sa, 8.0) * 0.3 + pow(sa, 90.0) * 0.9);
        float dDens = smoothstep(0.46 - wCloud * 0.42, 0.86 - wCloud * 0.3, cl + ov * ov * 0.25) * mix(smoothstep(0.02, 0.22, h) * (1.0 - smoothstep(0.75, 1.0, h)), 1.0, ov);
        // mây tự che: lấy mẫu lệch về phía mặt trời, chỗ mây dày hơn phía nắng thì tối hơn (đáy mây xám)
        float cs = cfbm((cu + sunDay.xz * 0.06) * 2.6) * 0.7 + cfbm((cu + sunDay.xz * 0.06) * 7.5 + 3.1) * 0.3;
        float shade = clamp(1.0 - (cs - cl) * 4.0, 0.45, 1.25);
        vec3 cWhite = vec3(1.0, 0.98, 0.95) * (0.62 + 0.38 * shade) * (1.0 + pow(sa, 5.0) * 0.5) * 0.95;
        vec3 cGrey = vec3(0.5, 0.53, 0.58) * (0.62 + 0.55 * cl * cl2) * (1.0 - wRain * 0.35);
        vec3 cloudD = mix(cWhite, cGrey, smoothstep(0.4, 1.0, wCloud));
        float sdisc = smoothstep(0.99955, 0.9998, sa);
        dc += vec3(40.0, 36.0, 30.0) * sdisc;
        dc = mix(dc, cloudD, dDens * mix(0.9, 1.0, ov));
        // núi xa ban ngày
        vec3 hzD = mix(hor, vec3(0.62, 0.65, 0.7), wCloud * 0.6);
        vec3 d3 = mix(hzD, vec3(0.3, 0.38, 0.46), 0.3), d2 = mix(hzD, vec3(0.22, 0.3, 0.3), 0.5), d1 = mix(hzD, vec3(0.13, 0.2, 0.13), 0.72);
        float mistD = exp(-max(h + 0.02, 0.0) * 30.0) * 0.45;
        d3 = mix(d3, hzD, mistD); d2 = mix(d2, hzD, mistD * 0.8); d1 = mix(d1, hzD, mistD * 0.6);
        dc = mix(dc, d3, 1.0 - smoothstep(r3 - aa, r3 + aa, h));
        dc = mix(dc, d2, 1.0 - smoothstep(r2 - aa, r2 + aa, h));
        dc = mix(dc, d1, 1.0 - smoothstep(r1 - aa, r1 + aa, h));
        vec3 fogD = vec3(0.64, 0.67, 0.7) * (1.0 - wRain * 0.3);
        dc = mix(dc, fogD, vis * max(exp(-hh * mix(9.0, 1.5, wFog)), wFog * 0.55) * 0.95);
        dc += vec3(0.5, 0.55, 0.7) * wFlash * 0.25;
        c = mix(c, dc, wDay);
      }
      gl_FragColor = vec4(c, 1.0);
    }`,
});

export type PoolSpec = {
  x0: number; x1: number; z0: number; z1: number; y: number; depth: number;
  lamps: THREE.Vector3[];
  /** thành hồ hở (không có tường) theo -x, +x, -z, +z */
  open?: [boolean, boolean, boolean, boolean];
  foam?: number;
  wave?: number;
  /** dòng chảy (m/s) về phía mép tràn */
  flow?: [number, number];
  /** mép tràn: [trục 0=x 1=z, toạ độ] — nước chảy nhanh dần khi tới gần */
  spill?: [number, number];
  /** chỗ màn nước rơi xuống: [x, z0, z1, độ mạnh] */
  lines?: [number, number, number, number][];
  /** chỗ tia phun rơi: [x, z, độ mạnh] */
  pts?: [number, number, number][];
  /** khoảng trống giữa hồ (hố ngồi): [x0, z0, x1, z1] */
  hole?: [number, number, number, number];
  /** màu gạch mosaic */
  tile?: [string, string];
};

export function waterMat(s: PoolSpec, slopes: THREE.Texture) {
  const c = new THREE.Vector3((s.x0 + s.x1) / 2, s.y, (s.z0 + s.z1) / 2);
  const lamps = Array.from({ length: 8 }, (_, i) => (s.lamps[i] ? s.lamps[i].clone().sub(c) : new THREE.Vector3()));
  const o = s.open ?? [false, false, false, false];
  const lines = Array.from({ length: 4 }, (_, i) => (s.lines?.[i] ? new THREE.Vector4(...s.lines[i]) : new THREE.Vector4()));
  const pts = Array.from({ length: 6 }, (_, i) => (s.pts?.[i] ? new THREE.Vector3(...s.pts[i]) : new THREE.Vector3()));
  const hole = s.hole ? new THREE.Vector4(s.hole[0] - c.x, s.hole[1] - c.z, s.hole[2] - c.x, s.hole[3] - c.z) : new THREE.Vector4(1, 1, 0, 0);
  const tile = s.tile ?? ["#9fd3dc", "#5fa7bd"];
  return new THREE.ShaderMaterial({
    uniforms: {
      time: TIME, ...envUniforms(), slopes: { value: slopes },
      hs: { value: new THREE.Vector2((s.x1 - s.x0) / 2, (s.z1 - s.z0) / 2) },
      center: { value: c },
      depth: { value: s.depth },
      openS: { value: new THREE.Vector4(+o[0], +o[1], +o[2], +o[3]) },
      lamps: { value: lamps }, nLamps: { value: s.lamps.length },
      foam: { value: s.foam ?? 0 }, wave: { value: s.wave ?? 1 },
      flow: { value: new THREE.Vector2(...(s.flow ?? [0, 0])) },
      spill: { value: new THREE.Vector3(s.spill ? s.spill[0] : -1, s.spill ? s.spill[1] : 0, 0) },
      lines: { value: lines }, nLines: { value: s.lines?.length ?? 0 },
      pts: { value: pts }, nPts: { value: s.pts?.length ?? 0 },
      hole: { value: hole },
      tileA: { value: new THREE.Color(tile[0]) }, tileB: { value: new THREE.Color(tile[1]) },
      wRain: W.rain, wFlash: W.flash, wWind: W.wind, wDay: W.day, wCloud: W.cloud,
    },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `
      uniform float time; uniform vec2 hs; uniform vec3 center; uniform float depth; uniform vec4 openS;
      uniform vec3 lamps[8]; uniform int nLamps; uniform float foam; uniform float wave; uniform vec2 flow; uniform vec3 spill;
      uniform vec4 lines[4]; uniform int nLines; uniform vec3 pts[6]; uniform int nPts; uniform vec4 hole;
      uniform sampler2D slopes; uniform vec3 tileA; uniform vec3 tileB;
      uniform float wRain; uniform float wFlash; uniform float wWind; uniform float wDay; uniform float wCloud;
      varying vec3 vW;
      ${SKY_GLSL}
      ${ENV_GLSL}
      ${SAFE_GLSL}
      ${NOISE_GLSL}
      vec2 sl(vec2 uv){ return texture2D(slopes, uv).xy * 2.0 - 1.0; }
      float caustic(vec2 p){
        float c = 0.0;
        for (int i = 0; i < 3; i++) {
          float fi = float(i);
          vec2 q = p * (2.1 + fi * 1.1) + vec2(time * (0.31 + fi * 0.1), -time * (0.23 + fi * 0.13));
          q += vec2(sin(q.y * 0.7 + time * 0.4), cos(q.x * 0.6 - time * 0.3)) * 0.6;
          c += pow(1.0 - abs(sin(q.x + sin(q.y * 1.3 + fi))) * abs(sin(q.y + sin(q.x * 1.1 - fi))), 7.0);
        }
        return c / 3.0;
      }
      vec3 tiles(vec2 p){
        vec2 q = p / 0.025;
        vec2 id = floor(q), f = fract(q) - 0.5;
        float fw = clamp(length(fwidth(q)) * 1.5, 0.0, 1.0);
        float grout = smoothstep(0.40, 0.47, max(abs(f.x), abs(f.y))) * (1.0 - fw);
        float n = h21(id);
        vec3 base = mix(tileA, tileB, n * n) * (0.88 + 0.24 * h21(id + 7.0));
        base = mix(base, (tileA + tileB) * 0.5, fw * 0.6);
        return mix(base, vec3(0.78, 0.8, 0.78), grout * 0.8);
      }
      // giọt mưa rơi xuống mặt hồ: mỗi ô một giọt, vòng sóng lan ra rồi tắt (xét cả ô bên cạnh)
      vec2 rainRings(vec2 p, float sc, float seed, float dens){
        vec2 q = p / sc, id = floor(q);
        vec2 g = vec2(0.0);
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          vec2 c = id + vec2(float(i), float(j));
          float h = h21(c + seed);
          if (h > dens) continue;
          vec2 o = c + 0.15 + 0.7 * vec2(h21(c + seed + 3.1), h21(c + seed + 7.7));
          float ph = fract(time * (1.1 + h * 0.6) + h21(c + seed + 1.9));
          vec2 dv = q - o;
          float d = length(dv);
          float r = ph * 1.3;
          float k = (d - r) * 9.0;
          float ring = sin(k * 3.14159) * exp(-k * k * 0.6) * (1.0 - ph) * (1.0 - ph);
          g += (d > 1e-4 ? dv / d : vec2(0.0)) * ring;
        }
        return g;
      }
      float wallT(float s, float t, float h, float openNeg, float openPos){
        if (abs(t) < 1e-4) return 1e5;
        if (t > 0.0) return openPos > 0.5 ? 1e5 : (h - s) / t;
        return openNeg > 0.5 ? 1e5 : (-h - s) / t;
      }
      void main(){
        vec2 P = vW.xz;
        vec2 lp = P - center.xz;
        // ---- sóng ----
        float fl = length(flow);
        vec2 drift = flow * time;
        vec2 g = vec2(0.0);
        g += sl((P - drift * 0.7) / 3.3 + vec2(time * 0.011, time * 0.006)) * 0.06;
        g += sl((P - drift) / 1.31 + vec2(-time * 0.019, time * 0.015)) * 0.04;
        g += sl((P - drift * 1.4) / 0.47 + vec2(time * 0.045, -time * 0.039)) * 0.02;
        g *= wave;
        float foamAmt = 0.0;
        // gần mép tràn: nước bị kéo nhanh, mặt nước căng sọc theo dòng
        if (spill.x > -0.5) {
          float de = abs((spill.x < 0.5 ? P.x : P.y) - spill.y);
          float e = exp(-de * 1.6);
          vec2 fd = fl > 0.0 ? flow / fl : vec2(-1.0, 0.0);
          g += sl((P - fd * time * 1.6) / vec2(0.9, 0.9) + 0.31) * 0.035 * e;
          g += fd * sin(dot(P, fd) * 40.0 + time * 18.0) * 0.006 * e;
        }
        // màn nước rơi xuống: sóng tròn lan ra, mặt nước sủi, bọt trôi ra xa
        for (int i = 0; i < 4; i++) {
          if (i >= nLines) break;
          vec4 L = lines[i];
          float zc = clamp(P.y, L.y, L.z);
          vec2 dv = vec2(P.x - L.x, P.y - zc);
          float d = length(dv);
          vec2 dir = d > 1e-4 ? dv / d : vec2(-1.0, 0.0);
          float ph = d * 22.0 - time * 7.5 + vn(vec2(P.y * 2.0, time * 0.5)) * 3.0;
          g += dir * cos(ph) * exp(-d * 1.3) * 0.05 * L.w;
          g += (vec2(vn(P * 11.0 + time * vec2(3.1, 1.7)), vn(P * 11.0 - time * vec2(2.3, 3.3) + 5.0)) - 0.5) * 0.9 * exp(-d * 3.5) * L.w;
          // bọt: mảng bong bóng li ti trôi ra xa, càng xa càng thưa và vỡ thành vệt
          vec2 fp = vec2(d * 4.0 - time * 1.1, P.y * 2.2 + L.x);
          float f = fbm(fp) * 0.55 + fbm(fp * 3.1 + vec2(-time * 1.7, 3.0)) * 0.35 + vn(P * 38.0 + time) * 0.18;
          foamAmt += L.w * smoothstep(1.3, 0.0, d) * smoothstep(0.52 + d * 0.4, 0.92, f + exp(-d * 7.0) * 0.55);
        }
        for (int i = 0; i < 6; i++) {
          if (i >= nPts) break;
          vec3 J = pts[i];
          vec2 dv = P - J.xy;
          float d = length(dv);
          vec2 dir = d > 1e-4 ? dv / d : vec2(1.0, 0.0);
          g += dir * cos(d * 30.0 - time * 10.0) * exp(-d * 2.6) * 0.06 * J.z;
          g += (vec2(vn(P * 14.0 + time * 4.0), vn(P * 14.0 - time * 3.6 + 9.0)) - 0.5) * 0.9 * exp(-d * 7.0) * J.z;
          float f = fbm(dv * 9.0 + vec2(time * 1.3, -time * 1.1)) * 0.6 + vn(dv * 40.0 - time * 3.0) * 0.4;
          foamAmt += J.z * smoothstep(0.42, 0.0, d) * smoothstep(0.4 + d * 1.4, 0.92, f + exp(-d * 14.0) * 0.6);
        }
        if (foam > 0.0) {
          g += (vec2(vn(lp * 6.0 + time * 2.2), vn(lp * 6.0 - time * 2.6 + 7.0)) - 0.5) * 0.18 * foam;
          g += (vec2(vn(lp * 17.0 - time * 3.1), vn(lp * 17.0 + time * 2.7 + 3.0)) - 0.5) * 0.12 * foam;
          float f = fbm(lp * 2.6 + vec2(time * 0.7, -time * 0.55)) * 0.6 + fbm(lp * 7.0 - time * 1.6) * 0.5;
          foamAmt += smoothstep(0.55, 0.88, f) * foam;
        }
        if (wRain > 0.01) {
          g += rainRings(P, 0.32, 1.0, 0.25 + wRain * 0.6) * 0.09 * smoothstep(0.0, 0.3, wRain);
          g += rainRings(P + 0.17, 0.19, 9.0, wRain * 0.7) * 0.06 * smoothstep(0.2, 0.7, wRain);
          // mưa to: mặt nước lấm tấm hạt nảy
          g += (vec2(vn(P * 42.0 + time * 9.0), vn(P * 42.0 - time * 8.0 + 4.0)) - 0.5) * 0.08 * wRain * wRain;
        }
        // gió lùa: sóng lăn tăn dày hơn
        g += sl(P / 0.8 + vec2(time * 0.12, time * 0.05) * (1.0 + wWind)) * 0.03 * wWind;
        foamAmt = clamp(foamAmt, 0.0, 1.0);
        vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 V = normalize(vW - cameraPosition);
        float cosV = max(dot(-V, N), 0.0);
        float fres = 0.02 + 0.98 * pow(1.0 - cosV, 5.0);
        vec3 R = reflect(V, N);
        R.y = max(R.y, 0.015);
        vec3 refl = envBox(vW, R, 0.35 + foamAmt * 0.6);
        // ---- khúc xạ xuống đáy ----
        vec3 T = refract(V, N, 0.75);
        vec3 S = vec3(lp.x, 0.0, lp.y);
        float tF = depth / max(-T.y, 0.02);
        float tX = wallT(S.x, T.x, hs.x, openS.x, openS.y);
        float tZ = wallT(S.z, T.z, hs.y, openS.z, openS.w);
        float t = min(tF, min(tX, tZ));
        // hố ngồi giữa hồ: tia chạm thành đá tối
        float tH = 1e5;
        if (hole.x < hole.z) {
          vec2 inv = 1.0 / (T.xz + vec2(1e-5));
          vec2 ta = (hole.xy - S.xz) * inv, tb = (hole.zw - S.xz) * inv;
          vec2 tn = min(ta, tb), tx = max(ta, tb);
          float t0 = max(tn.x, tn.y), t1 = min(tx.x, tx.y);
          if (t0 > 0.0 && t0 < t1) tH = t0;
        }
        vec3 H = S + T * min(t, tH);
        float wall = t < tF ? 1.0 : 0.0;
        vec2 tc = wall > 0.5 ? (tX < tZ ? vec2(H.z, H.y) : vec2(H.x, H.y)) : H.xz;
        vec3 bottom = tiles(tc + center.xz) * (1.0 - wall * 0.08);
        if (tH < t) { bottom = vec3(0.07, 0.07, 0.08); t = tH; wall = 1.0; }
        float lk = 0.0, glow = 0.0;
        for (int i = 0; i < 8; i++) {
          if (i >= nLamps) break;
          float d = distance(H, lamps[i]);
          lk += 1.0 / (1.0 + d * d * 1.2);
          glow += smoothstep(0.14, 0.035, d) * wall;
        }
        float sunW = wDay * (1.0 - 0.85 * smoothstep(0.3, 1.0, wCloud));
        float amb = 0.1 + wDay * 0.5 + sunW * 0.9;
        vec3 lit = bottom * (amb + 0.85 * lk) * vec3(0.6, 0.92, 1.0);
        float ca = caustic(H.xz + center.xz + H.y * 0.5);
        lit += vec3(0.55, 0.9, 0.95) * ca * 0.22 * (0.25 + lk + sunW * 4.0) * (1.0 - wall * 0.5);
        lit += vec3(0.85, 1.0, 1.0) * glow * 3.0 * (1.0 - 0.8 * wDay);
        vec3 absorb = exp(-t * vec3(0.95, 0.3, 0.2));
        vec3 scatter = vec3(0.015, 0.11, 0.15) * (0.25 + lk * 0.9 + wDay * 2.2);
        lit = lit * absorb + scatter * (1.0 - absorb);
        refl += vec3(0.45, 0.5, 0.65) * wFlash * 0.35;
        vec3 col = mix(lit, refl, fres);
        // bọt trắng: sáng theo đèn hồ
        vec3 foamCol = vec3(0.7, 0.8, 0.84) * (0.42 + 0.55 * min(lk, 1.5)) + refl * 0.25;
        col = mix(col, foamCol, foamAmt * 0.8);
        gl_FragColor = cgSafe(vec4(col, 1.0));
      }`,
  });
}

/** màn nước tràn: attribute fall = chiều cao rơi (m), uv.x = mét theo bề rộng, uv.y = 0 mép trên → 1 chân */
export const sheetMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide,
  uniforms: { time: TIME, ...envUniforms() },
  vertexShader: `
    attribute float fall;
    varying vec2 vUv; varying vec3 vW; varying vec3 vN; varying float vFall;
    void main(){
      vUv = uv; vFall = fall;
      vec4 w = modelMatrix * vec4(position, 1.0);
      vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: `
    uniform float time;
    varying vec2 vUv; varying vec3 vW; varying vec3 vN; varying float vFall;
    ${SKY_GLSL}
    ${ENV_GLSL}
    ${SAFE_GLSL}
    ${NOISE_GLSL}
    void main(){
      float y = vUv.y * vFall;
      float v0 = 0.5;
      float vel = sqrt(v0 * v0 + 19.6 * y);
      float tau = (vel - v0) / 9.8; // thời gian đã rơi (s): vân trôi đúng tốc độ rơi
      float u = vUv.x;
      float q = tau - time * 0.5;
      // vân kéo dài theo chiều rơi: sợi nước mảnh, dài
      float n1 = fbm(vec2(u * 13.0, q * 3.2));
      float n2 = vn(vec2(u * 44.0, q * 7.0));
      float n3 = vn(vec2(u * 120.0, q * 16.0));
      float aer = smoothstep(0.04, 0.75, y);
      float streak = smoothstep(0.7 - aer * 0.45, 1.0, n1 * 0.6 + n2 * 0.35 + n3 * 0.2);
      // mặt nước gợn: lệch pháp tuyến theo nhiễu
      vec3 N = normalize(vN + vec3(0.0, (n2 - 0.5) * 0.25, (n3 - 0.5) * 0.35) * (0.3 + aer));
      vec3 V = normalize(vW - cameraPosition);
      if (dot(N, V) > 0.0) N = -N;
      float fres = 0.04 + 0.96 * pow(clamp(1.0 - abs(dot(V, N)), 0.0, 1.0), 5.0);
      vec3 R = reflect(V, N);
      vec3 refl = envBox(vW, R, 0.6);
      float lip = 1.0 - smoothstep(0.0, 0.06, y);
      vec3 white = vec3(0.6, 0.72, 0.78) * (0.28 + 0.45 * vUv.y);
      vec3 col = refl * fres * 1.3 + white * streak * (0.4 + 0.8 * aer);
      // thân màn nước trong: thấy đá đen phía sau, sáng loáng theo góc nhìn; phần tơi trắng đục dần
      float a = 0.06 + fres * 0.6 + streak * (0.2 + 0.65 * aer) + lip * 0.3;
      // chân màn nước vỡ thành tia
      float brk = smoothstep(0.82, 1.0, vUv.y);
      a *= 1.0 - brk * smoothstep(0.3, 0.75, n2);
      gl_FragColor = cgSafe(vec4(col, clamp(a, 0.0, 0.92)));
    }`,
});

/** tia nước của vòi phun: liền mạch lúc đầu, rơi gần mặt nước thì vỡ thành giọt */
export const jetMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { time: TIME, ...envUniforms() },
  vertexShader: `varying vec2 vUv; varying vec3 vW; varying vec3 vN;
    void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `
    uniform float time; varying vec2 vUv; varying vec3 vW; varying vec3 vN;
    ${SKY_GLSL}
    ${ENV_GLSL}
    ${SAFE_GLSL}
    ${NOISE_GLSL}
    void main(){
      float s = vUv.x;
      vec3 V = normalize(vW - cameraPosition);
      vec3 N = normalize(vN);
      float fres = 0.1 + 0.9 * pow(1.0 - abs(dot(V, N)), 3.0);
      vec3 refl = envBox(vW, reflect(V, N), 0.5);
      float n = vn(vec2(s * 60.0 - time * 22.0, vUv.y * 4.0));
      float brk = smoothstep(0.35, 0.95, s);
      float a = (0.25 + 0.6 * fres) * mix(1.0, smoothstep(0.45, 0.7, n), brk) * smoothstep(0.0, 0.04, s);
      vec3 col = refl * fres * 1.4 + vec3(0.55, 0.7, 0.78) * (0.25 + 0.4 * n) * (0.4 + brk);
      gl_FragColor = cgSafe(vec4(col, a));
    }`,
});

/** ngọn lửa bàn lửa: dải sáng cam vàng uốn lượn, cộng sáng để có quầng */
export const flameMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: { time: TIME },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform float time; varying vec2 vUv;
    ${NOISE_GLSL}
    void main(){
      float n = vn(vec2(vUv.x * 9.0, vUv.y * 3.0 - time * 3.2)) - 0.5;
      float m = vn(vec2(vUv.x * 23.0, vUv.y * 5.0 - time * 5.0)) - 0.5;
      float tongues = 0.55 + 0.45 * sin(vUv.x * 40.0 + n * 6.0);
      float h = smoothstep(1.0, 0.0, vUv.y + n * 0.35 + m * 0.2 + (1.0 - tongues) * 0.4);
      float edge = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
      float k = h * edge;
      vec3 c = mix(vec3(2.6, 0.7, 0.12), vec3(3.4, 2.2, 0.8), smoothstep(0.3, 1.0, k)) * k;
      c += vec3(0.15, 0.3, 0.9) * smoothstep(0.25, 0.0, vUv.y) * edge * 0.6;
      gl_FragColor = vec4(c, k);
    }`,
});

/*
 * Hạt: kind 0 giọt nước bắn (rơi tự do), 1 sương mịn (lơ lửng, lan rộng), 2 hơi nóng bể sục (bốc lên),
 * 3 bong bóng vỡ trên mặt bể sục. Mọi chuyển động tính trong shader theo thời gian, không tốn CPU.
 */
export const particleMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { time: TIME, pxH: { value: 800 } },
  vertexShader: `
    attribute vec3 aVel; attribute vec4 aInfo;
    uniform float time; uniform float pxH;
    varying float vA; varying float vK;
    void main(){
      float life = aInfo.y, k = aInfo.z;
      float t = fract(time / life + aInfo.x) * life;
      float u = t / life;
      vec3 p = position + aVel * t;
      float g = k < 0.5 ? 9.8 : (k < 1.5 ? 0.25 : (k < 2.5 ? -0.12 : (k < 3.5 ? 0.0 : -0.4)));
      p.y -= 0.5 * g * t * t;
      float size = aInfo.w * (k < 0.5 ? 1.0 : (k < 2.5 ? 1.0 + u * 2.2 : 0.6 + u * 0.8));
      vA = k < 0.5 ? (1.0 - u * u) : (k > 3.5 ? (1.0 - u) : sin(u * 3.14159));
      vK = k;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      float px = size * pxH * projectionMatrix[1][1] * 0.5 / max(-mv.z, 0.1);
      // hạt quá nhỏ: giữ 1.5 px nhưng mờ đi theo tỉ lệ để không nhấp nháy
      vA *= min(1.0, px / 1.5);
      gl_PointSize = max(px, 1.5);
    }`,
  fragmentShader: `
    varying float vA; varying float vK;
    void main(){
      vec2 c = gl_PointCoord - 0.5;
      float d = length(c) * 2.0;
      if (d > 1.0) discard;
      vec3 col; float a;
      if (vK < 0.5) { a = (1.0 - d * d) * 0.85; col = vec3(0.7, 0.85, 0.92) * (0.7 + 0.6 * (1.0 - d)); }
      else if (vK < 1.5) { a = pow(1.0 - d, 2.0) * 0.12; col = vec3(0.5, 0.62, 0.68); }
      else if (vK < 2.5) { a = pow(1.0 - d, 2.0) * 0.06; col = vec3(0.55, 0.58, 0.6); }
      else if (vK < 3.5) { a = smoothstep(0.5, 0.85, d) * (1.0 - d) * 1.4; col = vec3(0.8, 0.92, 0.96); }
      else { a = (1.0 - d); col = vec3(4.0, 1.6, 0.4); }
      gl_FragColor = vec4(col, a * vA);
    }`,
});
