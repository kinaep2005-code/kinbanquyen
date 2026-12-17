import * as THREE from "three";

/**
 * Chuẩn bị sẵn để lần đầu nhìn thấy không khựng: đưa ảnh lên card đồ hoạ, dịch shader (không chặn), rồi vẽ
 * cả cảnh một lần vào một khung 4×4 điểm ảnh không hiện ra màn hình, tắt cắt bỏ theo khung nhìn cho mọi
 * vật — để cả hình học cũng được đưa lên card. Lần nhìn thật sau đó không còn gì phải chuẩn bị.
 */
let tiny: THREE.WebGLRenderTarget | null = null;

export async function warmUp(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, isAlive: () => boolean = () => true) {
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (!m) return;
    for (const x of Array.isArray(m) ? m : [m])
      for (const v of Object.values(x)) if ((v as THREE.Texture | null)?.isTexture) gl.initTexture(v as THREE.Texture);
  });
  await gl.compileAsync(scene, camera);
  if (!isAlive() || gl.getContext().isContextLost()) return;
  tiny ??= new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  const culled: THREE.Object3D[] = [];
  scene.traverse((o) => {
    if (o.frustumCulled) {
      culled.push(o);
      o.frustumCulled = false;
    }
  });
  const mask = camera.layers.mask;
  camera.layers.enableAll();
  const prev = gl.getRenderTarget();
  const autoShadow = gl.shadowMap.autoUpdate;
  gl.shadowMap.autoUpdate = false; // không vẽ lại bóng đổ cho khung nháp
  try {
    gl.setRenderTarget(tiny);
    gl.render(scene, camera);
  } finally {
    gl.setRenderTarget(prev);
    gl.shadowMap.autoUpdate = autoShadow;
    camera.layers.mask = mask;
    for (const o of culled) o.frustumCulled = true;
  }
}
