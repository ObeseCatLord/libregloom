// The play table's 3D view: the dressed scenario board plus standees that
// follow the seat view. Clicking or dragging reports figures and hexes back to
// the page; it never changes game state itself.
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { hexKey, hexToWorld, type Hex } from '../hex';
import { heroRecipe, monsterRecipe } from '../art/kit';
import { Torchlight } from '../art/torchlight';
import { drawBoard, frameBoard, ring, standFigure, tileGeometry, type Pickable } from '../art/scenario-board';
import type { PlayView } from './rules';

type Figures = PlayView['figures'];
export type Pick = { figure?: string; hex?: Hex; prop?: string };

const markGeometry = new T.RingGeometry(.66, .8, 40);
const actorMark = new T.MeshBasicMaterial({ color: '#ffd27a', side: T.DoubleSide, transparent: true, opacity: .95 });
const targetMark = new T.MeshBasicMaterial({ color: '#ff6a55', side: T.DoubleSide, transparent: true, opacity: .95 });
const hintMaterial = new T.MeshBasicMaterial({ color: '#8fd6c8', transparent: true, opacity: .28, depthWrite: false });
const hintGeometry = new T.CircleGeometry(.8, 6);

function badge(text: string, tone: string) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = '600 30px "Instrument Sans", system-ui, sans-serif';
  const w = Math.ceil(ctx.measureText(text).width) + 24;
  canvas.width = w; canvas.height = 44;
  ctx.font = '600 30px "Instrument Sans", system-ui, sans-serif';
  ctx.fillStyle = '#15140fdd';
  ctx.beginPath(); ctx.roundRect(0, 0, w, 44, 10); ctx.fill();
  ctx.fillStyle = tone;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 12, 23);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const sprite = new T.Sprite(new T.SpriteMaterial({ map: texture, depthTest: false }));
  sprite.scale.set(w / 110, 44 / 110, 1);
  sprite.renderOrder = 10;
  return sprite;
}

export class PlayScene {
  readonly renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  readonly camera = new T.PerspectiveCamera(36, 1, .1, 400);
  private readonly scene = new T.Scene();
  private readonly orbit: OrbitControls;
  private readonly moon = new T.DirectionalLight('#a8bce6', .9);
  private readonly board = new T.Group();
  private readonly pieces = new T.Group();
  private readonly hints = new T.Group();
  private readonly torches = new Torchlight();
  private readonly mixers = new Map<string, T.AnimationMixer>();
  private readonly figures = new Map<string, { group: T.Group; label: T.Sprite; key: string; hex: string }>();
  private pickables: Pickable[] = [];
  private boardKey = '';
  private drawing = 0;
  private framed = false;
  private top = false;
  private readonly actor = new T.Mesh(markGeometry, actorMark);
  private readonly target = new T.Mesh(markGeometry, targetMark);
  onPick: (pick: Pick) => void = () => {};
  onDrag: (figure: string, hex: Hex) => void = () => {};

  constructor(private readonly stage: HTMLElement) {
    const { renderer, scene, camera } = this;
    scene.background = new T.Color('#100f0d');
    scene.fog = new T.FogExp2('#100f0d', .014);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.35;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    stage.append(renderer.domElement);
    this.orbit = new OrbitControls(camera, renderer.domElement);
    this.orbit.maxPolarAngle = Math.PI * .48;
    scene.add(new T.HemisphereLight('#9aa8c4', '#3a2c20', 1.25));
    this.moon.position.set(-8, 16, 10);
    this.moon.castShadow = true;
    this.moon.shadow.mapSize.set(2048, 2048);
    this.moon.shadow.bias = -.0015;
    scene.add(this.moon, this.moon.target, this.board, this.pieces, this.hints, this.torches.group);
    for (const m of [this.actor, this.target]) { m.rotation.x = -Math.PI / 2; m.position.y = .13; m.visible = false; scene.add(m); }
    const clock = new T.Clock();
    renderer.setAnimationLoop(() => {
      const dt = Math.min(clock.getDelta(), .1);
      for (const m of this.mixers.values()) m.update(dt);
      this.torches.update(clock.elapsedTime);
      renderer.render(scene, camera);
    });
    new ResizeObserver(() => {
      if (!stage.clientHeight) return;
      camera.aspect = stage.clientWidth / stage.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(stage.clientWidth, stage.clientHeight, false);
    }).observe(stage);
    this.listen();
  }

  /** Brings the 3D table in line with a seat view. Resolves when models have loaded. */
  async show(view: PlayView, marks: { actor?: string; target?: string; reach?: Hex[] }) {
    const key = JSON.stringify([view.board.rooms.map(r => r.revealed), view.board.props.map(p => [p.id, p.open]), view.board.starts]);
    const loads: Promise<unknown>[] = [];
    if (key !== this.boardKey) {
      this.boardKey = key;
      const request = ++this.drawing;
      const picks: Pickable[] = [];
      loads.push(drawBoard(this.board, this.torches, { title: view.title, ...view.board }, picks, () => request !== this.drawing).then(() => {
        if (request !== this.drawing) return;
        this.pickables = [...picks, ...this.pickables.filter(p => p.kind === 'figure')];
        if (this.top) this.setTopView(true);
      }));
      this.pickables = [...picks, ...this.pickables.filter(p => p.kind === 'figure')];
      if (!this.framed) { frameBoard(this.board, this.camera, this.orbit.target, this.moon); this.orbit.update(); this.framed = true; }
    }
    loads.push(...this.placeFigures(view.figures));
    this.mark(this.actor, view.figures.find(f => f.id === marks.actor));
    this.mark(this.target, view.figures.find(f => f.id === marks.target));
    this.hints.clear();
    for (const hex of marks.reach ?? []) {
      const m = new T.Mesh(hintGeometry, hintMaterial);
      const { x, z } = hexToWorld(hex);
      m.rotation.x = -Math.PI / 2; m.rotation.z = Math.PI / 6;
      m.position.set(x, .012, z);
      this.hints.add(m);
    }
    await Promise.all(loads);
  }

  private mark(mesh: T.Mesh, f?: Figures[number]) {
    mesh.visible = Boolean(f);
    if (f) { const { x, z } = hexToWorld(f.hex); mesh.position.x = x; mesh.position.z = z; }
  }

  private placeFigures(list: Figures) {
    const loads: Promise<unknown>[] = [];
    const seen = new Set<string>();
    for (const f of list) {
      seen.add(f.id);
      const text = f.kind === 'monster' ? `${f.standee}${f.elite ? '★' : ''} ${f.hp}/${f.maxHp}` : `${f.name} ${f.hp}/${f.maxHp}`;
      const tone = f.kind === 'monster' ? (f.elite ? '#f3c35b' : '#f1ece0') : '#8fe3d6';
      const look = `${f.kind}:${f.classId}:${f.elite}`;
      let entry = this.figures.get(f.id);
      if (entry && entry.key !== look) { entry.group.removeFromParent(); this.figures.delete(f.id); entry = undefined; }
      if (!entry) {
        const plate = f.kind === 'monster' ? ring[f.elite ? 'elite' : 'normal'] : ring.hero;
        const recipe = f.kind === 'monster' ? monsterRecipe(f.classId) : heroRecipe(f.classId, f.controller ?? 0);
        const { figure, loaded } = standFigure(f.hex, plate, recipe, f.kind === 'monster' ? 1.25 : 1.35);
        figure.name = f.id;
        const label = badge(text, tone);
        label.userData.text = text;
        label.position.y = 2.05;
        figure.add(label);
        this.pieces.add(figure);
        entry = { group: figure, label, key: look, hex: '' };
        this.figures.set(f.id, entry);
        this.pickables.push({ object: figure, kind: 'figure', id: f.id, hex: f.hex, text: f.label });
        loads.push(loaded.then(built => { if (built.mixer) this.mixers.set(f.id, built.mixer); if (built.light) built.light.intensity *= .5; }));
      }
      if (entry.label.userData.text !== text) {
        const fresh = badge(text, tone);
        fresh.position.copy(entry.label.position);
        entry.group.remove(entry.label);
        entry.group.add(fresh);
        entry.label = fresh;
        fresh.userData.text = text;
      }
      if (entry.hex !== hexKey(f.hex)) {
        const { x, z } = hexToWorld(f.hex);
        entry.group.position.set(x, 0, z);
        entry.hex = hexKey(f.hex);
        const pick = this.pickables.find(p => p.kind === 'figure' && p.id === f.id);
        if (pick) pick.hex = f.hex;
      }
    }
    for (const [id, entry] of this.figures) {
      if (seen.has(id)) continue;
      entry.group.removeFromParent();
      this.figures.delete(id);
      this.mixers.delete(id);
      this.pickables = this.pickables.filter(p => !(p.kind === 'figure' && p.id === id));
    }
    return loads;
  }

  private readonly raycaster = new T.Raycaster();
  private hit(event: PointerEvent): Pick | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.raycaster.setFromCamera(new T.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1), this.camera);
    const hits = this.raycaster.intersectObjects(this.pickables.map(p => p.object), true);
    const owners = hits.map(h => this.pickables.find(p => { let o: T.Object3D | null = h.object; while (o) { if (o === p.object) return true; o = o.parent; } return false; }));
    const figure = owners.find(o => o?.kind === 'figure');
    if (figure) return { figure: figure.id, hex: figure.hex };
    const prop = owners.find(o => o?.kind === 'prop');
    const tile = owners.find(o => o?.kind === 'tile' && o.object instanceof T.Mesh && o.object.geometry === tileGeometry);
    if (prop) return { prop: prop.id, hex: prop.hex };
    return tile ? { hex: tile.hex } : null;
  }

  private listen() {
    const canvas = this.renderer.domElement;
    let down: { x: number; y: number; figure?: string } | null = null;
    canvas.addEventListener('pointerdown', event => {
      const pick = this.hit(event);
      down = { x: event.clientX, y: event.clientY, figure: pick?.figure };
      // Dragging a figure moves it instead of orbiting the camera.
      if (pick?.figure) this.orbit.enabled = false;
    });
    window.addEventListener('pointerup', event => {
      const start = down;
      down = null;
      this.orbit.enabled = true;
      if (!start || event.target !== canvas) return;
      const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6;
      const pick = this.hit(event);
      if (moved && start.figure && pick?.hex) this.onDrag(start.figure, pick.hex);
      else if (!moved && pick) this.onPick(pick);
    });
  }

  /** Looks straight down at the board (true) or from the usual angle (false). */
  setTopView(top: boolean) {
    this.top = top;
    const target = this.orbit.target;
    let distance = this.camera.position.distanceTo(target);
    if (top) {
      // Fit the revealed board, with a hex of margin, straight down.
      const box = new T.Box3().setFromObject(this.board);
      if (!box.isEmpty()) {
        const size = box.getSize(new T.Vector3());
        box.getCenter(target).setY(0);
        const half = Math.tan(T.MathUtils.degToRad(this.camera.fov) / 2);
        distance = Math.max(size.z / 2 + 1, (size.x / 2 + 1) / this.camera.aspect) / half + 2;
      }
    }
    const offset = top ? new T.Vector3(0, distance, .001) : new T.Vector3(0, 1.9, 1.15).normalize().multiplyScalar(distance);
    this.camera.position.copy(target).add(offset);
    this.orbit.update();
  }

  /** Screen position of a hex, for tests and overlays. */
  screenOf(hex: Hex) {
    const { x, z } = hexToWorld(hex);
    const v = new T.Vector3(x, .1, z).project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return { x: rect.left + (v.x + 1) / 2 * rect.width, y: rect.top + (1 - v.y) / 2 * rect.height };
  }
}
