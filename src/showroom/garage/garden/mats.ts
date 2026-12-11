import * as THREE from "three";
import { HAZE } from "./core";
import { SHELTER, W } from "./weather";
import { SUN_GLSL, SUNU } from "./sun";
import { TIME } from "./water";

/*
 * Vật liệu ngoài trời: PBR (MeshStandardMaterial) nhưng ánh sáng khuếch tán lấy từ giá trị đã nướng
 * vào đỉnh (đèn sân vườn, trời, bóng tối góc khuất). Kèm theo hướng sáng chính đã nướng nên ảnh pháp tuyến
 * (lỗ rỗ đá, thớ gỗ, sợi vải) vẫn nổi khối dưới đèn và có vệt bóng loáng theo đèn.
 * Phản xạ gương lấy từ bản chụp môi trường quanh hồ (trời, cây, tường, ánh đèn gara).
 * Đèn thật trong gara (đèn rọi xe) bị bỏ qua ở ngoài vườn để vườn không bị loang sáng.
 */

export const HAZE_U = { value: HAZE.clone() };
export const HOME_U = { value: new THREE.Vector2() };
/** môi trường phản xạ dùng chung (trời trước, sau đó thay bằng bản chụp quanh hồ) */
export const ENV: { tex: THREE.Texture | null; mats: Set<THREE.MeshStandardMaterial> } = { tex: null, mats: new Set() };

// three thay chữ NUM_*_LIGHTS bằng số đèn thật sau khi ghép shader, nên phải đổi ngay trong đoạn mã vòng lặp đèn
const NO_LIGHTS_BEGIN = THREE.ShaderChunk.lights_fragment_begin.replace(/NUM_(DIR|POINT|SPOT|RECT_AREA|HEMI|SUN)_LIGHTS\b/g, "0");

export type ExtOpts = {
  map?: THREE.Texture | null;
  normalMap?: THREE.Texture | null;
  roughnessMap?: THREE.Texture | null;
  metalnessMap?: THREE.Texture | null;
  normalScale?: number;
  roughness?: number;
  metalness?: number;
  env?: number;
  /** cường độ vệt bóng theo đèn nướng */
  spec?: number;
  leaf?: boolean;
  alphaTest?: number;
  side?: THREE.Side;
  color?: string;
  /** bề mặt ướt / sáng bóng hơn khi gần mép nước */
  sheen?: number;
  /** khi mưa ướt: màu sẫm lại bao nhiêu (đá xốp, gỗ, vải sẫm nhiều; kim loại, kính không đổi) */
  wetDark?: number;
  /** có đọng vũng nước trên mặt phẳng khi mưa (sàn đá, sàn gỗ, đất) */
  puddles?: boolean;
};

export function extMat(o: ExtOpts = {}) {
  const m = new THREE.MeshStandardMaterial({
    map: o.map ?? null,
    normalMap: o.normalMap ?? null,
    roughnessMap: o.roughnessMap ?? null,
    metalnessMap: o.metalnessMap ?? null,
    normalScale: new THREE.Vector2(o.normalScale ?? 1, o.normalScale ?? 1),
    roughness: o.roughness ?? 0.8,
    metalness: o.metalness ?? 0,
    vertexColors: true,
    fog: false,
    side: o.side ?? THREE.FrontSide,
    alphaTest: o.alphaTest ?? 0,
    color: o.color ?? "#ffffff",
  });
  if (o.leaf) m.alphaToCoverage = true;
  m.envMap = ENV.tex;
  m.envMapIntensity = o.env ?? 1;
  ENV.mats.add(m);
  const specK = { value: o.spec ?? 1 };
  const wetDark = { value: o.wetDark ?? (o.leaf ? 0.82 : (o.metalness ?? 0) > 0.5 ? 1 : 0.62) };
  const puddle = { value: o.puddles ? 1 : 0 };
  m.onBeforeCompile = (s) => {
    s.uniforms.hazeCol = HAZE_U;
    s.uniforms.homeXZ = HOME_U;
    s.uniforms.specK = specK;
    s.uniforms.wetDark = wetDark;
    s.uniforms.puddleOn = puddle;
    s.uniforms.wWet = W.wet;
    s.uniforms.wRain = W.rain;
    s.uniforms.wFlash = W.flash;
    s.uniforms.wFog = W.fog;
    s.uniforms.wWind = W.wind;
    s.uniforms.wTime = TIME;
    s.uniforms.shelter = SHELTER;
    s.uniforms.wDay = W.day;
    s.uniforms.wCloud = W.cloud;
    Object.assign(s.uniforms, SUNU);
    s.vertexShader =
      (o.leaf ? "#define LEAF\n" : "") +
      "attribute vec3 bakeLight;\nattribute vec4 bakeDir;\nvarying vec3 vBake;\nvarying vec4 vBakeD;\nvarying vec3 vWPos;\nvarying vec3 vWNor;\nuniform float wWind;\nuniform float wTime;\n" +
      s.vertexShader
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          #ifdef LEAF
          // lá rung theo gió: mỗi chùm lệch pha theo vị trí, gió mạnh thì lay mạnh và giật từng cơn
          {
            float gust = 0.6 + 0.4 * sin(wTime * 0.7 + position.x * 0.05 + position.z * 0.04);
            float amp = (0.012 + wWind * 0.1 * gust);
            vec3 q = position;
            transformed += amp * vec3(sin(wTime * 1.9 + q.x * 0.9 + q.y * 1.3) + 0.6 * wWind, 0.35 * sin(wTime * 2.7 + q.z * 1.1), cos(wTime * 1.6 + q.z * 0.8 + q.y * 1.1));
          }
          #endif`,
        )
        .replace(
          "#include <project_vertex>",
          `#include <project_vertex>
          vBake = bakeLight;
          vBakeD = vec4(normalMatrix * bakeDir.xyz, bakeDir.w);
          vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vWNor = normalize(mat3(modelMatrix) * objectNormal);`,
        );
    s.fragmentShader =
      "varying vec3 vBake;\nvarying vec4 vBakeD;\nvarying vec3 vWPos;\nvarying vec3 vWNor;\nuniform vec3 hazeCol;\nuniform vec2 homeXZ;\nuniform float specK;\n" +
      `uniform vec4 shelter[4]; uniform float wetDark; uniform float puddleOn; uniform float wWet; uniform float wRain; uniform float wFlash; uniform float wFog; uniform float wTime;
      uniform float wDay; uniform float wCloud;
      ${SUN_GLSL}
      float wh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float wn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(wh(i), wh(i + vec2(1.0, 0.0)), f.x), mix(wh(i + vec2(0.0, 1.0)), wh(i + vec2(1.0, 1.0)), f.x), f.y); }
      // gợn tròn của hạt mưa rơi xuống vũng nước: mỗi ô một hạt, vòng sóng lan ra rồi tắt
      vec2 rainRipple(vec2 p, float t){
        vec2 g = vec2(0.0);
        for (int l = 0; l < 2; l++) {
          vec2 q = p / 0.22 + float(l) * 13.7;
          vec2 id = floor(q), f = fract(q) - 0.5;
          float h = wh(id + float(l) * 5.1);
          vec2 o = (vec2(wh(id + 3.3), wh(id + 8.8)) - 0.5) * 0.5;
          float ph = fract(t * (0.8 + h * 0.6) + h);
          vec2 dv = f - o;
          float d = length(dv);
          float r = ph * 0.45;
          float ring = sin((d - r) * 60.0) * exp(-abs(d - r) * 22.0) * (1.0 - ph);
          g += (d > 1e-3 ? dv / d : vec2(0.0)) * ring;
        }
        return g;
      }
      float wetK; float puddleK;
      // số lỗi (NaN / vô cực): kiểm tra theo bit, trình dịch shader không tối ưu bỏ được như isnan()
      bool badF(float x){ return (floatBitsToUint(x) & 0x7f800000u) == 0x7f800000u; }
      bool badV(vec3 v){ return badF(v.x) || badF(v.y) || badF(v.z); }
      ` +
      s.fragmentShader
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          // ướt mưa: mặt hứng mưa (hướng lên) ướt hơn mặt đứng; vũng nước đọng ở chỗ trũng trên mặt phẳng
          {
            float upw = clamp(vWNor.y * 0.6 + 0.55, 0.0, 1.0);
            wetK = wWet * upw;
            float flatK = smoothstep(0.86, 0.97, vWNor.y);
            float pn = wn(vWPos.xz * 0.45) * 0.65 + wn(vWPos.xz * 1.7 + 4.0) * 0.35;
            puddleK = puddleOn * flatK * smoothstep(0.62, 0.7, pn + wWet * 0.32 - 0.18) * smoothstep(0.35, 0.9, wWet);
            for (int i = 0; i < 4; i++) {
              vec4 R = shelter[i];
              if (vWPos.x > R.x && vWPos.x < R.z && vWPos.z > R.y && vWPos.z < R.w) { wetK = 0.0; puddleK = 0.0; }
            }
            diffuseColor.rgb *= mix(1.0, wetDark, wetK);
            diffuseColor.rgb *= 1.0 - puddleK * 0.35;
          }`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.22), wetK * (wetDark < 0.99 ? 0.85 : 0.4));
          roughnessFactor = mix(roughnessFactor, 0.035, puddleK);`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
          if (badV(normal) || dot(normal, normal) < 1e-6) normal = badV(nonPerturbedNormal) ? vec3(0.0, 0.0, 1.0) : nonPerturbedNormal;
          if (puddleK > 0.001) {
            // vũng nước: mặt phẳng lặng như gương (che vân đá), lăn tăn gợn mưa
            vec2 rg = rainRipple(vWPos.xz, wTime) * 0.12 * smoothstep(0.02, 0.3, wRain);
            vec3 nw = normalize(vec3(-rg.x, 1.0, -rg.y));
            vec3 nv = normalize((viewMatrix * vec4(nw, 0.0)).xyz);
            normal = normalize(mix(normal, nv, puddleK));
          }`,
        )
        .replace("#include <lights_fragment_begin>", NO_LIGHTS_BEGIN)
        .replace(
          "#include <lights_fragment_end>",
          `{
            vec3 bk = vBake;
            float dk = length(vBakeD.xyz);
            if (dk > 1e-3) {
              vec3 D = vBakeD.xyz / dk;
              float k = min(dk, 1.0);
              // ảnh pháp tuyến làm sáng/tối theo hướng đèn chính (Lambert bọc)
              float rel = (dot(normal, D) * 0.5 + 0.5) / max(dot(nonPerturbedNormal, D) * 0.5 + 0.5, 0.2);
              bk *= mix(1.0, clamp(rel, 0.0, 2.2), k);
              // vệt bóng theo đèn (Blinn-Phong chuẩn hoá theo độ nhám)
              vec3 hv = D + geometryViewDir; vec3 Hh = hv * inversesqrt(max(dot(hv, hv), 1e-8));
              float a2 = max(pow(material.roughness, 4.0), 0.0006);
              float sp = 2.0 / a2 - 2.0;
              float nh = max(dot(normal, Hh), 0.0);
              float nl = max(dot(normal, D), 0.0);
              float spec = (sp + 8.0) / 25.13 * pow(nh, sp) * nl;
              reflectedLight.directSpecular += min(bk * k * material.specularColor * spec * specK * (1.0 - wDay), vec3(48.0));
            }
            // ban ngày: nắng (có bóng đổ từ bản chụp độ sâu) + ánh trời xanh + ánh hắt từ mặt đất; đèn vườn coi như tắt
            if (wDay > 0.001) {
              vec3 nW = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
              float ao = vBakeD.w;
              #ifdef LEAF
              ao = max(ao, 0.55);
              #endif
              float inside = 0.0;
              for (int i = 0; i < 4; i++) {
                vec4 R = shelter[i];
                if (vWPos.x > R.x && vWPos.x < R.z && vWPos.z > R.y && vWPos.z < R.w) inside = 1.0;
              }
              float sunK = (1.0 - 0.9 * smoothstep(0.3, 1.0, wCloud)) * (1.0 - wFog * 0.65);
              float lit = sunLit(vWPos, normalize(vWNor));
              vec3 sunC = vec3(1.0, 0.93, 0.82) * 2.4 * sunK;
              vec3 skyA = mix(vec3(0.36, 0.48, 0.7), vec3(0.6, 0.63, 0.68) * (1.0 - wRain * 0.35), smoothstep(0.2, 1.0, wCloud));
              vec3 amb = skyA * (0.55 + 0.45 * nW.y) * ao + vec3(0.3, 0.25, 0.18) * (0.5 - 0.5 * nW.y) * ao * (0.3 + sunK);
              amb *= mix(1.0, 0.15, inside);
              float nl = max(dot(nW, sunDir), 0.0);
              #ifdef LEAF
              nl = max(nl, max(-dot(nW, sunDir), 0.0) * 0.5); // lá mỏng: nắng xuyên qua sáng cả mặt sau
              #endif
              vec3 dayBk = amb + sunC * nl * lit * (1.0 - inside);
              vec3 sv = normalize((viewMatrix * vec4(sunDir, 0.0)).xyz);
              vec3 hs = sv + geometryViewDir; vec3 Hs = hs * inversesqrt(max(dot(hs, hs), 1e-8));
              float a2s = max(pow(material.roughness, 4.0), 0.0006);
              float sps = 2.0 / a2s - 2.0;
              float specS = (sps + 8.0) / 25.13 * pow(max(dot(normal, Hs), 0.0), sps) * max(dot(normal, sv), 0.0);
              reflectedLight.directSpecular += sunC * lit * (1.0 - inside) * material.specularColor * specS * specK * wDay;
              bk = mix(bk, dayBk + bk * inside * 0.7, wDay);
            }
            // chớp giông: ánh trắng xanh từ trên trời soi cả khu vườn trong tích tắc
            bk += vec3(0.55, 0.62, 0.8) * wFlash * (0.25 + 0.75 * max(vWNor.y, 0.0)) * vBakeD.w;
            iblIrradiance = bk * PI;
            irradiance = vec3(0.0);
            radiance *= vBakeD.w * vBakeD.w;
          }
          #include <lights_fragment_end>`,
        )
        .replace(
          "#include <fog_fragment>",
          `{
            // sương xa; trời sương mù thì sương dày và gần hơn, có cả lớp sương là là mặt đất
            float dh = distance(vWPos.xz, homeXZ);
            float hz = smoothstep(mix(28.0, 4.0, wFog), mix(110.0, 50.0, wFog), dh) * mix(mix(0.72, 0.38, wDay), 0.95, wFog);
            hz = max(hz, wFog * 0.55 * smoothstep(6.0, 30.0, dh) * exp(-max(vWPos.y - 1.0, 0.0) * 0.12));
            gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeCol + vec3(0.5, 0.55, 0.7) * wFlash * 0.25, hz);
          }
          // chặn điểm ảnh lỗi (NaN) để không lan vào bản chụp môi trường và hiệu ứng toả sáng
          if (badV(gl_FragColor.rgb) || badF(gl_FragColor.a)) gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          // kẹp độ sáng: vệt bóng kim loại sát đèn có thể lên hàng triệu, tràn bộ đệm 16 bit của hiệu ứng toả sáng
          // → cả khung hình đen. Trên mức này mắt vẫn thấy trắng loá như nhau.
          gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(48.0));`,
        );
  };
  m.customProgramCacheKey = () => (o.leaf ? "gardenExtLeaf" : "gardenExt");
  return m;
}

/** vật liệu tự phát sáng (LED, đèn, khung cửa sáng) – không nướng, không chỉnh màu tông */
export function glowMat() {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false });
  // ban ngày: đèn vườn tắt bớt (đèn LED dưới nắng chỉ còn sáng nhẹ)
  m.onBeforeCompile = (s) => {
    s.uniforms.wDay = W.day;
    s.fragmentShader = "uniform float wDay;\n" + s.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n diffuseColor.rgb *= 1.0 - 0.85 * wDay;");
  };
  return m;
}

export function setEnv(t: THREE.Texture) {
  ENV.tex = t;
  for (const m of ENV.mats) m.envMap = t;
}
