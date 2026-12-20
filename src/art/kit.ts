import type * as T from 'three';
export interface Figure { object: T.Group; mixer?: T.AnimationMixer; light?: T.PointLight }
export type Setting = 'crypt' | 'cave' | 'forest' | 'building';
export function settingOf(title: string): Setting {
  if (/barrow|crypt|tomb|catacomb|necropolis|ossuary|graveyard|vault|ruin/i.test(title)) return 'crypt';
  if (/forest|grove|wood|encampment|camp|glade|field|road|outpost|thicket|marsh|swamp/i.test(title)) return 'forest';
  if (/cave|grotto|mine|lair|den|tunnel|cavern|tumor|depths|abyss|lake/i.test(title)) return 'cave';
  return 'building';
}

/** Small seeded choice so a hex always gets the same dressing. */
export const pick = <V>(list: V[], seed: number) => list[Math.abs(Math.imul(seed, 2654435761) >>> 0) % list.length];
