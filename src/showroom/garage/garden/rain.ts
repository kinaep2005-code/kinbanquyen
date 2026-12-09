import * as THREE from "three";
import { SHELTER, W } from "./weather";
import { ENV_GLSL, NOISE_GLSL, SKY_GLSL, TIME, envUniforms } from "./water";

/*
 * Mưa rơi: vài nghìn vệt mưa mảnh (kéo dài theo tốc độ rơi như ảnh chụp có nhoè chuyển động), nằm trong
 * một hộp bao quanh camera, lặp lại liền mạch khi camera di chuyển. Gió làm vệt mưa xiên. Không có mưa
 * dưới mái gara / trong nhà. Vệt mưa gần vách kính gara bắt ánh đèn ấm hắt ra từ trong phòng.
 *
 * Giọt mưa đọng trên mặt ngoài vách kính gara: hạt li ti đứng yên, giọt lớn thỉnh thoảng trượt xuống
 * để lại vệt nước; mỗi giọt như một thấu kính nhỏ phản chiếu đảo ngược cảnh vườn và bắt sáng đèn gara.
 */

const COUNT = 20000;

export function rainGeometry() {
  const seed = new Float32Array(COUNT * 4 * 4);
  const corner = new Float32Array(COUNT * 4 * 2);
  const idx = new Uint32Array(COUNT * 6);
  for (let i = 0; i < COUNT; i++) {
    const s = [Math.random(), Math.random(), Math.random(), Math.random()];
    for (let v = 0; v < 4; v++) {
      seed.set(s, (i * 4 + v) * 4);
      corner.set([v & 1 ? 1 : -1, v >> 1], (i * 4 + v) * 2);
    }
    idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(COUNT * 4 * 3), 3));
  g.setAttribute("seed", new THREE.BufferAttribute(seed, 4));
  g.setAttribute("corner", new THREE.BufferAttribute(corner, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

export const rainMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  uniforms: { time: TIME, wRain: W.rain, wWind: W.wind, wFlash: W.flash, wDay: W.day, shelter: SHELTER },
  vertexShader: `
    uniform float time; uniform float wRain; uniform float wWind; uniform vec4 shelter[4];
    attribute vec4 seed; attribute vec2 corner;
    varying float vA; varying vec2 vC; varying float vWarm;
    const vec3 BOX = vec3(34.0, 18.0, 34.0);
    void main(){
      vC = corner;
      vA = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      if (fract(seed.w * 7.31 + seed.x * 3.7) > wRain) return;
      float speed = 7.0 + seed.w * 3.0;
      float gust = 0.75 + 0.25 * sin(time * 0.37 + seed.x * 2.0);
      vec3 vel = vec3(-0.75, 0.0, -0.6) * wWind * 5.0 * gust + vec3(0.0, -speed, 0.0);
      vec3 base = cameraPosition - BOX * 0.5;
      vec3 p = base + mod(seed.xyz * BOX + vel * time - base, BOX);
      if (p.y < -0.4) return;
      for (int i = 0; i < 4; i++) {
        vec4 R = shelter[i];
        if (p.x > R.x && p.x < R.z && p.z > R.y && p.z < R.w && p.y < 9.0) return;
      }
      vec3 axis = normalize(vel);
      vec3 toCam = p - cameraPosition;
      float dist = length(toCam);
      float width = 0.004 + dist * 0.0007;
      vec3 side = normalize(cross(axis, toCam / dist)) * width;
      float len = speed * 0.05;
      vec3 q = p + side * corner.x - axis * len * corner.y;
      vA = 0.6 * smoothstep(0.5, 2.5, dist) * (1.0 - smoothstep(10.0, 17.0, dist)) * (0.004 / width) * (0.6 + 0.4 * seed.z);
      // ánh đèn ấm từ trong gara hắt qua kính
      vec4 G = shelter[0];
      vec2 dq = max(vec2(G.x, G.y) - p.xz, p.xz - vec2(G.z, G.w));
      vWarm = exp(-max(max(dq.x, dq.y), 0.0) * 0.55) * step(p.y, 5.0);
      gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.0);
    }`,
  fragmentShader: `
    uniform float wFlash; uniform float wDay;
    varying float vA; varying vec2 vC; varying float vWarm;
    void main(){
      float a = vA * (1.0 - abs(vC.x)) * smoothstep(0.0, 0.35, 1.0 - vC.y) * smoothstep(0.0, 0.2, vC.y);
      vec3 col = vec3(0.28, 0.31, 0.36) * (1.0 + wDay * 1.2) + vec3(0.75, 0.6, 0.42) * vWarm * (1.0 - wDay * 0.8) + vec3(0.9, 0.95, 1.1) * wFlash * 1.6;
      gl_FragColor = vec4(col * a, 1.0);
    }`,
});

/** giọt mưa trên mặt ngoài kính. hole: chỗ cửa trượt đang mở (theo toạ độ dọc vách u, cao v) */
export function glassDropMat(outward: THREE.Vector3, hole: [number, number, number, number]) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      time: TIME, ...envUniforms(), wRain: W.rain, wWet: W.wet, wFlash: W.flash, wWind: W.wind,
      outN: { value: outward.clone() }, hole: { value: new THREE.Vector4(...hole) },
    },
    vertexShader: `varying vec2 vUv; varying vec3 vW;
      void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `
      uniform float time; uniform float wRain; uniform float wWet; uniform float wFlash; uniform float wWind;
      uniform vec3 outN; uniform vec4 hole;
      varying vec2 vUv; varying vec3 vW;
      ${SKY_GLSL}
      ${ENV_GLSL}
      ${NOISE_GLSL}
      // một lớp hạt: mỗi ô tối đa một giọt tròn hơi méo; trả về (pháp tuyến xy, độ phủ, độ dày)
      vec4 beads(vec2 p, float cell, float dens, float rMin, float rMax, float seed){
        vec2 q = p / cell, id = floor(q);
        vec4 best = vec4(0.0);
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          vec2 c = id + vec2(float(i), float(j));
          float h = h21(c + seed);
          if (h > dens) continue;
          vec2 o = c + 0.5 + (vec2(h21(c + seed + 2.3), h21(c + seed + 5.1)) - 0.5) * 0.9;
          float r = mix(rMin, rMax, pow(h21(c + seed + 8.7), 2.0)) / cell;
          vec2 d = (q - o) / r;
          d.y *= 1.0 + 0.25 * (d.y < 0.0 ? 1.0 : 0.0); // đáy giọt căng hơn (trọng lực)
          float l = dot(d, d);
          if (l < 1.0 && 1.0 - l > best.w) best = vec4(d, 1.0, 1.0 - l);
        }
        return best;
      }
      void main(){
        vec2 P = vUv; // mét: u dọc vách, v chiều cao
        if (P.x > hole.x && P.x < hole.z && P.y > hole.y && P.y < hole.w) discard;
        float amt = max(smoothstep(0.0, 0.3, wRain), smoothstep(0.05, 0.6, wWet) * 0.7);
        if (amt < 0.005) discard;
        vec2 px = fwidth(P);
        // hạt li ti (mờ như sương khi ở xa) + hạt vừa
        vec4 b = beads(P, 0.018, 0.55 * amt, 0.002, 0.0055, 1.0);
        vec4 b2 = beads(P + 0.37, 0.045, 0.45 * amt, 0.004, 0.011, 7.0);
        if (b2.z > 0.0 && b2.w > b.w) b = b2;
        // giọt trượt: mỗi cột một giọt, dính rồi tuột từng đoạn, để lại vệt ướt phía trên
        float col = 0.07, ci = floor(P.x / col);
        float hc = h21(vec2(ci, 3.0));
        float tr = 0.0;
        if (hc < 0.5 * smoothstep(0.1, 0.7, wRain)) {
          float sp = 0.25 + hc * 0.9;
          float s = time * sp + hc * 17.0;
          float fall = (floor(s) + smoothstep(0.55, 1.0, fract(s))) * 0.6;
          float H = 4.4;
          float y = H - mod(fall + hc * H, H + 1.5);
          float x = (ci + 0.5) * col + (vn(vec2(P.y * 3.0, ci)) - 0.5) * col * 0.5;
          vec2 d = (P - vec2(x, y)) / vec2(0.006, 0.0085);
          float l = dot(d, d);
          if (l < 1.0 && 1.0 - l > b.w) b = vec4(d, 1.0, 1.0 - l);
          // vệt nước còn lại phía trên giọt: hạt nhỏ lấm tấm, mờ dần theo thời gian
          float above = P.y - y;
          if (above > 0.0 && above < 1.4 && abs(P.x - x) < 0.0035) {
            tr = (1.0 - above / 1.4) * 0.6;
            float tb = step(0.6, vn(vec2(P.y * 160.0, ci)));
            if (tb > 0.0 && b.w < 0.3) b = vec4((P.x - x) / 0.0035, 0.0, 1.0, 0.3);
          }
        }
        // ở xa, hạt nhỏ hơn điểm ảnh: thành lớp mờ thay vì nhấp nháy
        float sub = smoothstep(0.0015, 0.006, max(px.x, px.y));
        float cov = b.z;
        vec3 Nt = normalize(vec3(b.xy * 1.6, sqrt(max(b.w, 0.0)) + 0.2));
        // không gian vách: u dọc vách, v lên trên, n ra ngoài
        vec3 U = normalize(cross(vec3(0.0, 1.0, 0.0), outN)), Vv = vec3(0.0, 1.0, 0.0);
        vec3 N = normalize(U * Nt.x + Vv * Nt.y + outN * Nt.z);
        vec3 Vd = normalize(vW - cameraPosition);
        bool inside = dot(Vd, outN) > 0.0;
        // giọt như thấu kính: nhìn từ trong ra thấy cảnh vườn đảo ngược; nhìn từ ngoài vào thấy phòng sáng
        vec3 R = refract(Vd, inside ? N : -N, 0.75);
        R.y = -R.y * 0.6 + 0.15;
        vec3 thru = envBox(vW + outN * 0.3, normalize(R + outN * 0.2), 2.0);
        if (!inside) thru = vec3(0.9, 0.75, 0.55) * 0.5;
        // phản chiếu đèn trần gara ở mép trên giọt, viền tối ở chân giọt
        float spec = pow(max(0.0, dot(Nt.xy, vec2(-0.35, 0.8))), 6.0) * smoothstep(0.0, 0.6, length(b.xy));
        float rim = smoothstep(0.55, 1.0, length(b.xy));
        vec3 c = thru * (1.0 - rim * 0.6) + vec3(1.0, 0.9, 0.75) * spec * 1.4 + vec3(0.8, 0.85, 1.0) * wFlash * 0.6;
        float a = cov * (0.45 + rim * 0.35) + tr * 0.12;
        // hạt quá nhỏ: hoà thành màn mờ
        a = mix(a, 0.035 * amt, sub);
        c = mix(c, vec3(0.22, 0.23, 0.25) + vec3(0.7, 0.75, 0.9) * wFlash * 0.4, sub);
        gl_FragColor = vec4(c, a * amt);
      }`,
  });
}
