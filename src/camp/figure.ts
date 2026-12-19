// A class's figure for the camp: one small turntable in the character's modal and a still on every party card. One
// WebGL renderer serves them all (a context per card would not last), and the model for a class comes through
// `figureRecipe`, so a better model per class swaps in with `registerClassModel`. The stand-ins are the CC0 kit
// figures of src/art/kit.ts.
import * as T from 'three';
import { noDraw } from '../gl';
import { buildFigure, heroRecipe, type Figure, type Recipe } from '../art/kit';

const overrides = new Map<string, Recipe>();
/** Gives a class its own figure (a recipe over the kit, or a model of its own once the kit can load one). */
export const registerClassModel = (classId: string, recipe: Recipe) => { overrides.set(classId, recipe); built.delete(classId); stills.delete(classId); };
const hash = (s: string) => [...s].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 7);
/** The recipe for a class: its own if it has one, else the kit's recipe for the class, else a stand-in picked from the id. */
export const figureRecipe = (classId: string): Recipe => overrides.get(classId) ?? heroRecipe(classId, hash(classId));

const HEIGHT = 1.8;
let gl: { renderer: T.WebGLRenderer; scene: T.Scene; camera: T.PerspectiveCamera } | null | undefined;
function stage() {
  if (gl !== undefined) return gl;
  try {
    const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = T.SRGBColorSpace;
    const scene = new T.Scene();
    scene.add(new T.HemisphereLight(0xdfe8ff, 0x3a2a1c, 1.5));
    const key = new T.DirectionalLight(0xffe2b0, 3.2); key.position.set(2.5, 3.5, 3); scene.add(key);
    const rim = new T.DirectionalLight(0x7aa0ff, 1.4); rim.position.set(-3, 2, -2.5); scene.add(rim);
    const camera = new T.PerspectiveCamera(28, 1, 0.1, 30);
    gl = { renderer, scene, camera };
  } catch { gl = null; }
  return gl;
}

const built = new Map<string, Promise<Figure>>();
const figureOf = (classId: string) => {
  if (!built.has(classId)) built.set(classId, buildFigure(figureRecipe(classId), HEIGHT));
  return built.get(classId)!;
};

// A 1x1 transparent PNG: what a still is in the no-draw test build, where nothing is rasterized.
const BLANK = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
function draw(fig: Figure, w: number, h: number, yaw: number, into?: CanvasRenderingContext2D) {
  if (noDraw) { fig.object.rotation.y = yaw; return true; }
  const s = stage();
  if (!s) return false;
  const { renderer, scene, camera } = s;
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const top = heightOf(fig);
  camera.position.set(0, top * 0.58, top * 2.45);
  camera.lookAt(0, top * 0.5, 0);
  camera.updateProjectionMatrix();
  fig.object.rotation.y = yaw;
  scene.add(fig.object);
  renderer.render(scene, camera);
  scene.remove(fig.object);
  if (into) { into.clearRect(0, 0, w, h); into.drawImage(renderer.domElement, 0, 0, w, h); }
  return true;
}
const heights = new WeakMap<Figure, number>();
/** How tall the figure stands (a creature or a scaled recipe may go past the nominal height), measured once. */
function heightOf(fig: Figure) {
  if (!heights.has(fig)) heights.set(fig, Math.max(HEIGHT, new T.Box3().setFromObject(fig.object).max.y));
  return heights.get(fig)!;
}

const stills = new Map<string, Promise<string | null>>();
let queue: Promise<unknown> = Promise.resolve();
/** A still of the class's figure as a data URL (cached), or null where WebGL is not there. */
export function figureStill(classId: string, w = 120, h = 150): Promise<string | null> {
  const key = `${classId}:${w}x${h}`;
  if (!stills.has(key)) {
    const job = queue.then(async () => {
      try {
        const fig = await figureOf(classId);
        fig.mixer?.update(0.3);
        if (!draw(fig, w * 2, h * 2, -0.45)) return null;
        return noDraw ? BLANK : stage()!.renderer.domElement.toDataURL('image/png');
      } catch { return null; }
    });
    queue = job.catch(() => {});
    stills.set(key, job);
  }
  return stills.get(key)!;
}

export interface Turntable { el: HTMLElement; dispose(): void }
/** A turntable: it turns slowly, and dragging it turns it by hand. `dispose` stops its loop. */
export function turntable(classId: string, w = 240, h = 300): Turntable {
  const canvas = document.createElement('canvas');
  canvas.width = w * 2; canvas.height = h * 2;
  canvas.className = 'turntable-canvas';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'The character’s figure. Drag to turn it.');
  canvas.tabIndex = 0;
  const ctx = canvas.getContext('2d')!;
  let yaw = -0.45; let drag: { x: number; yaw: number } | null = null; let alive = true; let fig: Figure | null = null; let last = performance.now(); let still = false;
  const host = document.createElement('div');
  host.className = 'turntable'; host.dataset.testid = 'turntable';
  host.append(canvas);
  const hint = document.createElement('span'); hint.className = 'turntable-hint'; hint.textContent = 'Drag to turn'; host.append(hint);
  canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, yaw }; canvas.setPointerCapture(e.pointerId); host.classList.add('turning'); hint.hidden = true; });
  canvas.addEventListener('pointermove', e => { if (drag) { yaw = drag.yaw + (e.clientX - drag.x) * 0.012; } });
  const end = () => { drag = null; host.classList.remove('turning'); };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') yaw -= 0.25; else if (e.key === 'ArrowRight') yaw += 0.25; });
  const frame = (now: number) => {
    if (!alive) return;
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (fig && host.isConnected) {
      if (!drag && !matchMedia('(prefers-reduced-motion: reduce)').matches) yaw += dt * 0.5;
      fig.mixer?.update(dt);
      if (!draw(fig, w * 2, h * 2, yaw, ctx)) { still = true; }
    }
    if (!still) requestAnimationFrame(frame);
  };
  void figureOf(classId).then(f => { fig = f; if (f && alive) { draw(f, w * 2, h * 2, yaw, ctx); } }).catch(() => { still = true; });
  requestAnimationFrame(frame);
  return { el: host, dispose() { alive = false; } };
}
