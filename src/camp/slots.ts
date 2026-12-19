// Equip slots as a paper doll: one head, one body, one pair of legs, two hands (a two-handed item takes both) and as
// many small items as the level allows. A pure model of what fits where and why not. No DOM.
import { smallItemSlots } from '../campaign/rules';

export type SlotKind = 'head' | 'body' | 'legs' | 'hand' | 'two' | 'small' | 'quest' | 'other';
export type Target = 'head' | 'body' | 'legs' | 'hand-0' | 'hand-1' | `small-${number}`;
export interface SlotItem { id: string; name: string; slot: string }

/** Import slot names differ by edition (OneHand, onehand, small, SmallItem...). */
export function slotKind(slot: string): SlotKind {
  const s = slot.toLowerCase().replace(/[\s_-]/g, '');
  if (s === 'head') return 'head';
  if (s === 'body') return 'body';
  if (s === 'legs' || s === 'leg') return 'legs';
  if (s === 'onehand' || s === 'hand') return 'hand';
  if (s === 'twohand' || s === 'twohands') return 'two';
  if (s === 'small' || s === 'smallitem') return 'small';
  if (s === 'quest' || s === 'questitem') return 'quest';
  return 'other';
}
export const KIND_NAME: Record<SlotKind, string> = { head: 'head', body: 'body', legs: 'legs', hand: 'one hand', two: 'both hands', small: 'a small slot', quest: 'no slot', other: 'no known slot' };
export const kindLabel = (slot: string) => ({ head: 'Head', body: 'Body', legs: 'Legs', hand: 'One hand', two: 'Two hands', small: 'Small', quest: 'Quest', other: slot })[slotKind(slot)];

export interface Doll { head: SlotItem | null; body: SlotItem | null; legs: SlotItem | null; hands: [SlotItem | null, SlotItem | null]; twoHanded: SlotItem | null; small: (SlotItem | null)[]; extra: SlotItem[] }

/** Where every equipped item sits. Items past what the slots hold (a bad import) come back in `extra`. */
export function doll(equipped: SlotItem[], level: number): Doll {
  const d: Doll = { head: null, body: null, legs: null, hands: [null, null], twoHanded: null, small: Array.from({ length: smallItemSlots(level) }, () => null), extra: [] };
  for (const item of equipped) {
    const kind = slotKind(item.slot);
    if (kind === 'head' || kind === 'body' || kind === 'legs') { if (d[kind]) d.extra.push(item); else d[kind] = item; }
    else if (kind === 'two') { if (d.hands[0] || d.hands[1]) d.extra.push(item); else { d.twoHanded = item; d.hands = [item, item]; } }
    else if (kind === 'hand') { const at = d.hands.indexOf(null); if (at < 0) d.extra.push(item); else d.hands[at] = item; }
    else if (kind === 'small') { const at = d.small.indexOf(null); if (at < 0) d.extra.push(item); else d.small[at] = item; }
    else d.extra.push(item);
  }
  return d;
}

export type Verdict = { ok: true } | { ok: false; reason: string };
const no = (reason: string): Verdict => ({ ok: false, reason });

/** May `item` go into `target`, given what is already equipped? The reason says what to change. */
export function canEquip(item: SlotItem, equipped: SlotItem[], level: number, target: Target): Verdict {
  const kind = slotKind(item.slot);
  const d = doll(equipped.filter(e => e.id !== item.id), level);
  if (kind === 'quest' || kind === 'other') return no(`${item.name} has no equip slot.`);
  const place = target.startsWith('hand') ? 'hand' : target.startsWith('small') ? 'small' : target;
  const group = kind === 'two' ? 'hand' : kind;
  if (place !== group) return no(`${item.name} goes in ${KIND_NAME[kind]}, not a ${place === 'small' ? 'small' : place} slot.`);
  if (kind === 'head' || kind === 'body' || kind === 'legs') return d[kind] ? no(`The ${kind} slot holds ${d[kind]!.name}. Take it off first.`) : { ok: true };
  if (kind === 'two') {
    const held = [...new Set(d.hands.filter((x): x is SlotItem => !!x))];
    return held.length ? no(`${item.name} needs both hands; ${held.map(x => x.name).join(' and ')} ${held.length > 1 ? 'are' : 'is'} in hand.`) : { ok: true };
  }
  if (kind === 'hand') {
    if (d.twoHanded) return no(`Both hands hold ${d.twoHanded.name}. Take it off first.`);
    return d.hands.includes(null) ? { ok: true } : no(`Both hands are full (${d.hands.map(x => x!.name).join(', ')}).`);
  }
  return d.small.includes(null) ? { ok: true } : no(d.small.length ? `All ${d.small.length} small slot${d.small.length === 1 ? '' : 's'} at level ${level} are full.` : 'No small slots yet.');
}

/** The slot a click or the keyboard should use: the first one that takes the item, or why none does. */
export function autoTarget(item: SlotItem, equipped: SlotItem[], level: number): { target: Target } | { reason: string } {
  const kind = slotKind(item.slot);
  const options: Target[] = kind === 'head' || kind === 'body' || kind === 'legs' ? [kind] : kind === 'hand' || kind === 'two' ? ['hand-0', 'hand-1']
    : kind === 'small' ? Array.from({ length: Math.max(1, smallItemSlots(level)) }, (_, i) => `small-${i}` as Target) : [];
  let reason = `${item.name} has no equip slot.`;
  for (const t of options) { const v = canEquip(item, equipped, level, t); if (v.ok) return { target: t }; reason = v.reason; }
  return { reason };
}
