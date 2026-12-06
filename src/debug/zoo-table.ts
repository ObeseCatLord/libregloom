/// <reference types="vite/client" />
// The sandbox table: opened with ?fixture=<name>. It hosts or joins a normal
// session, so every edit goes through the journal, the game log and rollback.
import '../style.css';
import './zoo.css';
import type { Hex } from '../hex';
import { hexKey } from '../hex';
import { invitation, joinGuest, roomCode, startHost } from '../multiplayer';
import type { Action, View } from '../session';
import { showLog } from '../game-log';
import { createBoard, conditionLook, heroColors, type Layer } from './board';
import { toFixture } from './fixture';
import { findFixture, fixtureName, saveFixture, savedFixtures } from './zoo';
import {
  allowed, area, conditionNames, distance, elementNames, enemies, exhausted, figure as findFigure, forced, lineOfSight,
  reachable, seatOf, tileMap, turnOrder, visibleFigure, type AreaPattern, type Card, type Condition, type Edit,
  type ElementName, type Figure, type Half, type Reach, type Sandbox, type Tool, type Zone,
} from './sandbox';

const params = new URLSearchParams(location.search);
const fixtureParam = params.get('fixture') ?? '';
const labelParam = params.get('labels');
const labelStyle = labelParam === 'pips' || labelParam === 'compact' ? labelParam : 'chips';
const route = new URLSearchParams(location.hash.slice(1));
let hosting = route.get('host');
const joining = route.get('join');
const seat = hosting ? 0 : Number(joining?.split('.')[1] ?? 0);

const main = document.querySelector('main')!;
document.body.classList.add('zoo-page');
document.title = 'Libregloom · Rules zoo';
document.querySelector('.header-note')!.innerHTML = '<a href="./zoo.html">Rules zoo</a> · <a href="./">Table</a>';
main.innerHTML = `
  <section class="table zoo-table" aria-label="Sandbox table">
    <div class="zoo-top">
      <div class="zoo-head">
        <p class="zoo-kicker" id="zoo-kicker">Rules zoo</p>
        <h1 id="zoo-title">Loading…</h1>
        <p class="zoo-look" id="zoo-look"></p>
      </div>
      <div class="zoo-hud">
        <ol id="zoo-track" aria-label="Initiative order"></ol>
        <div id="zoo-elements" role="group" aria-label="Elements"></div>
      </div>
    </div>
    <div class="zoo-board">
      <div id="stage"></div>
      <section id="zoo-preview" aria-label="Action preview" hidden></section>
      <div class="controls" aria-label="Camera controls">
        <button id="left" aria-label="Orbit left" title="Orbit left">↶</button>
        <button id="right" aria-label="Orbit right" title="Orbit right">↷</button>
        <button id="out" aria-label="Zoom out" title="Zoom out">−</button>
        <button id="in" aria-label="Zoom in" title="Zoom in">+</button>
        <button id="reset">Frame board</button>
      </div>
    </div>
    <section id="zoo-zones" aria-label="Card zones"></section>
  </section>
  <aside class="zoo-side">
    <div class="zoo-gm">
      <label class="zoo-switch"><input type="checkbox" id="gm-toggle"> GM mode</label>
      <span id="zoo-round"></span>
      <button id="end-round">End round</button>
    </div>
    <p id="zoo-status" role="status" aria-live="polite"></p>
    <section id="zoo-inspector" aria-label="Selected figure"></section>
    <section id="zoo-hex" aria-label="Selected hex"></section>
    <section id="zoo-objectives" aria-label="Objectives"></section>
    <details id="history-panel" open><summary>Game log</summary><ol id="game-log" aria-label="Game log"></ol></details>
    <details id="zoo-save"><summary>Save as fixture</summary>
      <form id="zoo-save-form"><label>Name <input id="zoo-save-name" pattern="[a-z0-9][a-z0-9\\-]*" required placeholder="my-edge-case"></label>
      <button>Save in this browser</button> <button type="button" id="zoo-download">Download JSON</button></form>
      <ul id="zoo-saved"></ul>
    </details>
    <section id="multiplayer" aria-label="Seats"></section>
  </aside>`;

const $ = <E extends HTMLElement>(selector: string) => document.querySelector<E>(selector)!;
const stage = $<HTMLDivElement>('#stage');
const board = createBoard(stage, labelStyle);
const statusLine = $<HTMLParagraphElement>('#zoo-status');
const preview = $<HTMLElement>('#zoo-preview');
const zonesPanel = $<HTMLElement>('#zoo-zones');
const inspector = $<HTMLElement>('#zoo-inspector');
const hexPanel = $<HTMLElement>('#zoo-hex');
const objectivesPanel = $<HTMLElement>('#zoo-objectives');
const gmToggle = $<HTMLInputElement>('#gm-toggle');
const seatsPanel = $<HTMLElement>('#multiplayer');
const logList = $<HTMLOListElement>('#game-log');

type ToolState = {
  tool: Tool | 'place' | 'summon';
  actor: string;
  card?: string;
  half?: 'top' | 'bottom';
  amount: number;
  range: number;
  targets: number;
  pattern?: AreaPattern;
  rotation: number;
  anchor?: Hex;
  chosen: string[];
  victim?: string;
  end?: Hex;
  path?: Hex[];
  conditions?: Condition[];
  infuse?: ElementName[];
  consume?: ElementName[];
  useConsume: boolean;
  summon?: { name: string; hp: number; look?: string };
};

let session: ReturnType<typeof startHost> | undefined;
let view: View | null = null;
let sb: Sandbox | null = null;
let selected: string | undefined;
let selectedHex: Hex | undefined;
let tool: ToolState | undefined;
let focused = false;

type Props = Record<string, string | number | boolean | undefined>;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node: HTMLElementTagNameMap[K] = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children);
  return node;
}
function button(label: string, action: () => void, props: Props = {}) {
  const b = el('button', { type: 'button', ...props }, label);
  b.addEventListener('click', action);
  return b;
}
function note(text: string, error = false) {
  statusLine.textContent = text;
  statusLine.classList.toggle('error', error);
}

function edit(e: Edit, reason?: string) {
  if (!session) return;
  session.submit({ type: 'sandbox-edit', edit: e, reason } satisfies Action);
}
const can = (e: Edit) => Boolean(sb && allowed(sb, seat, e));
const gmOnly = 'Turn on GM mode to change this.';
const fig = (id: string | undefined) => (sb && id ? findFigure(sb, id) : undefined);
const nameOf = (id: string | undefined) => fig(id)?.name ?? '';

// ── Tools ────────────────────────────────────────────────────────────────

function startTool(next: Omit<ToolState, 'rotation' | 'chosen' | 'useConsume'> & Partial<ToolState>) {
  tool = { rotation: 0, chosen: [], useConsume: true, ...next };
  if (tool.tool === 'aoe' && tool.pattern?.melee) fitMeleeRotation();
  refresh();
}

function toolFromHalf(actor: string, card: Card, half: 'top' | 'bottom'): ToolState[] {
  const a = card[half].action ?? {};
  const base = { actor, card: card.id, half, rotation: 0, chosen: [], useConsume: true, conditions: a.conditions, infuse: a.infuse, consume: a.consume };
  const tools: ToolState[] = [];
  if (a.attack !== undefined && a.aoe) tools.push({ ...base, tool: 'aoe', amount: a.attack, range: a.range ?? 0, targets: 99, pattern: a.aoe });
  else if (a.attack !== undefined) tools.push({ ...base, tool: 'attack', amount: a.attack, range: a.range ?? 1, targets: a.targets ?? 1 });
  if (a.push) tools.push({ ...base, tool: 'push', amount: a.push, range: a.range ?? 1, targets: 1, conditions: undefined, infuse: undefined, consume: undefined });
  if (a.pull) tools.push({ ...base, tool: 'pull', amount: a.pull, range: a.range ?? 1, targets: 1, conditions: undefined, infuse: undefined, consume: undefined });
  if (a.move) tools.push({ ...base, tool: a.fly ? 'fly' : a.jump ? 'jump' : 'move', amount: a.move, range: 0, targets: 0, conditions: undefined, infuse: undefined, consume: undefined });
  if (a.summon) tools.push({ ...base, tool: 'summon', amount: 1, range: 1, targets: 0, summon: a.summon });
  return tools;
}

const toolNames: Record<ToolState['tool'], string> = {
  move: 'Move', jump: 'Jump', fly: 'Fly', push: 'Push', pull: 'Pull', aoe: 'Area attack', attack: 'Attack',
  measure: 'Measure', place: 'Place', summon: 'Summon',
};

function reach(): Map<string, Reach> {
  if (!sb || !tool) return new Map();
  if (tool.tool === 'move' || tool.tool === 'jump' || tool.tool === 'fly') return reachable(sb, tool.actor, tool.amount, tool.tool);
  if ((tool.tool === 'push' || tool.tool === 'pull') && tool.victim) {
    return forced(sb, tool.victim, fig(tool.actor)!.hex, tool.amount, tool.tool);
  }
  return new Map();
}

type Candidate = { f: Figure; ok: boolean; why: string };
function candidates(): Candidate[] {
  if (!sb || !tool) return [];
  const actor = fig(tool.actor);
  if (!actor) return [];
  return sb.figures.filter(f => f.id !== actor.id && visibleFigure(sb!, f) && (tool!.tool === 'pull' || tool!.tool === 'push' || enemies(actor, f)))
    .map(f => {
      const range = distance(actor.hex, f.hex);
      if (range > tool!.range) return { f, ok: false, why: `range ${range}, needs ${tool!.range}` };
      if (tool!.range > 1 && !lineOfSight(sb!, actor.hex, f.hex).clear) return { f, ok: false, why: 'no line of sight' };
      if (f.conditions.includes('invisible') && enemies(actor, f)) return { f, ok: false, why: 'invisible' };
      return { f, ok: true, why: `range ${range}` };
    });
}

function areaHexes(): Hex[] {
  if (!sb || !tool?.pattern) return [];
  const actor = fig(tool.actor)!;
  if (!tool.pattern.melee && !tool.anchor) return [];
  return area(tool.pattern, actor.hex, tool.anchor ?? actor.hex, tool.rotation).filter(h => tileMap(sb!).has(hexKey(h)));
}
function areaTargets(): Figure[] {
  if (!sb || !tool) return [];
  const actor = fig(tool.actor)!;
  const keys = new Set(areaHexes().map(hexKey));
  return sb.figures.filter(f => visibleFigure(sb!, f) && keys.has(hexKey(f.hex)) && enemies(actor, f) && !f.conditions.includes('invisible'));
}
function fitMeleeRotation(towards?: Hex) {
  if (!sb || !tool?.pattern) return;
  const actor = fig(tool.actor)!;
  let best = tool.rotation;
  let score = -1;
  for (let r = 0; r < 6; r++) {
    const hexes = area(tool.pattern, actor.hex, actor.hex, r).map(hexKey);
    const value = towards ? Number(hexes.includes(hexKey(towards))) * 10 : 0;
    const hits = sb.figures.filter(f => hexes.includes(hexKey(f.hex)) && enemies(actor, f)).length + value;
    if (hits > score) { score = hits; best = r; }
  }
  tool.rotation = best;
}

function summonSpots(): Hex[] {
  if (!sb || !tool) return [];
  const actor = fig(tool.actor)!;
  const tiles = tileMap(sb);
  return [...tiles.values()].filter(t => distance(t, actor.hex) === 1 && t.terrain !== 'obstacle' && !sb!.figures.some(f => f.hp > 0 && hexKey(f.hex) === hexKey(t)));
}

function onHex(hex: Hex) {
  if (!sb) return;
  const occupant = sb.figures.find(f => visibleFigure(sb!, f) && hexKey(f.hex) === hexKey(hex))
    ?? (gmToggle.checked ? sb.figures.find(f => f.hp > 0 && hexKey(f.hex) === hexKey(hex)) : undefined);
  if (tool) {
    const t = tool;
    if (['move', 'jump', 'fly'].includes(t.tool) || (['push', 'pull'].includes(t.tool) && t.victim && !(occupant && occupant.id !== t.victim && candidates().some(c => c.ok && c.f.id === occupant.id)))) {
      const r = reach().get(hexKey(hex));
      if (r) { t.end = hex; t.path = r.path; refresh(); return; }
    }
    if (t.tool === 'push' || t.tool === 'pull') {
      const c = candidates().find(c => c.f.id === occupant?.id);
      if (c?.ok) { t.victim = c.f.id; t.end = t.path = undefined; refresh(); return; }
      if (c) { note(`${c.f.name} cannot be targeted: ${c.why}.`); return; }
    }
    if (t.tool === 'attack') {
      const c = candidates().find(c => c.f.id === occupant?.id);
      if (c?.ok) {
        t.chosen = t.chosen.includes(c.f.id) ? t.chosen.filter(id => id !== c.f.id)
          : t.targets === 1 ? [c.f.id] : [...t.chosen, c.f.id].slice(-t.targets);
        refresh();
        return;
      }
      if (c) { note(`${c.f.name} cannot be targeted: ${c.why}.`); return; }
    }
    if (t.tool === 'aoe') {
      const actor = fig(t.actor)!;
      if (t.pattern?.melee) { fitMeleeRotation(hex); refresh(); return; }
      if (distance(actor.hex, hex) > t.range) { note(`That hex is ${distance(actor.hex, hex)} away; the area must be anchored within range ${t.range}.`); return; }
      if (!lineOfSight(sb, actor.hex, hex).clear) { note('The anchor hex must be in line of sight.'); return; }
      t.anchor = hex;
      refresh();
      return;
    }
    if (t.tool === 'measure' || t.tool === 'place') { t.end = hex; refresh(); return; }
    if (t.tool === 'summon' && summonSpots().some(s => hexKey(s) === hexKey(hex))) { t.end = hex; refresh(); return; }
  }
  selected = occupant?.id;
  selectedHex = hex;
  refresh();
}

function confirmTool() {
  if (!sb || !tool) return;
  const t = tool;
  const actor = fig(t.actor)!;
  let e: Edit | undefined;
  if ((t.tool === 'move' || t.tool === 'jump' || t.tool === 'fly') && t.end) e = { kind: 'move', figure: actor.id, hex: t.end, how: t.tool, path: t.path };
  if ((t.tool === 'push' || t.tool === 'pull') && t.end && t.victim) e = { kind: 'move', figure: t.victim, hex: t.end, how: t.tool, by: actor.id, path: t.path };
  if (t.tool === 'place' && t.end) e = { kind: 'move', figure: actor.id, hex: t.end, how: 'place' };
  if (t.tool === 'attack' && t.chosen.length) e = attackEdit(t, t.chosen);
  if (t.tool === 'aoe' && areaTargets().length) e = attackEdit(t, areaTargets().map(f => f.id));
  if (t.tool === 'summon' && t.end && t.summon) {
    const count = sb.figures.filter(f => f.owner === actor.id).length + 1;
    e = { kind: 'place', figure: {
      id: `${t.summon.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${actor.id}-${count}`, name: t.summon.name, kind: 'summon',
      owner: actor.id, hex: t.end, hp: t.summon.hp, maxHp: t.summon.hp, conditions: [], look: t.summon.look ?? 'skeleton',
    } };
  }
  if (!e) return;
  tool = undefined;
  edit(e);
}
function attackEdit(t: ToolState, targets: string[]): Edit {
  const available = (t.consume ?? []).filter(e => sb!.elements[e] !== 'inert');
  const consume = t.useConsume && available.length === (t.consume ?? []).length && available.length ? available : undefined;
  return {
    kind: 'attack', attacker: t.actor, targets, value: t.amount, infuse: t.infuse, card: t.card, consume,
    // On a half with a consume, the listed conditions are the consume bonus.
    conditions: t.consume?.length && !consume ? undefined : t.conditions,
  };
}

function showPreview() {
  preview.hidden = !tool || !sb;
  preview.replaceChildren();
  if (!tool || !sb) return;
  const t = tool;
  const actor = fig(t.actor);
  if (!actor) { tool = undefined; preview.hidden = true; return; }
  const card = t.card ? sb.cards[t.card] : undefined;
  const heading = el('h2', {}, `${toolNames[t.tool]}${['move', 'jump', 'fly', 'push', 'pull'].includes(t.tool) ? ` ${t.amount}` : ['attack', 'aoe'].includes(t.tool) ? ` ${t.amount}` : ''} · ${actor.name}`);
  preview.append(heading);
  if (card && t.half) preview.append(el('p', { className: 'preview-rules' }, `${card.name} (${t.half}): ${card[t.half].text}`));
  const summary = el('p', { id: 'zoo-preview-summary' });
  const notes = el('ul', { className: 'zoo-notes' });
  let ready = false;
  if (['move', 'jump', 'fly'].includes(t.tool)) {
    const r = reach();
    if (!r.size) summary.textContent = actor.conditions.includes('immobilize') ? `${actor.name} is immobilized: no movement.`
      : actor.conditions.includes('stun') ? `${actor.name} is stunned: no abilities.` : 'No reachable hexes.';
    else if (!t.end) summary.textContent = `${r.size} reachable ${r.size === 1 ? 'hex' : 'hexes'}. Choose a highlighted hex.`;
    else {
      const chosen = r.get(hexKey(t.end))!;
      summary.textContent = `${toolNames[t.tool]} to (${t.end.q}, ${t.end.r}) · ${chosen.cost} of ${t.amount} movement`;
      for (const n of chosen.notes) notes.append(el('li', {}, n));
      ready = true;
    }
  } else if (t.tool === 'push' || t.tool === 'pull') {
    if (!t.victim) {
      const legal = candidates().filter(c => c.ok);
      summary.textContent = legal.length ? `Choose a figure within range ${t.range} to ${t.tool}.` : `No figure within range ${t.range}.`;
    } else {
      const r = reach();
      const victim = fig(t.victim)!;
      if (!r.size) summary.textContent = `${victim.name} cannot be ${t.tool}ed: no hex gets ${t.tool === 'push' ? 'farther from' : 'closer to'} ${actor.name}.`;
      else if (!t.end) summary.textContent = `${t.tool === 'push' ? 'Push' : 'Pull'} ${victim.name}: ${r.size} possible end ${r.size === 1 ? 'hex' : 'hexes'}. Each step must get ${t.tool === 'push' ? 'farther from' : 'closer to'} ${actor.name}.`;
      else {
        const chosen = r.get(hexKey(t.end))!;
        summary.textContent = `${t.tool === 'push' ? 'Push' : 'Pull'} ${victim.name} ${chosen.cost} to (${t.end.q}, ${t.end.r})${chosen.cost < t.amount ? ' (blocked early)' : ''}`;
        for (const n of chosen.notes) notes.append(el('li', {}, n));
        ready = true;
      }
    }
  } else if (t.tool === 'attack') {
    const all = candidates();
    summary.textContent = t.chosen.length
      ? `Attack ${t.amount} on ${t.chosen.map(nameOf).join(' and ')}${t.targets > 1 ? ` (${t.chosen.length} of ${t.targets} targets)` : ''}`
      : `Range ${t.range}${t.targets > 1 ? `, up to ${t.targets} targets` : ''}. Choose a highlighted enemy.`;
    for (const c of all) notes.append(el('li', { className: c.ok ? 'ok' : 'blocked' }, `${c.f.name}: ${c.ok ? c.why : `not targetable (${c.why})`}`));
    ready = t.chosen.length > 0;
  } else if (t.tool === 'aoe') {
    const targets = areaTargets();
    summary.textContent = !t.pattern?.melee && !t.anchor ? `Choose an anchor hex within range ${t.range} and in sight.`
      : targets.length ? `Hits ${targets.map(f => f.name).join(', ')}` : 'No enemies in the area. Rotate or move the anchor.';
    const allies = sb.figures.filter(f => visibleFigure(sb!, f) && areaHexes().some(h => hexKey(h) === hexKey(f.hex)) && !targets.includes(f) && f.id !== actor.id);
    for (const f of allies) notes.append(el('li', { className: 'blocked' }, `${f.name} is in the area but is not an enemy target${f.conditions.includes('invisible') ? ' (invisible)' : ''}`));
    const rotate = el('div', { className: 'zoo-rotate' },
      button('⟲ Turn', () => { t.rotation = (t.rotation + 5) % 6; refresh(); }, { title: 'Rotate left (Shift+R)' }),
      button('Turn ⟳', () => { t.rotation = (t.rotation + 1) % 6; refresh(); }, { title: 'Rotate right (R)' }));
    preview.append(rotate);
    ready = targets.length > 0;
  } else if (t.tool === 'measure') {
    if (!t.end) summary.textContent = `Choose any hex to measure from ${actor.name}.`;
    else {
      const los = lineOfSight(sb, actor.hex, t.end);
      summary.textContent = `Range ${distance(actor.hex, t.end)} to (${t.end.q}, ${t.end.r}) · line of sight ${los.clear ? 'clear' : 'blocked by a wall'}`;
    }
  } else if (t.tool === 'place') {
    summary.textContent = t.end ? `Place ${actor.name} at (${t.end.q}, ${t.end.r}), ignoring movement rules.` : 'Choose any hex. This is a GM correction.';
    ready = Boolean(t.end);
  } else if (t.tool === 'summon') {
    summary.textContent = t.end ? `Summon ${t.summon?.name} at (${t.end.q}, ${t.end.r})` : 'Choose an empty adjacent hex.';
    ready = Boolean(t.end);
  }
  preview.append(summary);
  if (notes.childElementCount) preview.append(notes);
  if ((t.tool === 'attack' || t.tool === 'aoe') && (t.consume?.length || t.infuse?.length || t.conditions?.length)) {
    const extras = el('div', { className: 'zoo-extras' });
    if (t.conditions?.length && !t.consume?.length) extras.append(el('span', {}, `Applies ${t.conditions.join(', ')}.`));
    if (t.consume?.length) {
      const available = t.consume.every(e => sb!.elements[e] !== 'inert');
      const box = el('input', { type: 'checkbox', checked: available && t.useConsume, disabled: !available });
      box.addEventListener('change', () => { t.useConsume = box.checked; });
      const bonus = t.conditions?.length ? ` to apply ${t.conditions.join(', ')}` : '';
      extras.append(el('label', {}, box, ` Consume ${t.consume.join(', ')}${bonus}${available ? '' : ' (not available)'}`));
    }
    if (t.infuse?.length) extras.append(el('span', {}, `Infuses ${t.infuse.join(', ')} after the attack.`));
    preview.append(extras);
  }
  const edits: Record<string, () => Edit | undefined> = {
    move: () => ({ kind: 'move', figure: actor.id, hex: actor.hex, how: 'move' }),
    jump: () => ({ kind: 'move', figure: actor.id, hex: actor.hex, how: 'jump' }),
    fly: () => ({ kind: 'move', figure: actor.id, hex: actor.hex, how: 'fly' }),
    push: () => ({ kind: 'move', figure: t.victim ?? actor.id, hex: actor.hex, how: 'push', by: actor.id }),
    pull: () => ({ kind: 'move', figure: t.victim ?? actor.id, hex: actor.hex, how: 'pull', by: actor.id }),
    attack: () => ({ kind: 'attack', attacker: actor.id, targets: [], value: 0 }),
    aoe: () => ({ kind: 'attack', attacker: actor.id, targets: [], value: 0 }),
    place: () => ({ kind: 'move', figure: actor.id, hex: actor.hex, how: 'place' }),
    summon: () => ({ kind: 'place', figure: { ...actor, owner: actor.id, kind: 'summon' } }),
    measure: () => undefined,
  };
  const probe = edits[t.tool]();
  const permitted = !probe || can(probe);
  const actions = el('div', { className: 'zoo-preview-actions' });
  actions.append(button('Cancel', () => { tool = undefined; refresh(); }));
  if (t.tool !== 'measure') {
    const confirm = button(`Confirm ${toolNames[t.tool].toLowerCase()}`, confirmTool, { disabled: !ready || !permitted, className: 'primary' });
    if (!permitted) confirm.title = 'Only this figure’s player, the host or the GM can confirm this.';
    actions.append(confirm);
  }
  preview.append(actions);
  if (!permitted) preview.append(el('p', { className: 'zoo-hint' }, 'Preview only: turn on GM mode, or ask this figure’s player or the host to confirm.'));
}

function layers(): { layers: Layer[]; path?: Hex[]; segment?: Parameters<typeof board.setLayers>[2] } {
  const result: Layer[] = [];
  if (!sb) return { layers: result };
  const sel = fig(selected);
  if (selectedHex && !tool) result.push({ hexes: [selectedHex], color: '#ffc580', outline: true });
  if (sel && visibleFigure(sb, sel)) result.push({ hexes: [sel.hex], color: '#ffd27a', outline: true });
  if (!tool) return { layers: result };
  const t = tool;
  const actor = fig(t.actor)!;
  result.push({ hexes: [actor.hex], color: '#ffd27a', outline: true });
  if (['move', 'jump', 'fly'].includes(t.tool)) {
    const r = reach();
    const risky = [...r.values()].filter(x => x.notes.some(n => /trap|hazard/.test(n))).map(x => x.path.at(-1)!);
    result.push({ hexes: [...r.values()].map(x => x.path.at(-1)!), color: '#64d9bf', opacity: .34 });
    result.push({ hexes: risky, color: '#ff9b5c', outline: true });
    if (t.end) result.push({ hexes: [t.end], color: '#fff0bb', outline: true });
    return { layers: result, path: t.path };
  }
  if (t.tool === 'push' || t.tool === 'pull') {
    const c = candidates();
    result.push({ hexes: c.filter(x => x.ok).map(x => x.f.hex), color: '#ff8a72', outline: true });
    if (t.victim) {
      const r = reach();
      result.push({ hexes: [fig(t.victim)!.hex], color: '#ff8a72', opacity: .45 });
      result.push({ hexes: [...r.values()].map(x => x.path.at(-1)!), color: '#b49cff', opacity: .5 });
      result.push({ hexes: [...r.values()].filter(x => x.notes.some(n => /trap|hazard/.test(n))).map(x => x.path.at(-1)!), color: '#ff9b5c', outline: true });
      if (t.end) result.push({ hexes: [t.end], color: '#fff0bb', outline: true });
    }
    return { layers: result, path: t.path };
  }
  if (t.tool === 'attack') {
    const c = candidates();
    result.push({ hexes: c.filter(x => x.ok).map(x => x.f.hex), color: '#ff8a72', opacity: .3 });
    result.push({ hexes: c.filter(x => !x.ok).map(x => x.f.hex), color: '#8a8f94', outline: true });
    result.push({ hexes: t.chosen.map(id => fig(id)!.hex), color: '#ff5a3c', opacity: .55 });
    return { layers: result };
  }
  if (t.tool === 'aoe') {
    if (!t.pattern?.melee) {
      const tiles = [...tileMap(sb).values()].filter(h => distance(h, actor.hex) <= t.range && distance(h, actor.hex) > 0);
      result.push({ hexes: tiles, color: '#f2d27a', opacity: .1 });
    }
    result.push({ hexes: areaHexes(), color: '#ff6a3d', opacity: .6 });
    result.push({ hexes: areaTargets().map(f => f.hex), color: '#ff2d1a', outline: true });
    return { layers: result };
  }
  if (t.tool === 'measure' && t.end) {
    const los = lineOfSight(sb, actor.hex, t.end);
    result.push({ hexes: [t.end], color: los.clear ? '#9cf0a0' : '#ff7f6e', outline: true });
    return { layers: result, segment: { from: los.from, to: los.to, clear: los.clear } };
  }
  if (t.tool === 'summon') {
    result.push({ hexes: summonSpots(), color: '#64d9bf', opacity: .34 });
    if (t.end) result.push({ hexes: [t.end], color: '#fff0bb', outline: true });
  }
  if (t.tool === 'place' && t.end) result.push({ hexes: [t.end], color: '#fff0bb', outline: true });
  return { layers: result };
}

// ── Panels ───────────────────────────────────────────────────────────────

function showHud(s: Sandbox) {
  const track = $<HTMLOListElement>('#zoo-track');
  track.replaceChildren(...turnOrder(s).map(entry => {
    const first = findFigure(s, entry.ids[0])!;
    const color = first.kind === 'monster' ? (first.elite ? '#e2b13a' : '#ece6d6')
      : heroColors[(seatOf(s, first) ?? 0) % heroColors.length];
    const chip = el('li', { className: `zoo-turn ${first.kind}${entry.tie ? ' tie' : ''}${entry.ids.includes(selected ?? '') ? ' current' : ''}` },
      el('b', {}, String(entry.initiative)), el('span', { className: 'dot' }), el('span', {}, entry.label));
    (chip.querySelector('.dot') as HTMLElement).style.background = color;
    if (entry.tie) { chip.append(el('em', {}, entry.tie)); chip.title = entry.tie; }
    chip.addEventListener('click', () => { selected = entry.ids[0]; selectedHex = undefined; refresh(); });
    return chip;
  }));
  const elements = $<HTMLDivElement>('#zoo-elements');
  elements.replaceChildren(...elementNames.map(e => {
    const state = s.elements[e];
    const next = state === 'inert' ? 'strong' : state === 'strong' ? 'waning' : 'inert';
    const b = button(e, () => edit({ kind: 'element', element: e, state: next }), {
      className: `zoo-element ${e} ${state}`, title: `${e}: ${state}. Click to make it ${next}.`,
    });
    b.setAttribute('aria-label', `${e}: ${state}`);
    b.append(el('small', {}, state));
    return b;
  }));
  $('#zoo-round').textContent = `Round ${s.round}`;
  const end = $<HTMLButtonElement>('#end-round');
  end.disabled = !can({ kind: 'end-round' });
  end.title = end.disabled ? gmOnly : 'Strong elements wane, waning ones go inert.';
}

function numberField(label: string, value: number, apply: (n: number) => void, disabled: boolean, min = 0, max = 99) {
  const input = el('input', { type: 'number', value: String(value), min: String(min), max: String(max), disabled });
  input.setAttribute('aria-label', label);
  input.addEventListener('change', () => { const n = Number(input.value); if (Number.isFinite(n)) apply(n); });
  return el('label', { className: 'zoo-field' }, label, input);
}

function showInspector(s: Sandbox) {
  inspector.replaceChildren();
  const f = fig(selected);
  if (!f) {
    inspector.append(el('p', { className: 'help' }, 'Choose a figure on the board or the initiative track. Drag to orbit, right-drag to pan, scroll to zoom.'));
    return;
  }
  const ownerName = f.kind === 'summon' ? nameOf(f.owner) : '';
  const kind = f.kind === 'hero' ? `Character · seat ${(f.seat ?? 0) + 1}` : f.kind === 'summon' ? `Summon of ${ownerName}`
    : `${f.elite ? 'Elite' : 'Normal'} ${f.group ?? 'monster'}${f.standee ? ` · standee ${f.standee}` : ''}`;
  const badges: string[] = [];
  if (f.flying) badges.push('flying');
  if (exhausted(s, f)) badges.push('exhausted');
  if (f.hp === 0 && f.kind !== 'hero') badges.push('defeated');
  if (s.coins[f.id]) badges.push(`${s.coins[f.id]} ${s.coins[f.id] === 1 ? 'coin' : 'coins'}`);
  inspector.append(el('h2', {}, f.name), el('p', { className: 'zoo-kind' }, kind, ...badges.map(b => el('span', { className: `zoo-badge ${b.split(' ')[0]}` }, b))));
  const gm = s.gm;
  const hpRow = el('div', { className: 'zoo-row' },
    button('−1', () => edit({ kind: 'hp', figure: f.id, hp: f.hp - 1 }), { disabled: !gm, title: gm ? 'Lose 1 HP' : gmOnly, ariaLabel: `${f.name} HP down` }),
    el('strong', { className: 'zoo-hp' }, `${f.hp} / ${f.maxHp} HP`),
    button('+1', () => edit({ kind: 'hp', figure: f.id, hp: f.hp + 1 }), { disabled: !gm, title: gm ? 'Gain 1 HP' : gmOnly, ariaLabel: `${f.name} HP up` }));
  inspector.append(hpRow);
  const conditions = el('div', { className: 'zoo-conditions-edit', role: 'group' });
  conditions.setAttribute('aria-label', 'Conditions');
  for (const c of conditionNames) {
    const on = f.conditions.includes(c);
    const e: Edit = { kind: 'condition', figure: f.id, condition: c, on: !on };
    const b = button(conditionLook[c].short, () => edit(e), { disabled: !can(e), title: `${c}${can(e) ? '' : ` · ${gmOnly}`}` });
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', c);
    b.style.setProperty('--c', conditionLook[c].color);
    conditions.append(b);
  }
  inspector.append(conditions);
  const fields = el('div', { className: 'zoo-fields' });
  fields.append(numberField('Initiative', f.initiative ?? (f.kind === 'summon' ? fig(f.owner)?.initiative ?? 0 : 0),
    n => edit({ kind: 'initiative', figure: f.id, initiative: n >= 1 ? n : null }), !gm || f.kind === 'summon'));
  const defense = (shield: number, retaliate: number) => edit({ kind: 'defense', figure: f.id, shield, retaliate });
  const defenseEdit: Edit = { kind: 'defense', figure: f.id, shield: 0, retaliate: 0 };
  fields.append(numberField('Shield', f.shield ?? 0, n => defense(n, f.retaliate ?? 0), !can(defenseEdit)));
  fields.append(numberField('Retaliate', f.retaliate ?? 0, n => defense(f.shield ?? 0, n), !can(defenseEdit)));
  if (f.kind === 'monster') {
    const box = el('input', { type: 'checkbox', checked: Boolean(f.elite), disabled: !gm });
    box.addEventListener('change', () => edit({ kind: 'elite', figure: f.id, elite: box.checked }));
    fields.append(el('label', { className: 'zoo-field check' }, box, ' Elite'));
  }
  inspector.append(fields);

  const tools = el('div', { className: 'zoo-tools', role: 'group' });
  tools.setAttribute('aria-label', 'Rule helpers');
  const generic = (label: string, next: Partial<ToolState> & { tool: ToolState['tool'] }) =>
    tools.append(button(label, () => startTool({ actor: f.id, amount: 0, range: 1, targets: 1, ...next }), {
      className: tool?.tool === next.tool && tool.actor === f.id ? 'active' : '',
    }));
  const amount = Number((inspector.querySelector('#zoo-amount') as HTMLInputElement | null)?.value ?? 2) || 2;
  generic(`Move ${amount}`, { tool: 'move', amount });
  generic(`Jump ${amount}`, { tool: 'jump', amount });
  generic(`Fly ${amount}`, { tool: 'fly', amount });
  generic(`Attack ${amount}`, { tool: 'attack', amount, range: f.kind === 'monster' ? 1 : 3, targets: 1 });
  generic(`Push ${amount}`, { tool: 'push', amount, range: 1 });
  generic(`Pull ${amount}`, { tool: 'pull', amount, range: 3 });
  generic('Measure', { tool: 'measure' });
  if (gm) generic('Place anywhere', { tool: 'place' });
  const amountField = numberField('Value', amount, () => refresh(), false, 1, 9);
  amountField.querySelector('input')!.id = 'zoo-amount';
  inspector.append(el('h3', {}, 'Rule helpers'), tools, amountField);

  const turn = el('div', { className: 'zoo-row wrap' });
  const startTurn: Edit = { kind: 'turn', figure: f.id, phase: 'start' };
  turn.append(
    button('Start turn', () => edit(startTurn), { disabled: !can(startTurn), title: 'Applies wound damage.' }),
    button('End turn', () => edit({ kind: 'turn', figure: f.id, phase: 'end' }), { disabled: !can(startTurn), title: 'Stun, immobilize, disarm, muddle, invisible and strengthen expire.' }),
  );
  const healField = el('input', { type: 'number', value: '2', min: '1', max: '9' });
  healField.setAttribute('aria-label', 'Heal amount');
  const healEdit: Edit = { kind: 'heal', figure: f.id, value: 2 };
  turn.append(el('span', { className: 'zoo-inline' }, button('Heal', () => edit({ kind: 'heal', figure: f.id, value: Number(healField.value) || 0 }), { disabled: !can(healEdit) }), healField));
  const tile = tileMap(s).get(hexKey(f.hex));
  if (tile?.loot && f.kind === 'hero') {
    const loot: Edit = { kind: 'loot', figure: f.id, hex: f.hex };
    turn.append(button(`Loot here (${tile.loot})`, () => edit(loot), { disabled: !can(loot) }));
  }
  if (gm) turn.append(button('Remove', () => { edit({ kind: 'remove', figure: f.id }); selected = undefined; }, { className: 'danger' }));
  inspector.append(turn);

  const zones = s.zones[f.id];
  if (zones && zones.discard.length >= 2) {
    const select = el('select', {}, ...zones.discard.map(id => new Option(`Lose ${s.cards[id].name}`, id)));
    select.setAttribute('aria-label', 'Card to lose');
    const rest = (lose: string): Edit => ({ kind: 'long-rest', hero: f.id, lose });
    inspector.append(el('div', { className: 'zoo-row wrap' }, button('Long rest', () => edit(rest(select.value)), { disabled: !can(rest(zones.discard[0])) }), select));
  }
}

function showHex(s: Sandbox) {
  hexPanel.replaceChildren();
  if (!selectedHex) return;
  const tile = tileMap(s).get(hexKey(selectedHex));
  if (!tile) return;
  const facts = [`Room ${tile.room}${s.revealed.includes(tile.room) ? '' : ' (hidden)'}`];
  if (tile.terrain) facts.push(tile.terrain === 'trap' ? `trap (${s.trapDamage} damage)` : tile.terrain);
  if (tile.door) facts.push(`${tile.door} door`);
  if (tile.loot) facts.push(`${tile.loot} ${tile.loot === 1 ? 'coin' : 'coins'}`);
  hexPanel.append(el('h3', {}, `Hex (${tile.q}, ${tile.r})`), el('p', {}, facts.join(' · ')));
  if (tile.door) {
    const e: Edit = { kind: 'door', hex: tile, open: tile.door === 'closed' };
    hexPanel.append(button(tile.door === 'closed' ? 'Open door' : 'Close door', () => edit(e)));
  }
  const empty = !s.figures.some(f => f.hp > 0 && hexKey(f.hex) === hexKey(tile));
  if (s.gm && empty && tile.terrain !== 'obstacle') {
    const nameInput = el('input', { value: 'Gravel Hound', required: true });
    nameInput.setAttribute('aria-label', 'New figure name');
    const kind = el('select', {}, new Option('Monster', 'monster'), new Option('Elite monster', 'elite'), new Option('Character', 'hero'));
    kind.setAttribute('aria-label', 'New figure kind');
    const hp = el('input', { type: 'number', value: '5', min: '1', max: '99' });
    hp.setAttribute('aria-label', 'New figure HP');
    const add = button('Place figure', () => {
      const base = nameInput.value.trim() || 'Figure';
      const count = s.figures.filter(f => f.group === base || f.name.startsWith(base)).length + 1;
      const hpValue = Math.max(1, Number(hp.value) || 1);
      edit({ kind: 'place', figure: {
        id: `${base.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`, name: kind.value === 'hero' ? base : `${base} ${count}`,
        kind: kind.value === 'hero' ? 'hero' : 'monster', group: kind.value === 'hero' ? undefined : base, standee: count,
        elite: kind.value === 'elite', hex: { q: tile.q, r: tile.r }, hp: hpValue, maxHp: hpValue, conditions: [],
        initiative: kind.value === 'hero' ? undefined : 50, look: kind.value === 'hero' ? 'knight' : 'orc',
      } });
    });
    hexPanel.append(el('div', { className: 'zoo-place' }, nameInput, kind, hp, add));
  }
}

function showObjectives(s: Sandbox) {
  objectivesPanel.replaceChildren();
  if (!s.objectives.length) return;
  objectivesPanel.append(el('h3', {}, 'Objectives'));
  for (const o of s.objectives) {
    objectivesPanel.append(el('div', { className: 'zoo-row' },
      el('span', {}, `${o.label} · ${o.progress}/${o.target}`),
      button('−', () => edit({ kind: 'objective', id: o.id, progress: o.progress - 1 }), { disabled: !s.gm, ariaLabel: `${o.label} down` }),
      button('+', () => edit({ kind: 'objective', id: o.id, progress: o.progress + 1 }), { disabled: !s.gm, ariaLabel: `${o.label} up` })));
  }
}

function cardHalf(s: Sandbox, hero: Figure, card: Card, half: 'top' | 'bottom', zone: Zone) {
  const h: Half = card[half];
  const tools = zone === 'hand' ? toolFromHalf(hero.id, card, half) : [];
  const b = el('button', { type: 'button', className: `zoo-half ${half}` });
  b.append(el('span', {}, h.text));
  const tags = el('span', { className: 'zoo-tags' });
  if (h.lost) tags.append(el('i', { className: 'lost', title: 'Lost after use' }, 'lost'));
  if (h.persistent) tags.append(el('i', { className: 'persistent', title: 'Stays active' }, h.uses ? `${h.uses} uses` : 'persistent'));
  if (tags.childElementCount) b.append(tags);
  b.disabled = !tools.length;
  b.setAttribute('aria-label', tools.length ? `Preview ${card.name} ${half}` : `${card.name} ${half}: ${h.text}`);
  b.title = tools.length ? `Preview ${tools.map(t => toolNames[t.tool].toLowerCase()).join(' then ')}` : h.text;
  b.addEventListener('click', () => {
    if (!tools.length) return;
    // A half with several parts (attack then push) cycles through them.
    const current = tools.findIndex(t => tool?.card === card.id && tool.half === half && tool.tool === t.tool);
    startTool(tools[(current + 1) % tools.length]);
  });
  return b;
}

function showZones(s: Sandbox) {
  zonesPanel.replaceChildren();
  const sel = fig(selected);
  const heroId = sel?.kind === 'hero' && s.zones[sel.id] ? sel.id : sel?.kind === 'summon' && sel.owner && s.zones[sel.owner] ? sel.owner
    : s.figures.find(f => f.kind === 'hero' && f.seat === seat && s.zones[f.id])?.id;
  if (!heroId) return;
  const hero = fig(heroId)!;
  const zones = s.zones[heroId];
  const head = el('header', {}, el('h2', {}, `${hero.name}’s cards`));
  if (exhausted(s, hero)) head.append(el('span', { className: 'zoo-badge exhausted' }, 'exhausted'));
  if (s.coins[hero.id]) head.append(el('span', { className: 'zoo-badge coins' }, `${s.coins[hero.id]} coins`));
  zonesPanel.append(head);
  const columns = el('div', { className: 'zoo-columns' });
  const zoneTitles: Record<Zone, string> = { hand: 'Hand', active: 'Active', discard: 'Discard', lost: 'Lost' };
  for (const zone of ['hand', 'active', 'discard', 'lost'] as Zone[]) {
    const entries = zone === 'active' ? zones.active.map(a => ({ id: a.card, active: a })) : zones[zone].map(id => ({ id, active: undefined }));
    const column = el('section', { className: `zoo-zone ${zone}` });
    column.setAttribute('aria-label', `${zoneTitles[zone]} (${entries.length})`);
    column.append(el('h3', {}, `${zoneTitles[zone]} `, el('span', {}, String(entries.length))));
    const list = el('div', { className: 'zoo-cards' });
    for (const { id, active } of entries) {
      const card = s.cards[id];
      const face = el('article', { className: `zoo-card${active ? ` active-${active.half}` : ''}` });
      face.append(el('header', {}, el('strong', {}, card.name), el('span', { className: 'init' }, String(card.initiative))));
      if (zone === 'hand' || zone === 'active') {
        face.append(cardHalf(s, hero, card, 'top', zone), cardHalf(s, hero, card, 'bottom', zone));
      } else {
        face.append(el('p', { className: 'zoo-card-text' }, `${card.top.text} / ${card.bottom.text}`));
      }
      if (active?.uses !== undefined) {
        const pips = el('div', { className: 'zoo-uses' });
        const total = card[active.half].uses ?? active.uses;
        for (let i = 0; i < total; i++) pips.append(el('i', { className: i < active.uses ? 'left' : 'spent' }));
        const use: Edit = { kind: 'uses', hero: hero.id, card: id, uses: active.uses - 1 };
        pips.append(button(`Use (${active.uses} left)`, () => edit(use), { disabled: !can(use) }));
        face.append(pips);
      }
      const move = el('select', {}, new Option('Move to…', ''),
        ...(['hand', 'discard', 'lost'] as Zone[]).filter(z => z !== zone).map(z => new Option(zoneTitles[z], z)),
        ...(zone !== 'active' ? [new Option('Active (top)', 'active:top'), new Option('Active (bottom)', 'active:bottom')] : []));
      move.setAttribute('aria-label', `Move ${card.name}`);
      const probe: Edit = { kind: 'card', hero: hero.id, card: id, to: 'discard' };
      move.disabled = !can(probe);
      if (move.disabled) move.title = gmOnly;
      move.addEventListener('change', () => {
        const [to, half] = move.value.split(':') as [Zone, 'top' | 'bottom' | undefined];
        if (to) edit({ kind: 'card', hero: hero.id, card: id, to, half });
      });
      face.append(move);
      list.append(face);
    }
    column.append(list);
    columns.append(column);
  }
  zonesPanel.append(columns);
}

function showSeats() {
  seatsPanel.replaceChildren();
  if (hosting) {
    for (const guest of [1, 2] as const) {
      const link = el('a', { href: '#join=' + invitation(hosting, guest), target: '_blank', rel: 'noopener' }, `Open seat ${guest + 1}`);
      seatsPanel.append(link);
    }
  }
  seatsPanel.append(el('a', { href: './zoo.html' }, 'All zoo fixtures'));
}

function showSaved() {
  const list = $<HTMLUListElement>('#zoo-saved');
  list.replaceChildren(...savedFixtures().map(name => el('li', {}, el('a', { href: `./?fixture=local/${name}` }, `local/${name}`))));
}

// ── Refresh ──────────────────────────────────────────────────────────────

function applyFocus(s: Sandbox) {
  if (focused || !s.focus) return;
  focused = true;
  const f = s.focus;
  selected = f.figure;
  if (!f.figure || !f.tool) return;
  const card = f.card ? s.cards[f.card] : undefined;
  const fromCard = card && f.half ? toolFromHalf(f.figure, card, f.half).find(t => t.tool === f.tool) : undefined;
  const actor = findFigure(s, f.figure);
  if (!actor) return;
  tool = fromCard ?? { tool: f.tool, actor: f.figure, amount: 2, range: actor.kind === 'monster' ? 1 : 3, targets: 1, rotation: 0, chosen: [], useConsume: true };
  if (tool.tool === 'aoe' && tool.pattern?.melee) fitMeleeRotation();
  if (f.anchor) tool.anchor = f.anchor;
  if (f.target) {
    if (tool.tool === 'push' || tool.tool === 'pull') tool.victim = f.target;
    else if (tool.tool === 'attack') tool.chosen = [f.target];
    else if (tool.tool === 'measure') tool.end = findFigure(s, f.target)?.hex;
  }
}

function refresh() {
  if (!sb) return;
  const s = sb;
  document.body.classList.toggle('gm-on', s.gm);
  gmToggle.checked = s.gm;
  if (tool && !fig(tool.actor)) tool = undefined;
  showHud(s);
  showInspector(s);
  showHex(s);
  showObjectives(s);
  showZones(s);
  showPreview();
  board.show(s, s.gm, selected);
  const { layers: layerList, path, segment } = layers();
  board.setLayers(layerList, path, segment);
}

function showView({ view: next, message }: { view: View | null; message?: string }) {
  view = next;
  if (message) note(message, true);
  else if (next) note('');
  if (!next?.sandbox) { if (!next) note(message ?? 'Connecting…'); return; }
  const changed = sb?.last !== next.sandbox.last || view?.revision !== next.revision;
  sb = next.sandbox;
  $('#zoo-kicker').textContent = `Rules zoo · ${sb.fixture.category}`;
  $('#zoo-title').textContent = sb.fixture.title;
  $('#zoo-look').textContent = sb.fixture.look;
  stage.dataset.fixture = sb.fixture.id;
  stage.dataset.revision = String(next.revision);
  applyFocus(sb);
  if (changed && tool && !message) {
    // A confirmed or remote change invalidates half-built previews except the one in progress.
    if (tool.end && !reach().has(hexKey(tool.end)) && ['move', 'jump', 'fly', 'push', 'pull'].includes(tool.tool)) tool.end = tool.path = undefined;
  }
  showLog(logList, next.log ?? [], next.revision, hosting ? askRestore : undefined);
  refresh();
  stage.dataset.ready = 'ready';
}

// ── Controls ─────────────────────────────────────────────────────────────

gmToggle.addEventListener('change', () => session?.submit({ type: 'sandbox-gm', on: gmToggle.checked }));
$('#end-round').addEventListener('click', () => edit({ kind: 'end-round' }));
$('#left').addEventListener('click', () => board.rotate(-Math.PI / 6));
$('#right').addEventListener('click', () => board.rotate(Math.PI / 6));
$('#in').addEventListener('click', () => board.zoom(1.18));
$('#out').addEventListener('click', () => board.zoom(1 / 1.18));
$('#reset').addEventListener('click', () => board.reset());
document.addEventListener('keydown', event => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
  if (event.key === 'Escape' && tool) { tool = undefined; refresh(); }
  if ((event.key === 'r' || event.key === 'R') && tool?.tool === 'aoe') {
    tool.rotation = (tool.rotation + (event.shiftKey ? 5 : 1)) % 6;
    refresh();
  }
});
let press: { x: number; y: number } | undefined;
board.canvas.addEventListener('pointerdown', event => { if (event.button === 0) press = { x: event.clientX, y: event.clientY }; });
board.canvas.addEventListener('pointerup', event => {
  if (!press || Math.hypot(event.clientX - press.x, event.clientY - press.y) > 5) { press = undefined; return; }
  press = undefined;
  const hex = board.hexAt(event.clientX, event.clientY);
  if (hex) onHex(hex);
});
board.labels.addEventListener('click', event => {
  const label = (event.target as HTMLElement).closest<HTMLElement>('.zoo-label');
  const f = fig(label?.dataset.figure);
  if (f) onHex(f.hex);
});

$<HTMLFormElement>('#zoo-save-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!sb) return;
  const name = $<HTMLInputElement>('#zoo-save-name').value.trim();
  if (!fixtureName(name)) { note('Use lowercase letters, digits and dashes.', true); return; }
  try {
    saveFixture(name, toFixture(sb, `local-${name}`, `${sb.fixture.title} (saved ${name})`));
    note(`Saved. Open it later with ?fixture=local/${name}.`);
    showSaved();
  } catch (error) { note(error instanceof Error ? error.message : 'Could not save.', true); }
});
$('#zoo-download').addEventListener('click', () => {
  if (!sb) return;
  const name = $<HTMLInputElement>('#zoo-save-name').value.trim() || sb.fixture.id.replace(/\W+/g, '-');
  const blob = new Blob([JSON.stringify(toFixture(sb, name, sb.fixture.title), null, 2)], { type: 'application/json' });
  const link = el('a', { href: URL.createObjectURL(blob), download: `${name}.json` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

const restoreDialog = document.querySelector<HTMLDialogElement>('#restore-dialog')!;
let restorePoint: number | undefined;
let restoreFrom: number | undefined;
restoreDialog.addEventListener('close', () => {
  if (restoreDialog.returnValue === 'restore' && restorePoint !== undefined && view?.revision === restoreFrom) {
    session?.submit({ type: 'table-rollback', to: restorePoint });
  }
  restorePoint = undefined;
});
function askRestore(revision: number) {
  restorePoint = revision;
  restoreFrom = view?.revision;
  restoreDialog.returnValue = 'cancel';
  document.querySelector('#restore-message')!.textContent = `Return everyone to revision ${revision}. Later edits stay visible in the log.`;
  restoreDialog.showModal();
}

if (import.meta.env.DEV) {
  Object.assign(window, { zooPoint: (hex: Hex) => board.screenPoint(hex), zooState: () => sb });
}

// ── Start ────────────────────────────────────────────────────────────────

const fixture = findFixture(fixtureParam);
if (!hosting && !joining) {
  if (!fixture) {
    $('#zoo-title').textContent = 'Unknown fixture';
    note(`No fixture named “${fixtureParam}”. Pick one from the rules zoo.`, true);
  } else {
    hosting = roomCode();
    history.replaceState(null, '', `${location.pathname}${location.search}#host=${hosting}`);
  }
}
showSeats();
showSaved();
try {
  if (hosting) {
    if (!fixture) throw Error(`No fixture named “${fixtureParam}”.`);
    session = startHost(hosting, showView, { mode: 'sandbox', fixture });
  } else if (joining) session = joinGuest(joining, showView);
  window.addEventListener('pagehide', () => session?.close(), { once: true });
} catch (error) {
  note(error instanceof Error ? error.message : 'Could not open the table.', true);
}
