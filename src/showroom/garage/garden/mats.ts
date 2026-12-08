import * as THREE from "three";
import { HAZE } from "./core";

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
};

export function extMat(o: ExtOpts = {}) {
  const m = new THREE.MeshStandardMaterial({
    map: o.map ?? null,
    normalMap: o.normalMap ?? null,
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
  m.onBeforeCompile = (s) => {
    s.uniforms.hazeCol = HAZE_U;
    s.uniforms.homeXZ = HOME_U;
    s.uniforms.specK = specK;
    s.vertexShader =
      "attribute vec3 bakeLight;\nattribute vec4 bakeDir;\nvarying vec3 vBake;\nvarying vec4 vBakeD;\nvarying vec3 vWPos;\n" +
      s.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vBake = bakeLight;
        vBakeD = vec4(normalMatrix * bakeDir.xyz, bakeDir.w);
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    s.fragmentShader =
      "varying vec3 vBake;\nvarying vec4 vBakeD;\nvarying vec3 vWPos;\nuniform vec3 hazeCol;\nuniform vec2 homeXZ;\nuniform float specK;\n" +
      s.fragmentShader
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
              vec3 Hh = normalize(D + geometryViewDir);
              float a2 = max(pow(material.roughness, 4.0), 0.0006);
              float sp = 2.0 / a2 - 2.0;
              float nh = max(dot(normal, Hh), 0.0);
              float nl = max(dot(normal, D), 0.0);
              float spec = (sp + 8.0) / 25.13 * pow(nh, sp) * nl;
              reflectedLight.directSpecular += bk * k * material.specularColor * spec * specK;
            }
            iblIrradiance = bk * PI;
            irradiance = vec3(0.0);
            radiance *= vBakeD.w * vBakeD.w;
          }
          #include <lights_fragment_end>`,
        )
        .replace(
          "#include <fog_fragment>",
          `gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeCol, smoothstep(28.0, 110.0, distance(vWPos.xz, homeXZ)) * 0.72);
          // chặn điểm ảnh lỗi (NaN) để không lan vào bản chụp môi trường và hiệu ứng toả sáng
          if (any(isnan(gl_FragColor.rgb)) || any(isinf(gl_FragColor.rgb))) gl_FragColor.rgb = vec3(0.0);`,
        );
  };
  m.customProgramCacheKey = () => "gardenExt";
  return m;
}

/** vật liệu tự phát sáng (LED, đèn, khung cửa sáng) – không nướng, không chỉnh màu tông */
export function glowMat() {
  return new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false });
}

export function setEnv(t: THREE.Texture) {
  ENV.tex = t;
  for (const m of ENV.mats) m.envMap = t;
}
