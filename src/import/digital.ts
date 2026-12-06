// Converts Gloomhaven Digital's own data files (rulesets, levels, saves) from an
// install the player owns into Libregloom's neutral records. Nothing produced
// here may be committed or shared; the CLI writes it to a private local cache.
import { parse as parseYaml } from 'yaml';
import { parseNrbf, type NrbfObject, type NrbfValue } from './nrbf';
import type { Hex } from '../hex';

export const IMPORTER_VERSION = 2;

export type Placement = 'normal' | 'elite' | null;
export interface ImportedRoom { id: string; name: string; parent: string | null; revealed: boolean; tiles: Hex[]; walls: Hex[] }
export interface ImportedMonster { classId: string; hex: Hex; room: string; byPartySize: [Placement, Placement, Placement, Placement] }
export interface ImportedProp { kind: string; prefab: string; hex: Hex; hexes: Hex[]; room: string; rotation: number; byPartySize: [Placement, Placement, Placement, Placement] }
export interface ImportedScenario {
  id: string; file: string; title: string;
  rooms: ImportedRoom[]; monsters: ImportedMonster[]; props: ImportedProp[];
  starts: Hex[]; winObjectives: string[]; loseObjectives: string[];
  scaleToPartyLevel: boolean;
}
export interface CardHalf { rows: string[]; abilities: unknown; xp: number; lost: boolean }
export interface ImportedCard { id: number; key: string; name: string; classId: string; level: number | string; initiative: number; top: CardHalf; bottom: CardHalf }
export interface ImportedClass { id: string; name: string; health: number[]; handSize: number; cardIds: number[] }
export interface ImportedMonsterClass {
  id: string; name: string; standeeLimit: number; deck: number[];
  levels: Record<string, number | string | unknown>[]; eliteId: string | null;
}
export interface PartyMember {
  classId: string; name: string; level: number; xp: number; gold: number;
  ownedCards: number[]; handCards: number[]; perks: string[]; items: string[];
}
export interface ImportedParty { campaign: string; members: PartyMember[]; reputation: number | null; prosperityXp: number | null }

// Digital lays tiles out on a pointy-top grid in "odd-r" offset coordinates,
// with row Y running along Unity's forward (+Z) axis. Unity is left-handed and
// three.js right-handed, so forward becomes -z: mirror the rows so maps keep
// their handedness.
export function offsetToAxial(x: number, y: number): Hex {
  const q = x - (y - (y & 1)) / 2;
  return { q: q + y, r: -y };
}

const placement = (value: unknown): Placement => (value === 0 ? 'normal' : value === 2 ? 'elite' : null);
function byParty(config: NrbfValue): [Placement, Placement, Placement, Placement] {
  const out: [Placement, Placement, Placement, Placement] = ['normal', 'normal', 'normal', 'normal'];
  for (const pair of (config as NrbfValue[] | null) ?? []) {
    const [size, value] = pair as [number, number];
    if (size >= 1 && size <= 4) out[size - 1] = placement(value);
  }
  return out;
}
const obj = (v: NrbfValue) => v as NrbfObject;
const tile = (v: NrbfValue) => offsetToAxial(Number(obj(v).X), Number(obj(v).Y));

export function readLevel(file: string, bytes: Uint8Array, text: Localizer): ImportedScenario {
  const level = obj(parseNrbf(bytes));
  if (level.$type !== 'CCustomLevelData') throw Error(`${file} is not a level.`);
  const state = obj(level.ScenarioState);
  const maps = (state.Maps as NrbfValue[]).map(obj);
  const byGuid = new Map(maps.map(m => [String(m.MapGuid), String(m.RoomName)]));
  // Each map tile carries a Flags field. Flags 2 marks the cut-off half hexes
  // along a tile's border, which are wall in the board game. A door sits on
  // such a hex between two rooms, and rooms overlap at doorways, so a hex is
  // wall only when no room has it as floor and no door stands on it.
  const keyOf = (h: Hex) => `${h.q},${h.r}`;
  const doors = new Set(((state.Props as NrbfValue[] | null) ?? []).map(obj)
    .filter(p => propKind(String(p.PrefabName), Number(p.ObjectType)) === 'door').map(p => keyOf(tile(p.ArrayIndex))));
  const floor = new Set<string>(doors);
  for (const m of maps) for (const t of m.MapTiles as NrbfValue[]) if (Number(obj(t).Flags) !== 2) floor.add(keyOf(tile(obj(t).ArrayIndex)));
  const rooms = maps.map((m): ImportedRoom => {
    const tiles: Hex[] = []; const walls: Hex[] = []; const seen = new Set<string>();
    for (const t of m.MapTiles as NrbfValue[]) {
      const h = tile(obj(t).ArrayIndex); const k = keyOf(h);
      if (seen.has(k)) continue; seen.add(k);
      (floor.has(k) ? tiles : walls).push(h);
    }
    const parent = m.ParentName ? String(m.ParentName) : null;
    return { id: String(m.RoomName), name: String(m.ScenarioRoomName || m.RoomName), parent, revealed: m.Revealed === true, tiles, walls };
  });
  const room = (guid: NrbfValue) => byGuid.get(String(guid)) ?? rooms[0]?.id ?? '';
  const monsters = (['Monsters', 'AllyMonsters', 'Enemy2Monsters', 'NeutralMonsterStates'] as const)
    .flatMap(k => ((state[k] as NrbfValue[] | null) ?? []).map(obj))
    .map((m): ImportedMonster => ({
      classId: String(m.ClassID), hex: tile(m.Location), room: room(m.StartingMapGuid), byPartySize: byParty(m.ConfigPerPartySize),
    }));
  const props = ((state.Props as NrbfValue[] | null) ?? []).map(obj).map((p): ImportedProp => ({
    kind: propKind(String(p.PrefabName), Number(p.ObjectType)), prefab: String(p.PrefabName),
    hex: tile(p.ArrayIndex), room: room(p.StartingMapGuid),
    // Multi-hex obstacles list every hex they block; others block only their own.
    hexes: ((p.PathingBlockers as NrbfValue[] | null)?.length ? (p.PathingBlockers as NrbfValue[]) : [p.ArrayIndex]).map(tile),
    rotation: Number(obj(p.Rotation).Y) || 0, byPartySize: byParty(p.ConfigPerPartySize),
  }));
  const objectives = (list: NrbfValue) => ((list as NrbfValue[] | null) ?? []).map(o => {
    const entry = obj(o);
    const custom = String(entry.CustomLocKey || '');
    return custom ? text.get(custom) : String(entry.$type).replace(/^CObjective_/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
  });
  const id = String(level.Name);
  return {
    id, file, title: text.scenarioTitle(id),
    rooms, monsters, props,
    // A few levels list stray start hexes outside every room (scenario 44 has five).
    starts: ((level.StartingTileIndexes as NrbfValue[] | null) ?? []).map(tile).filter(h => floor.has(keyOf(h))),
    winObjectives: objectives(state.WinObjectives), loseObjectives: objectives(state.LoseObjectives),
    scaleToPartyLevel: level.EnemyLevelsScaleToPartyLevel !== false,
  };
}

function propKind(prefab: string, type: number) {
  if (/door/i.test(prefab)) return 'door';
  if (/trap/i.test(prefab)) return 'trap';
  if (/gold|coin/i.test(prefab)) return 'loot';
  if (/chest/i.test(prefab)) return 'chest';
  if (/obstacle|boulder|rock|table|crate|barrel|tree|pillar|altar|sarcophag/i.test(prefab)) return 'obstacle';
  if (/difficult|rubble|stump|log/i.test(prefab)) return 'difficult';
  if (/hazard|fire|thorn/i.test(prefab)) return 'hazard';
  if (/pressure/i.test(prefab)) return 'plate';
  return type === 10 ? 'obstacle' : 'prop';
}

// ---- localization -------------------------------------------------------

export class Localizer {
  private readonly table = new Map<string, string>();
  constructor(csvs: string[]) {
    for (const csv of csvs) for (const row of parseCsv(csv)) if (row[0] && row[1] !== undefined) this.table.set(row[0], row[1]);
  }
  has(key: string) { return this.table.has(key); }
  get(key: string) { return this.table.get(key.replace(/^\$|\$$/g, '')) ?? key.replace(/^\$|\$$/g, ''); }
  /** Replaces $Keys$ with English text. */
  expand(text: string) { return text.replace(/\$([A-Za-z0-9_]+)\$/g, (_, k: string) => this.get(k)); }
  scenarioTitle(levelName: string) {
    const quest = levelName.replace(/^Scenario_/, 'Quest_');
    const m = levelName.match(/^Scenario_(?:(JOTL)_)?(?:Campaign_)?(\d+)_?(.*)$/);
    const prefix = m ? `${m[1] ? 'JotL ' : ''}${Number(m[2])}` : '';
    for (const key of [`${quest}_NAME`, `${quest}_Name`, `${levelName}_NAME`]) {
      if (this.has(key)) return `${prefix} ${this.get(key)}`.trim();
    }
    return m ? `${prefix} ${m[3].replace(/([a-z])([A-Z])/g, '$1 $2')}`.trim() : levelName;
  }
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = []; let field = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// ---- YAML rules ---------------------------------------------------------

export function readYaml(source: string): Record<string, unknown> {
  // Digital's YAML uses tabs in places and the odd duplicate key; be lenient.
  const options = { uniqueKeys: false, strict: false, prettyErrors: false } as const;
  const clean = source.replace(/\t/g, '    ');
  let doc: unknown;
  try { doc = parseYaml(clean, options); }
  catch {
    // Some files carry a stray leading space on a key; Digital's parser accepts that.
    doc = parseYaml(clean.replace(/^( +)(?=\S)/gm, spaces => ' '.repeat(spaces.length - (spaces.length % 4))), options);
  }
  if (!doc || typeof doc !== 'object') throw Error('Empty YAML document.');
  return doc as Record<string, unknown>;
}

/** Turns Digital's card markup into plain text with [Icon] tokens. */
export function cardRow(row: string, values: Record<string, unknown>, text: Localizer) {
  return text.expand(row)
    .replace(/\*([A-Za-z0-9_.]+)\*/g, (_, path: string) => String(lookup(values, path) ?? ''))
    .replace(/@[A-Za-z0-9_.]+@/g, '')
    .replace(/<sprite name="?([A-Za-z0-9_]+)"?[^>]*>/g, (_, icon: string) => `[${icon}]`)
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Resolves "*TAttack*" or "*TAttack.Pierce*" against the card's ability tree.
function lookup(abilities: Record<string, unknown>, path: string): unknown {
  const [name, field] = path.split('.');
  const node = findKey(abilities, name);
  if (node === undefined) return undefined;
  const leaf = node as Record<string, unknown>;
  const inner = Object.values(leaf).find(v => v && typeof v === 'object' && !Array.isArray(v)) as Record<string, unknown> | undefined;
  if (field) return (inner?.[field] ?? leaf[field]);
  if (inner && 'Amount' in inner) return inner.Amount;
  const first = Object.values(leaf)[0];
  return typeof first === 'object' && first ? (first as Record<string, unknown>).Amount ?? first : first;
}
function findKey(tree: unknown, key: string): unknown {
  if (!tree || typeof tree !== 'object') return undefined;
  for (const [k, v] of Object.entries(tree)) {
    if (k === key) return v;
    const found = findKey(v, key);
    if (found !== undefined) return found;
  }
  return undefined;
}

export function readAbilityCard(doc: Record<string, unknown>, file: string, text: Localizer): ImportedCard {
  const data = (doc.Data ?? {}) as Record<string, Record<string, unknown>>;
  const layout = (doc.Layout ?? {}) as Record<string, unknown[]>;
  const discard = Array.isArray(doc.Discard) ? doc.Discard.map(String) : [];
  const half = (side: 'Top' | 'Bottom', index: number): CardHalf => {
    const abilities = (data[side]?.Abilities ?? {}) as Record<string, unknown>;
    return {
      rows: (layout[side] ?? []).filter((r): r is { Row: string } => !!r && typeof r === 'object' && 'Row' in r)
        .map(r => cardRow(String(r.Row), abilities, text)).filter(Boolean),
      abilities,
      xp: Number(data[side]?.XP ?? 0),
      lost: discard[index] === 'Lost',
    };
  };
  return {
    id: Number(doc.ID), key: file, name: text.get(String(doc.Name)), classId: String(doc.Character),
    level: typeof doc.Level === 'number' ? doc.Level : String(doc.Level),
    initiative: Number(doc.Initiative), top: half('Top', 0), bottom: half('Bottom', 1),
  };
}

export function readClass(doc: Record<string, unknown>, cards: ImportedCard[], text: Localizer): ImportedClass {
  const id = String(doc.ID);
  return {
    id, name: text.get(String(doc.LocKey ?? id)),
    health: (doc.HealthTable as number[] | undefined) ?? [],
    handSize: Number(doc.NumberAbilityCardsInBattle ?? 0),
    cardIds: cards.filter(c => c.classId === id).map(c => c.id),
  };
}

export function readEnemy(doc: Record<string, unknown>, text: Localizer): ImportedMonsterClass {
  const levels = Array.from({ length: 8 }, (_, i) => (doc[`Level${i}`] ?? {}) as Record<string, unknown>);
  const id = String(doc.ID);
  return {
    id, name: text.get(String(doc.LocKey ?? id)), standeeLimit: Number(doc.StandeeLimit ?? 0),
    deck: (doc.AbilityCards as number[] | undefined) ?? [], levels,
    eliteId: id.endsWith('EliteID') ? null : id.replace(/ID$/, 'EliteID'),
  };
}

// ---- campaign save ------------------------------------------------------

export function readParty(name: string, bytes: Uint8Array): ImportedParty {
  const state = obj(parseNrbf(bytes));
  if (state.$type !== 'CMapState') throw Error(`${name} is not a campaign save.`);
  const party = obj(state.MapParty);
  const members = ((party.SelectedCharactersArray as NrbfValue[]) ?? []).filter(Boolean).map(obj).map((c): PartyMember => ({
    classId: String(c.CharacterID), name: String(c.CharacterName), level: Number(c.Level), xp: Number(c.EXP),
    gold: Number(c.m_CharacterGold ?? 0),
    ownedCards: ((c.OwnedAbilityCardIDs as number[] | null) ?? []).map(Number),
    handCards: ((c.HandAbilityCardIDs as number[] | null) ?? []).map(Number),
    perks: ((c.Perks as NrbfValue[] | null) ?? []).map(p => (typeof p === 'object' && p ? String(obj(p).PerkID ?? obj(p).ID ?? '') : String(p))).filter(Boolean),
    items: ((c.EquippedItems as NrbfValue[] | null) ?? []).map(i => (typeof i === 'object' && i ? String(obj(i).ID ?? obj(i).ItemID ?? obj(i).Name ?? '') : String(i))).filter(Boolean),
  }));
  return {
    campaign: name, members,
    reputation: typeof party.Reputation === 'number' ? party.Reputation : null,
    prosperityXp: typeof party.ProsperityXP === 'number' ? party.ProsperityXP : null,
  };
}
