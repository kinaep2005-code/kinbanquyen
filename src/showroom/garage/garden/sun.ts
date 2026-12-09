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

const SIZE = 2048;
const HALF = 48;
let rt: THREE.WebGLRenderTarget | null = null;

export function renderSunShadow(gl: THREE.WebGLRenderer, meshes: { geo: THREE.BufferGeometry; mat: THREE.Material }[]) {
  if (!rt) {
    rt = new THREE.WebGLRenderTarget(SIZE, SIZE, { depthBuffer: true });
    rt.texture.generateMipmaps = false;
    rt.depthTexture = new THREE.DepthTexture(SIZE, SIZE, THREE.UnsignedIntType);
  }
  const cam = new THREE.OrthographicCamera(-HALF, HALF, HALF, -HALF, 1, 260);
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

/** hàm GLSL: 1 = có nắng, 0 = trong bóng (lọc mềm 3×3) */
export const SUN_GLSL = `
  uniform sampler2D sunTex; uniform mat4 sunVP; uniform float sunOn; uniform vec3 sunDir;
  float sunLit(vec3 wp, vec3 wn){
    if (sunOn < 0.5) return 1.0;
    float nl = dot(wn, sunDir);
    vec4 sc = sunVP * vec4(wp + wn * 0.06, 1.0);
    vec3 c = sc.xyz / sc.w * 0.5 + 0.5;
    if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
    float bias = 0.0006 + 0.0015 * (1.0 - clamp(nl, 0.0, 1.0));
    float s = 0.0;
    vec2 px = vec2(1.0 / ${SIZE}.0);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++)
      s += step(c.z - bias, texture2D(sunTex, c.xy + vec2(float(i), float(j)) * px * 1.3).r);
    return s / 9.0;
  }`;
