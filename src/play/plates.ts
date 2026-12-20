// The small plates over the figures on the board: a hit point bar with a tick for every hit point and a longer one every fifth,
// conditions as icons, and the name only while the pointer is on the figure. They are page elements, not sprites in the
// scene, so they keep a steady size however close the camera is, can be pushed apart where figures stand close, and sit
// under the panels instead of over them. The same elements show the modifier cards an attack drew above the attacker.
import * as T from 'three';
import { iconHtml } from '../ui/icons';
import type { FigureView } from './rules';

/** The bar's picture: a track, the fill, a short tick for each hit point and a full-height one for each fifth. */
export function hpTicksSvg(hp: number, maxHp: number) {
  const max = Math.max(1, maxHp);
  // A very large pool (a boss) would be all tick: only the fifths, then only the tens.
  const minor = max <= 60, step = max <= 120 ? 5 : 10;
  let small = '', big = '';
  for (let i = 1; i < max; i++) {
    if (i % step === 0) big += `M${i} 0V10`;
    else if (minor) small += `M${i} 3.6V10`;
  }
  const fill = Math.max(0, Math.min(max, hp));
  return `<svg viewBox="0 0 ${max} 10" preserveAspectRatio="none" aria-hidden="true" focusable="false">`
    + `<rect class="trk" width="${max}" height="10"/>`
    + (fill > 0 ? `<rect class="fl" width="${fill}" height="10"/>` : '')
    + (small ? `<path class="tk minor" d="${small}"/>` : '')
    + (big ? `<path class="tk major" d="${big}"/>` : '')
    + '</svg>';
}

/** A bar element for panels: the same ticks, drawn bigger. */
export function hpTicksBar(f: { hp: number; maxHp: number }, className = 'hp-ticks') {
  const el = document.createElement('span');
  el.className = className;
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', `${f.hp} of ${f.maxHp} hit points`);
  el.innerHTML = hpTicksSvg(f.hp, f.maxHp);
  return el;
}

const sideClass = (f: FigureView) => (f.kind === 'monster' ? (f.elite ? 'monster elite' : 'monster') : f.kind === 'hero' ? 'hero' : f.kind === 'summon' ? 'summon' : f.ally ? 'hero' : 'monster');

export class Plate {
  readonly el = document.createElement('div');
  /** Where the plate hangs, above the figure's feet in world units. */
  height = 2.1;
  hidden = false;
  private key = '';
  private conds = '';
  private bar = document.createElement('span');
  private num = document.createElement('span');
  private name = document.createElement('span');
  private tags = document.createElement('span');
  constructor(readonly id: string, readonly group: T.Object3D) {
    const { el } = this;
    el.className = 'plate';
    el.dataset.figure = id;
    this.bar.className = 'plate-bar';
    this.num.className = 'plate-num';
    this.name.className = 'plate-name';
    this.tags.className = 'plate-conds';
    el.append(this.name, this.num, this.bar, this.tags);
  }
  /** `visible` mirrors what a sprite had: false while the figure plays its exit. */
  get visible() { return !this.hidden; }
  set visible(on: boolean) { this.hidden = !on; }
  set(f: FigureView, selected: boolean) {
    const key = `${f.kind}|${f.name}|${f.standee}|${f.elite}|${f.hp}/${f.maxHp}|${selected}`;
    this.el.className = `plate ${sideClass(f)}${selected ? ' sel' : ''}${f.hp <= 0 ? ' down' : ''}`;
    if (key !== this.key) {
      this.key = key;
      this.num.textContent = String(f.hp);
      this.bar.innerHTML = hpTicksSvg(f.hp, f.maxHp);
      this.name.textContent = f.kind === 'monster' ? `${f.label}${f.elite ? ' ★' : ''}` : f.label;
      this.el.setAttribute('aria-label', `${this.name.textContent}, ${f.hp} of ${f.maxHp} hit points`);
    }
    const { shield, retaliate } = f.defence;
    const statuses: [string, number][] = f.conditions.map(c => [c, 0]);
    if (retaliate) statuses.unshift(['retaliate', retaliate]);
    if (shield) statuses.unshift(['shield', shield]);
    const conds = JSON.stringify(statuses);
    if (conds !== this.conds) {
      this.conds = conds;
      this.tags.replaceChildren(...statuses.map(([name, value]) => {
        const span = document.createElement('span');
        span.className = 'plate-cond i-' + name;
        span.title = value ? name + ' ' + value : name;
        span.setAttribute('aria-label', span.title);
        const icon = iconHtml(name);
        if (icon) span.innerHTML = icon;
        else span.textContent = name.slice(0, 2);
        if (value) span.append(String(value));
        return span;
      }));
    }
    this.el.classList.toggle('has-conds', statuses.length > 0);
  }
}

type Pop = { id: string; el: HTMLElement; until: number; at: { x: number; y: number } | null };

/** The layer the plates live in, and what moves them each frame. */
export class Plates {
  private readonly layer = document.createElement('div');
  private readonly plates = new Map<string, Plate>();
  private readonly pops: Pop[] = [];
  private readonly v = new T.Vector3();
  private readonly v2 = new T.Vector3();
  private readonly v3 = new T.Vector3();
  private readonly w = new T.Vector3();
  /** The figure the pointer is on: its name shows. */
  hover: string | undefined;
  /** The page's panels (screen rectangles): a plate that would sit under one fades out instead of peeking from behind it. */
  avoid: () => DOMRect[] = () => [];
  private avoidAt = 0;
  private avoiding: DOMRect[] = [];

  constructor(host: HTMLElement, private readonly root: T.Object3D, private readonly camera: T.Camera) {
    this.layer.className = 'plates';
    this.layer.setAttribute('aria-hidden', 'true');
    host.append(this.layer);
  }

  add(plate: Plate) {
    this.plates.get(plate.id)?.el.remove();
    this.plates.set(plate.id, plate);
    this.layer.append(plate.el);
  }
  /** Replaces a plate when its figure is rebuilt (a new look), keeping one per figure. */
  replace(old: Plate, fresh: Plate) { old.el.remove(); if (this.plates.get(old.id) === old) this.plates.delete(old.id); this.add(fresh); }

  /** Cards, or any small element, floating over a figure for a moment. */
  pop(id: string, el: HTMLElement, ms: number) {
    el.classList.add('plate-pop');
    this.layer.append(el);
    this.pops.push({ id, el, until: performance.now() + ms, at: null });
  }
  /** Test hook: how many pops are showing. */
  popCount() { return this.pops.length; }
  /** Test hook: the plates now on the page (figure id, whether the name shows, the pixel box). */
  describe() {
    return [...this.plates.values()].map(p => { const r = p.el.getBoundingClientRect(); return { id: p.id, name: p.el.classList.contains('named'), hidden: p.el.style.display === 'none', x: r.left, y: r.top, w: r.width, h: r.height, opacity: Number(p.el.style.opacity || 1) }; });
  }

  private attached(o: T.Object3D) {
    let n: T.Object3D | null = o;
    while (n) { if (!n.visible) return false; if (n === this.root) return true; n = n.parent; }
    return false;
  }
  private isIn(o: T.Object3D) { let n: T.Object3D | null = o; while (n) { if (n === this.root) return true; n = n.parent; } return false; }

  /** The screen point a figure's plate hangs from, and the pixels one world unit spans there. */
  private project(group: T.Object3D, height: number, rect: DOMRect) {
    group.getWorldPosition(this.w);
    const foot = this.v.set(this.w.x, 0, this.w.z).project(this.camera);
    const side = this.v2.set(this.w.x + 1, 0, this.w.z).project(this.camera);
    const k = Math.hypot((side.x - foot.x) * rect.width / 2, (side.y - foot.y) * rect.height / 2);
    const top = this.v3.set(this.w.x, height, this.w.z).project(this.camera);
    if (top.z > 1 || top.z < -1 || foot.z > 1) return null;
    return { x: (top.x + 1) / 2 * rect.width, y: (1 - top.y) / 2 * rect.height, k, fx: (foot.x + 1) / 2 * rect.width, fy: (1 - foot.y) / 2 * rect.height };
  }

  update() {
    const host = this.layer.parentElement!;
    const rect = host.getBoundingClientRect();
    if (!rect.width) return;
    const live: { plate: Plate; x: number; y: number; w: number; h: number }[] = [];
    for (const [id, plate] of this.plates) {
      if (!this.isIn(plate.group)) { plate.el.remove(); this.plates.delete(id); continue; }
      const at = !plate.hidden && this.attached(plate.group) ? this.project(plate.group, plate.height, rect) : null;
      // Gone with its figure's feet; a figure so close that its head is above the screen keeps its plate at the top edge.
      if (!at || at.fx < -40 || at.fx > rect.width + 40 || at.fy < -10 || at.fy > rect.height + 80) { plate.el.style.display = 'none'; continue; }
      plate.el.style.display = '';
      // One steady size: a hex's width on screen, held between a readable minimum and a modest maximum.
      const w = Math.round(Math.min(84, Math.max(52, at.k * 1.5)));
      const named = this.hover === id;
      plate.el.classList.toggle('named', named);
      const h = plate.el.classList.contains('has-conds') ? 32 : 20;
      if (plate.el.dataset.w !== String(w)) { plate.el.dataset.w = String(w); plate.el.style.setProperty('--pw', `${w}px`); }
      const x = Math.min(Math.max(at.x, w / 2 + 2), rect.width - w / 2 - 2);
      live.push({ plate, x: x - w / 2, y: Math.max(at.y, 136) - h, w, h });
    }
    // Plates of figures that stand close do not lie over each other: the nearer one (lower on the screen) keeps its place, the
    // one behind lifts clear above it, and a plate that would have to lift far fades instead.
    const clock = performance.now();
    if (clock - this.avoidAt > 250) { this.avoidAt = clock; this.avoiding = this.avoid(); }
    const bounds = host.getBoundingClientRect();
    const covered = (p: { x: number; y: number; w: number; h: number }) => this.avoiding.some(r => {
      const ox = Math.min(p.x + bounds.left + p.w, r.right) - Math.max(p.x + bounds.left, r.left), oy = Math.min(p.y + bounds.top + p.h, r.bottom) - Math.max(p.y + bounds.top, r.top);
      return ox > 0 && oy > 0 && ox * oy > .3 * p.w * p.h;
    });
    live.sort((a, b) => b.y - a.y);
    const placed: typeof live = [];
    for (const p of live) {
      let lift = 0;
      for (let pass = 0; pass < 6; pass++) {
        const hit = placed.find(o => p.x < o.x + o.w + 2 && o.x < p.x + p.w + 2 && p.y - lift < o.y + o.h + 2 && o.y < p.y - lift + p.h + 2);
        if (!hit) break;
        lift = p.y - (hit.y - p.h - 2);
      }
      const far = lift > 46;
      const sel = p.plate.el.classList.contains('sel') || this.hover === p.plate.id;
      const y = far && !sel ? p.y : p.y - lift;
      const hide = covered({ x: p.x, y, w: p.w, h: p.h });
      p.plate.el.style.opacity = hide ? '0' : far && !sel ? '.28' : '1';
      p.plate.el.style.zIndex = String(Math.round(p.y) + (sel ? 1000 : 0));
      p.plate.el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(y)}px)`;
      if (!(far && !sel) && !hide) placed.push({ ...p, y });
    }
    const now = performance.now();
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const pop = this.pops[i];
      if (now > pop.until) { pop.el.remove(); this.pops.splice(i, 1); continue; }
      const entry = this.plates.get(pop.id);
      const at = entry && this.isIn(entry.group) ? this.project(entry.group, entry.height + .25, rect) : null;
      if (at) pop.at = at;
      if (!pop.at) continue;
      pop.el.style.transform = `translate(${Math.round(pop.at.x)}px, ${Math.round(pop.at.y - 30)}px) translate(-50%, -100%)`;
    }
  }
}
