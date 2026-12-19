// Saving and loading the party as files: one character or the whole campaign as JSON, or a zip of JSON files (the way
// to edit offline and bring it back). A file is read, checked against the box, and compared with what the camp has so
// the host can choose which characters and which fields to take before anything changes; applying is one logged
// command, so it can be taken back through the campaign's history. No DOM, no network. These are the user's own files
// and are never committed.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { CampaignRules } from '../campaign/data';
import {
  GM_CAMPAIGN_FIELDS, GM_FIELDS, STATE_FORMAT, applyCampaign, cleanMember, replayCampaign, validateState,
  type CampaignAction, type CampaignJournal, type CampaignState, type GmCampaignField, type GmCampaignFields, type GmField, type GmFields, type Member,
} from '../campaign/state';

export const CHARACTER_FORMAT = 'libregloom-character';
/** The party page's own backup (src/campaign/store.ts): a journal, replayed here to its last state. */
const FILE_FORMAT = 'libregloom-campaign-journal';
const MAX_FILE = 8 * 1024 * 1024;
const MAX_EXPANDED = 32 * 1024 * 1024;
const MAX_ENTRIES = 300;

export interface ExportFile { name: string; bytes: Uint8Array; type: string }
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'file';
const stamp = () => new Date().toISOString().slice(0, 10);
const json = (v: unknown) => strToU8(JSON.stringify(v, null, 1));

export const characterFile = (state: CampaignState, member: Member) =>
  ({ format: CHARACTER_FORMAT, version: 1, exportedAt: new Date().toISOString(), campaign: state.name, member });

/**
 * What the host saves. One character is a `.json`; one file for the campaign is its whole state (members and all);
 * several files, or `zip`, make a zip with `campaign.json` and one file per character under `characters/`, which can
 * be edited by hand and loaded back.
 */
export function buildExport(state: CampaignState, opts: { characters: string[]; campaign: boolean; zip: boolean }): ExportFile {
  const members = state.members.filter(m => opts.characters.includes(m.id));
  const base = `${slug(state.name)}-${stamp()}`;
  if (!opts.zip && opts.campaign && !members.length) return { name: `${base}-campaign.json`, bytes: json({ ...state, exportedAt: new Date().toISOString() }), type: 'application/json' };
  if (!opts.zip && !opts.campaign && members.length === 1) return { name: `${slug(members[0].name)}-${stamp()}.json`, bytes: json(characterFile(state, members[0])), type: 'application/json' };
  const files: Record<string, Uint8Array> = {};
  if (opts.campaign) files['campaign.json'] = json({ ...state, members: opts.characters.length ? members : state.members, exportedAt: new Date().toISOString() });
  const used = new Set<string>();
  for (const m of members) {
    let name = slug(m.id); for (let n = 2; used.has(name); n++) name = `${slug(m.id)}-${n}`;
    used.add(name);
    files[`characters/${name}.json`] = json(characterFile(state, m));
  }
  if (!Object.keys(files).length) throw Error('Choose something to save.');
  return { name: `${base}.zip`, bytes: zipSync(files, { level: 6 }), type: 'application/zip' };
}

/** What a file or zip held, after checking. `problems` are the files and entries that were refused, each with the reason. */
export interface Imported {
  /** Campaign fields, when a campaign file was among them. */
  campaign: (GmCampaignFields & { name: string }) | null;
  members: Member[];
  problems: string[];
  /** The file names that were read. */
  sources: string[];
}

function entriesOf(name: string, bytes: Uint8Array, problems: string[]): { name: string; text: string }[] {
  if (bytes.byteLength > MAX_FILE) { problems.push(`${name}: larger than ${MAX_FILE / 1024 / 1024} MB.`); return []; }
  const zipped = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!zipped) {
    try { return [{ name, text: strFromU8(bytes) }]; } catch { problems.push(`${name}: not text.`); return []; }
  }
  let expanded = 0, count = 0;
  try {
    const files = unzipSync(bytes, { filter: f => {
      if (f.name.endsWith('/')) return false;
      expanded += f.originalSize;
      if (++count > MAX_ENTRIES || expanded > MAX_EXPANDED) throw Error('too many or too large entries');
      return /\.json$/i.test(f.name);
    } });
    const out = Object.entries(files).map(([entry, data]) => ({ name: `${name}:${entry}`, text: strFromU8(data) }));
    if (!out.length) problems.push(`${name}: the zip holds no .json files.`);
    return out;
  } catch (error) { problems.push(`${name}: could not be unzipped (${(error as Error).message}).`); return []; }
}

/**
 * Reads one or more files (JSON or zip). Understands a campaign file, a character file, and the party page's own
 * backup (a journal, replayed to its last state). Anything else is refused by name with a reason; the rest is kept.
 * Throws when nothing in them could be used.
 */
export function readExport(files: { name: string; bytes: Uint8Array }[], rules: CampaignRules): Imported {
  const problems: string[] = [];
  const sources: string[] = [];
  let campaign: Imported['campaign'] = null;
  const byId = new Map<string, Member>();
  // A campaign file's members first, then single character files, which win: they are the hand-edited ones.
  const characters: { name: string; member: Member }[] = [];
  const addMembers = (list: unknown[], name: string, low: boolean) => {
    for (const raw of list) {
      try {
        const m = cleanMember(raw);
        if (low) { if (!byId.has(m.id)) byId.set(m.id, m); } else characters.push({ name, member: m });
      } catch (error) { problems.push(`${name}: a character was refused (${(error as Error).message})`); }
    }
  };
  for (const file of files) {
    for (const entry of entriesOf(file.name, file.bytes, problems)) {
      let data: unknown;
      try { data = JSON.parse(entry.text); } catch { problems.push(`${entry.name}: not JSON, so it cannot be a Libregloom file.`); continue; }
      const record = data as Record<string, unknown> | null;
      if (!record || typeof record !== 'object' || Array.isArray(record)) { problems.push(`${entry.name}: not a Libregloom file (it should be an object).`); continue; }
      if (record.format === CHARACTER_FORMAT) {
        if (record.version !== undefined && (!Number.isSafeInteger(record.version) || (record.version as number) > 1)) { problems.push(`${entry.name}: made by a newer Libregloom.`); continue; }
        addMembers([record.member], entry.name, false); sources.push(entry.name);
      } else if (record.format === STATE_FORMAT || record.format === FILE_FORMAT) {
        let state = record as unknown as CampaignState;
        if (record.format === FILE_FORMAT) {
          try {
            const history = replayCampaign({ base: record.base as CampaignState, commands: Array.isArray(record.commands) ? record.commands as CampaignJournal['commands'] : [] }, rules);
            state = history[history.length - 1].state;
          } catch (error) { problems.push(`${entry.name}: the backup does not replay on this box (${(error as Error).message}).`); continue; }
        }
        const bad = validateState(state);
        if (bad) { problems.push(`${entry.name}: campaign file refused: ${bad}.`); continue; }
        if (campaign) { problems.push(`${entry.name}: a second campaign file; the first was kept.`); continue; }
        campaign = { name: state.name, prosperityXp: state.prosperityXp, reputation: state.reputation, donations: state.donations, partyGold: state.partyGold, notes: state.notes ?? '', scenarios: { ...state.scenarios } };
        addMembers(state.members, entry.name, true); sources.push(entry.name);
      } else problems.push(`${entry.name}: not a Libregloom file. Expected a campaign file ("${STATE_FORMAT}"), a character file ("${CHARACTER_FORMAT}"), or a zip of them.`);
    }
  }
  for (const c of characters) byId.set(c.member.id, c.member);
  const members = [...byId.values()];
  if (!members.length && !campaign) throw Error(problems.length ? `Nothing could be loaded. ${problems.join(' ')}` : 'That file holds no characters and no campaign.');
  return { campaign, members, problems, sources };
}

// ---- comparing ---------------------------------------------------------------------------------------------------------

export interface FieldChange { field: GmField | GmCampaignField; label: string; from: string; to: string; /** The parts, for a list: "+ Salve", "− Cap". */ detail: string[] }
const LABEL: Record<GmField, string> = {
  name: 'Name', level: 'Level', xp: 'Experience', gold: 'Gold', checks: 'Checkmarks toward a perk', checksTotal: 'Checkmarks earned', perkPoints: 'Perk marks to spend',
  perks: 'Perks', ownedCards: 'Cards owned', hand: 'Hand', items: 'Items', equipped: 'Equipped', notes: 'Notes', retired: 'Retired', active: 'In the active party', resources: 'Resources',
};
const CAMPAIGN_LABEL: Record<GmCampaignField, string> = { name: 'Campaign name', prosperityXp: 'Prosperity checkmarks', reputation: 'Reputation', donations: 'Donations', partyGold: 'Party gold', notes: 'Campaign notes', scenarios: 'Scenarios' };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const bag = (l: (string | number)[]) => { const c = new Map<string, number>(); for (const x of l) c.set(String(x), (c.get(String(x)) ?? 0) + 1); return c; };
function listDiff(from: (string | number)[], to: (string | number)[], name: (x: string) => string) {
  const a = bag(from), b = bag(to);
  const out: string[] = [];
  for (const [k, n] of b) if ((a.get(k) ?? 0) < n) out.push(`+ ${name(k)}${n - (a.get(k) ?? 0) > 1 ? ` ×${n - (a.get(k) ?? 0)}` : ''}`);
  for (const [k, n] of a) if ((b.get(k) ?? 0) < n) out.push(`− ${name(k)}${n - (b.get(k) ?? 0) > 1 ? ` ×${n - (b.get(k) ?? 0)}` : ''}`);
  return out;
}

/** What loading `incoming` over `current` would change, field by field. Empty when they agree. */
export function diffMember(current: Member, incoming: Member, rules: CampaignRules): FieldChange[] {
  const out: FieldChange[] = [];
  const cardName = (id: string) => rules.cards.get(Number(id))?.name ?? `card ${id}`;
  const itemName = (id: string) => rules.items.get(id)?.name ?? id;
  const perkName = (id: string) => rules.perks.get(id)?.text ?? id;
  const get = <K extends GmField>(m: Member, k: K): Member[K] => (k === 'checksTotal' ? (m.checksTotal ?? m.checks) : m[k]) as Member[K];
  for (const field of GM_FIELDS) {
    const a = get(current, field), b = get(incoming, field);
    if (field === 'resources' && !a && !b) continue;
    if (same(a, b)) continue;
    let detail: string[] = []; let from = String(a ?? ''), to = String(b ?? '');
    if (field === 'perks') {
      const f = Object.entries(current.perks).flatMap(([k, n]) => Array<string>(n).fill(k)), t = Object.entries(incoming.perks).flatMap(([k, n]) => Array<string>(n).fill(k));
      detail = listDiff(f, t, perkName); from = `${f.length} ticked`; to = `${t.length} ticked`;
    } else if (field === 'ownedCards' || field === 'hand') {
      detail = listDiff(a as number[], b as number[], cardName); from = `${(a as number[]).length} cards`; to = `${(b as number[]).length} cards`;
      if (field === 'hand' && !detail.length) { detail = ['order changed']; }
    } else if (field === 'items' || field === 'equipped') {
      detail = listDiff(a as string[], b as string[], itemName); from = `${(a as string[]).length}`; to = `${(b as string[]).length}`;
    } else if (field === 'notes') { from = a ? 'notes' : 'none'; to = b ? 'notes' : 'none'; detail = ['text changed']; }
    else if (field === 'resources') { from = JSON.stringify(a ?? {}); to = JSON.stringify(b ?? {}); }
    out.push({ field, label: LABEL[field], from, to, detail });
  }
  return out;
}

export function diffCampaign(current: CampaignState, incoming: NonNullable<Imported['campaign']>, rules: CampaignRules): FieldChange[] {
  const out: FieldChange[] = [];
  for (const field of GM_CAMPAIGN_FIELDS) {
    const a = current[field] ?? (field === 'notes' ? '' : undefined), b = incoming[field];
    if (b === undefined || same(a, b)) continue;
    let detail: string[] = []; let from = String(a ?? ''), to = String(b ?? '');
    if (field === 'scenarios') {
      const cs = current.scenarios, is = b as Record<string, string>;
      detail = [...new Set([...Object.keys(cs), ...Object.keys(is)])].filter(id => cs[id] !== is[id]).map(id => `${rules.scenarioTitle(id) ?? id}: ${cs[id] ?? 'locked'} → ${is[id] ?? 'locked'}`);
      from = `${Object.values(cs).filter(x => x === 'completed').length} completed`; to = `${Object.values(is).filter(x => x === 'completed').length} completed`;
    } else if (field === 'notes') { from = a ? 'notes' : 'none'; to = b ? 'notes' : 'none'; detail = ['text changed']; }
    out.push({ field, label: CAMPAIGN_LABEL[field], from, to, detail });
  }
  return out;
}

// ---- the plan ----------------------------------------------------------------------------------------------------------

/** One character in a load: what it would do, and why not when it cannot. */
export interface CharacterPlan {
  id: string; name: string; classId: string;
  kind: 'new' | 'existing' | 'blocked';
  /** The fields that differ (for an existing character). */
  changes: FieldChange[];
  /** Why it cannot be loaded as it is (a different class under the same id, a class this box does not have). */
  blocked?: string;
  member: Member;
}
export interface ImportPlan { characters: CharacterPlan[]; campaign: FieldChange[]; problems: string[] }

export function planImport(current: CampaignState, imported: Imported, rules: CampaignRules): ImportPlan {
  const characters = imported.members.map((incoming): CharacterPlan => {
    const have = current.members.find(m => m.id === incoming.id);
    const base = { id: incoming.id, name: incoming.name, classId: incoming.classId, member: incoming };
    if (!rules.classes.has(incoming.classId)) return { ...base, kind: 'blocked', changes: [], blocked: `The class ${incoming.classId} is not in this box.` };
    if (!have) return { ...base, kind: 'new', changes: [] };
    if (have.classId !== incoming.classId) return { ...base, kind: 'blocked', changes: [], blocked: `${have.name} here is a ${rules.className(have.classId)}; the file's is a ${rules.className(incoming.classId)}. Load it as a new character by changing its id.` };
    return { ...base, kind: 'existing', changes: diffMember(have, incoming, rules) };
  });
  return { characters, campaign: imported.campaign ? diffCampaign(current, imported.campaign, rules) : [], problems: imported.problems };
}

/** What the host chose to take: for each character a list of fields (or `new`), and the campaign's fields. */
export interface ImportPick { characters: Record<string, GmField[] | 'new'>; campaign: GmCampaignField[] }

/** The one command that applies a choice, or null when it chooses nothing. */
export function importAction(current: CampaignState, imported: Imported, pick: ImportPick): CampaignAction | null {
  const edits: Extract<CampaignAction, { type: 'gm-batch' }>['edits'] = [];
  for (const m of imported.members) {
    const chosen = pick.characters[m.id];
    if (!chosen) continue;
    if (chosen === 'new') { edits.push({ type: 'add-member', member: m }); continue; }
    if (!current.members.some(x => x.id === m.id) || !chosen.length) continue;
    const fields: Record<string, unknown> = {};
    for (const f of chosen) fields[f] = f === 'checksTotal' ? (m.checksTotal ?? m.checks) : m[f];
    edits.push({ type: 'gm-member', member: m.id, fields: fields as GmFields });
  }
  if (imported.campaign && pick.campaign.length) {
    const fields: Record<string, unknown> = {};
    for (const f of pick.campaign) fields[f] = imported.campaign[f];
    edits.push({ type: 'gm-campaign', fields: fields as GmCampaignFields });
  }
  return edits.length ? { type: 'gm-batch', edits, note: `loaded from ${imported.sources.join(', ') || 'a file'}` } : null;
}

/** Tries the action on a copy so the preview can say that it would work, or what stops it. */
export function tryAction(current: CampaignState, action: CampaignAction, rules: CampaignRules): string | null {
  try { applyCampaign(current, action, rules); return null; } catch (error) { return (error as Error).message; }
}
