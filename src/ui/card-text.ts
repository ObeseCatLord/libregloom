// Reads the text rows of a card half ("Attack 2, range 3. Pull 2.", "Consume fire: poison.") into lines of icon parts,
// so a card can be drawn with an icon and a number per action. Pure (no DOM): a test reads real card text through it.
// A word the set has no icon for stays as text, so nothing on a card is ever dropped.
import { hasIcon, isCondition, isElement } from './icons';

export type Part =
  | { kind: 'icon'; icon: string; value?: string; note?: string }
  | { kind: 'consume'; elements: string[] }
  | { kind: 'infuse'; element: string }
  | { kind: 'text'; text: string };
export interface Line { parts: Part[]; /** The line begins a new action (an attack, a move, ...) rather than carrying on the one above. */ }

/** Words that name an action icon, with whether a number follows (jump, fly and teleport take one or none). */
const VALUED = new Set(['attack', 'move', 'range', 'target', 'push', 'pull', 'heal', 'shield', 'retaliate', 'loot', 'pierce', 'xp', 'teleport']);
const VALUELESS = new Set(['jump', 'fly', 'teleport']);
const ALIASES: Record<string, string> = { frost: 'ice', wind: 'air', immobilise: 'immobilize', immobilized: 'immobilize', invisibility: 'invisible', stunned: 'stun', poisoned: 'poison', wounded: 'wound', muddled: 'muddle', disarmed: 'disarm', strengthened: 'strengthen', cursed: 'curse', blessed: 'bless', flying: 'fly', jumping: 'jump' };
const canon = (w: string) => { const k = w.toLowerCase(); return ALIASES[k] ?? k; };

/** "Attack [Attack] 2" and bracket tags from the imports → plain words. */
const clean = (row: string) => row.replace(/\b([A-Za-z]+) \[([A-Za-z]+)\]/g, (all, a: string, b: string) => (a.toLowerCase() === b.toLowerCase() ? a : all)).replace(/\[([^\]]+)\]/g, '$1');

/** One clause ("range 3", "poison", "Move 3") → a part. */
function clause(raw: string): Part {
  const text = raw.trim();
  // A monster card's "Move +1 = 3 / 4": the icon with the figure's resulting numbers (the delta stays in the tooltip).
  const calc = text.match(/^([A-Za-z]+)\s*([+-]\d+)\s*=\s*(\d+(?:\s*\/\s*\d+)?)$/);
  if (calc && VALUED.has(canon(calc[1])) && hasIcon(canon(calc[1]))) return { kind: 'icon', icon: canon(calc[1]), value: calc[3].replace(/\s+/g, ' '), note: calc[2] };
  const m = text.replace(/\s*\(([^)]*)\)\s*$/, '').match(/^([A-Za-z]+)(?:\s+(\+?-?\d+|all|X))?$/i);
  if (m) {
    const word = canon(m[1]);
    const value = m[2];
    if (VALUED.has(word) && value !== undefined && hasIcon(word)) return { kind: 'icon', icon: word, value: value.toLowerCase() === 'all' ? 'all' : value };
    if (VALUELESS.has(word) && hasIcon(word)) return { kind: 'icon', icon: word, ...(value !== undefined ? { value } : {}) };
    if (value === undefined && (isCondition(word) || isElement(word))) return { kind: 'icon', icon: word };
  }
  return { kind: 'text', text };
}

/** Splits a sentence into clauses at commas and "and", keeping "target all" and the like whole. */
const clauses = (s: string) => s.split(/\s*(?:,|;|\band\b)\s*/i).map(x => x.trim()).filter(Boolean);

/** The lines of a half: one per sentence, an icon and number per clause. "Lost." and "Persistent" are marks on the frame, not lines. */
export function readRows(rows: string[]): Line[] {
  const lines: Line[] = [];
  for (const row of rows) {
    // Sentences end at a full stop followed by a space or the end; a dot between digits stays.
    // Some imports concatenate a range clause and its XP instruction without punctuation.
    const separated = clean(row).replace(/(\bRange\s+\d+)\s+(?=Gain\s+Experience\b)/gi, '$1. ');
    for (const sentence of separated.split(/(?<=[a-z\d)])\.(?:\s+|$)/i).map(x => x.trim().replace(/\.$/, '')).filter(Boolean)) {
      if (/^lost$/i.test(sentence)) continue;
      const persistent = sentence.match(/^persistent\b[,\s]*(.*)$/i);
      if (persistent) {
        const rest = persistent[1].trim();
        lines.push({ parts: [{ kind: 'icon', icon: 'persistent' }, ...(rest ? [{ kind: 'text', text: rest } as Part] : [])] });
        continue;
      }
      const consume = sentence.match(/^consume\s+([A-Za-z]+(?:\s+(?:or|and|\/)\s+[A-Za-z]+)*)\s*:\s*(.*)$/i);
      if (consume) {
        const els = consume[1].split(/\s+(?:or|and|\/)\s+/i).map(canon).filter(isElement);
        if (els.length) {
          lines.push({ parts: [{ kind: 'consume', elements: els }, ...clauses(consume[2]).map(clause)] });
          continue;
        }
      }
      const infuse = sentence.match(/^infuse\s+([A-Za-z]+)$/i);
      if (infuse && isElement(canon(infuse[1]))) { lines.push({ parts: [{ kind: 'infuse', element: canon(infuse[1]) }] }); continue; }
      const parts = clauses(sentence).map(clause);
      if (parts.length) lines.push({ parts });
    }
  }
  return lines;
}

/** The plain text of a line, as the card printed it (for labels and for the fallback). */
export const lineText = (line: Line) => line.parts.map(p => (p.kind === 'text' ? p.text : p.kind === 'icon' ? `${p.icon}${p.value ? ` ${p.value}` : ''}` : p.kind === 'consume' ? `consume ${p.elements.join(' or ')}` : `infuse ${p.element}`)).join(', ');
