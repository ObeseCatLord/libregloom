// A GM batch: everything the host changed by hand between entering GM mode and leaving it, read back as plain words,
// so the table can commit it as one ruling or throw it away. Pure functions of two states (the checkpoint and now).
import { distance } from '../engine/geometry';
import type { Hex } from '../hex';
import type { Figure, PlayState } from './rules';

const at = (h: Hex) => `(${h.q}, ${h.r})`;
const same = (a: Hex, b: Hex) => a.q === b.q && a.r === b.r;
const hexes = (n: number) => `${n} hex${n === 1 ? '' : 'es'}`;
const list = (xs: string[]) => xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs[0] ?? '';

export interface BatchGhost { figure: string; hex: Hex }

/** Figures that stand somewhere else than at the checkpoint (and are still on the board): where each one was. */
export function batchGhosts(before: PlayState, after: PlayState): BatchGhost[] {
  const out: BatchGhost[] = [];
  for (const f of after.figures) {
    const was = before.figures.find(x => x.id === f.id);
    if (was && was.alive && f.alive && !same(was.hex, f.hex)) out.push({ figure: f.id, hex: was.hex });
  }
  return out;
}

/** One line per thing that changed. `cardName` turns a card id into its name. */
export function batchChanges(before: PlayState, after: PlayState, cardName: (id: number) => string = id => `card ${id}`): string[] {
  const lines: string[] = [];
  const nameOf = (f: Figure) => f.name;
  for (const f of after.figures) {
    const was = before.figures.find(x => x.id === f.id);
    if (!was) { if (f.alive) lines.push(`${nameOf(f)} added at ${at(f.hex)}`); continue; }
    const notes: string[] = [];
    if (was.alive && !f.alive) { lines.push(`${nameOf(f)}: taken off the board`); continue; }
    if (!was.alive && f.alive) notes.push(`back on the board at ${at(f.hex)}`);
    else if (!same(was.hex, f.hex)) { const d = distance(was.hex, f.hex); notes.push(`${at(was.hex)} → ${at(f.hex)}, ${hexes(d)}`); }
    if (was.hp !== f.hp || was.maxHp !== f.maxHp) notes.push(was.maxHp !== f.maxHp ? `HP ${was.hp}/${was.maxHp} → ${f.hp}/${f.maxHp}` : `HP ${was.hp} → ${f.hp}`);
    if (was.elite !== f.elite) notes.push(f.elite ? 'now elite' : 'now normal');
    const gained = f.conditions.filter(c => !was.conditions.includes(c)), lost = was.conditions.filter(c => !f.conditions.includes(c));
    if (gained.length) notes.push(`gains ${list(gained)}`);
    if (lost.length) notes.push(`loses ${list(lost)}`);
    if (was.shield !== f.shield) notes.push(`shield ${was.shield} → ${f.shield}`);
    if (was.retaliate !== f.retaliate) notes.push(`retaliate ${was.retaliate} → ${f.retaliate}`);
    // Movement reads as "Name: (2,0) → (2,3), 3 hexes"; other notes follow after a semicolon.
    if (notes.length) lines.push(`${nameOf(f)}: ${notes.join('; ')}`);
  }
  for (const h of after.heroes) {
    const was = before.heroes.find(x => x.id === h.id);
    if (!was) continue;
    const notes: string[] = [];
    const zones = ['hand', 'discard', 'lost', 'active'] as const;
    for (const card of new Set(zones.flatMap(z => [...was[z], ...h[z]]))) {
      const from = zones.find(z => was[z].includes(card)), to = zones.find(z => h[z].includes(card));
      if (from !== to) notes.push(`${cardName(card)} ${from && to ? `${from} → ${to}` : to ? `returned to the ${to}` : `left the ${from}`}`);
    }
    if (was.xp !== h.xp) notes.push(`XP ${was.xp} → ${h.xp}`);
    if (was.coins !== h.coins) notes.push(`gold ${was.coins} → ${h.coins}`);
    if (!was.exhausted && h.exhausted) notes.push('exhausted'); else if (was.exhausted && !h.exhausted) notes.push('no longer exhausted');
    if (notes.length) lines.push(`${h.member.name} cards and counters: ${notes.join('; ')}`);
  }
  for (const [el, n] of Object.entries(after.elements)) if (before.elements[el as keyof typeof after.elements] !== n) lines.push(`${el} ${['inert', 'waning', 'strong'][n]}`);
  for (const p of after.props) {
    const was = before.props.find(x => x.id === p.id);
    if (!was) lines.push(`${p.kind} added at ${at(p.hex)}`);
    else if (!was.gone && p.gone) lines.push(`${p.kind} at ${at(p.hex)} removed`);
    else if (!was.open && p.open) lines.push(`${p.kind} at ${at(p.hex)} opened`);
    else if (was.open && !p.open) lines.push(`${p.kind} at ${at(p.hex)} closed`);
  }
  if (before.result !== after.result) lines.push(after.result ? `scenario ${after.result}` : 'scenario result cleared');
  return lines;
}

/** The revision "Undo last" goes back to: the latest earlier entry that is on the live branch and not inside a committed GM batch, so a batch undoes at once. */
export function undoTarget(log: readonly { revision: number; active: boolean; grouped?: boolean }[], revision: number): number | null {
  return log.filter(e => e.active && !e.grouped && e.revision < revision).at(-1)?.revision ?? null;
}
