// The one place the pages make their WebGL renderer. A test-only build (VITE_TEST_DRAW=0, set by playwright.config.ts for the
// functional browser suite) gets a stand-in with the same surface that never rasterizes and never creates a GL context, so
// software WebGL does not run at all. Everything else in the page runs as normal: the scene graph, camera, controls,
// picking (raycasts use the camera and scene matrices, which the stand-in keeps current each frame), tweens and animation
// clocks. Tests that look at pixels or motion are tagged @visual and run against a build that really draws.
import * as T from 'three';

/** What the pages use of a renderer (the real one satisfies it, so does the stand-in). */
export type Renderer = Pick<T.WebGLRenderer, 'domElement' | 'setPixelRatio' | 'setSize' | 'render' | 'setAnimationLoop' | 'toneMapping' | 'toneMappingExposure' | 'outputColorSpace' | 'setClearColor' | 'dispose'> & { shadowMap: { enabled: boolean; type: T.ShadowMapType } };

/** True in the functional test build: nothing is drawn. */
export const noDraw = import.meta.env.VITE_TEST_DRAW === '0';

export function makeRenderer(params: T.WebGLRendererParameters = {}): Renderer {
  if (!noDraw) return new T.WebGLRenderer(params);
  const domElement = document.createElement('canvas');
  let loop: ((time: number) => void) | null = null;
  let raf = 0;
  const tick = (time: number) => { raf = requestAnimationFrame(tick); loop?.(time); };
  return {
    domElement,
    toneMapping: T.NoToneMapping,
    toneMappingExposure: 1,
    outputColorSpace: T.SRGBColorSpace,
    shadowMap: { enabled: false, type: T.PCFShadowMap },
    setPixelRatio() {},
    setClearColor() {},
    setSize(width: number, height: number) { domElement.width = Math.max(1, width); domElement.height = Math.max(1, height); },
    // Keeps the matrices a raycast or a screen projection reads exactly as a drawn frame would leave them.
    render(scene: T.Object3D, camera: T.Camera) {
      if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
      if (camera.parent === null && camera.matrixWorldAutoUpdate) camera.updateMatrixWorld();
    },
    setAnimationLoop(callback: ((time: number, frame?: XRFrame) => void) | null) {
      loop = callback;
      cancelAnimationFrame(raf);
      if (callback) raf = requestAnimationFrame(tick);
    },
    dispose() { cancelAnimationFrame(raf); loop = null; },
  } as unknown as Renderer;
}
