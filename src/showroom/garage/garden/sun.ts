import * as THREE from "three";
import { HOME } from "./core";
import { SUN_DAY } from "./weather";

/*
 * Bóng nắng ban ngày: chụp độ sâu cả khu vườn từ phía mặt trời một lần (mặt trời đứng yên nên không cần
 * vẽ lại mỗi khung hình), vật liệu ngoài vườn tự đọc để biết điểm nào nằm trong bóng. Lá cây cắt theo
 * ảnh lá nên bóng dưới tán lốm đốm như nắng thật. Chỉ dựng khi trời sáng lần đầu.
 */
export const SUNU = {
  sunTex: { value: null as THREE.Texture | null },
  sunVP: { value: new THREE.Matrix4() },
  sunOn: { value: 0 },
  sunDir: { value: SUN_DAY.clone() },
};

const SIZE = 4096;
const HALF = 48;
const DEPTH = 259;
let rt: THREE.WebGLRenderTarget | null = null;

export function renderSunShadow(gl: THREE.WebGLRenderer, meshes: { geo: THREE.BufferGeometry; mat: THREE.Material }[]) {
  if (!rt) {
    rt = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: true });
    rt.texture.generateMipmaps = false;
    rt.depthTexture = new THREE.DepthTexture(SIZE, SIZE, THREE.UnsignedIntType);
  }
  const cam = new THREE.OrthographicCamera(-HALF, HALF, HALF, -HALF, 1, 1 + DEPTH);
  cam.position.copy(HOME).addScaledVector(SUN_DAY, 120);
  cam.up.set(0, 1, 0);
  cam.lookAt(HOME);
  cam.updateMatrixWorld();
  const sc = new THREE.Scene();
  const made: THREE.Material[] = [];
  for (const { geo, mat } of meshes) {
    const src = mat as THREE.MeshStandardMaterial;
    const dm = new THREE.MeshDepthMaterial({ map: src.alphaTest > 0 ? src.map : null, alphaTest: src.alphaTest, side: THREE.DoubleSide });
    made.push(dm);
    sc.add(new THREE.Mesh(geo, dm));
  }
  const prev = gl.getRenderTarget();
  gl.setRenderTarget(rt);
  gl.clear();
  gl.render(sc, cam);
  gl.setRenderTarget(prev);
  made.forEach((m) => m.dispose());
  SUNU.sunVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  SUNU.sunTex.value = rt.depthTexture;
  SUNU.sunOn.value = 1;
}

/** hàm GLSL: 1 = có nắng, 0 = trong bóng. Bóng mềm kiểu PCSS: tìm vật che → bóng càng xa vật che càng nhoè
 * (sát chân tường, chân ghế thì sắc nét; bóng tán cây cao thì mềm), lọc 16 mẫu xoay ngẫu nhiên từng điểm. */
export const SUN_GLSL = `
  uniform sampler2D sunTex; uniform mat4 sunVP; uniform float sunOn; uniform vec3 sunDir;
  const vec2 SPD[16] = vec2[16](
    vec2(-0.942, -0.399), vec2(0.946, -0.769), vec2(-0.094, -0.929), vec2(0.345, 0.294),
    vec2(-0.916, 0.458), vec2(-0.815, -0.879), vec2(-0.383, 0.277), vec2(0.975, 0.756),
    vec2(0.443, -0.975), vec2(0.537, -0.474), vec2(-0.265, -0.419), vec2(0.792, 0.191),
    vec2(-0.242, 0.997), vec2(-0.814, 0.914), vec2(0.200, 0.786), vec2(0.144, -0.141));
  float sunLit(vec3 wp, vec3 wn){
    if (sunOn < 0.5) return 1.0;
    float nl = dot(wn, sunDir);
    vec4 sc = sunVP * vec4(wp + wn * 0.04, 1.0);
    vec3 c = sc.xyz / sc.w * 0.5 + 0.5;
    if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
    float bias = 0.00012 + 0.0005 * (1.0 - clamp(nl, 0.0, 1.0));
    float a = fract(sin(dot(wp.xz + wp.y, vec2(12.9898, 78.233))) * 43758.5453) * 6.2832;
    mat2 R = mat2(cos(a), sin(a), -sin(a), cos(a));
    const float UVM = 1.0 / ${2 * HALF}.0;   // uv trên mỗi mét
    // 1) tìm vật che trong bán kính 0.45 m
    float bs = 0.0, bn = 0.0;
    for (int i = 0; i < 16; i++) {
      float d = texture2D(sunTex, c.xy + R * SPD[i] * 0.45 * UVM).r;
      if (d < c.z - bias) { bs += d; bn += 1.0; }
    }
    if (bn < 0.5) return 1.0;
    // 2) độ nhoè theo khoảng cách tới vật che (mặt trời ~0.5° + trời tán xạ)
    float gap = (c.z - bs / bn) * ${DEPTH}.0;
    float rad = clamp(gap * 0.014, 0.025, 0.45) * UVM;
    float s = 0.0;
    for (int i = 0; i < 16; i++) s += step(c.z - bias, texture2D(sunTex, c.xy + R * SPD[i] * rad).r);
    return s / 16.0;
  }`;
