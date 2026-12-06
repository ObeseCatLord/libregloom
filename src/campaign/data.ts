// Rules data the campaign layer needs, built from the private Digital import.
import type {
  ImportedCampaign, ImportedCard, ImportedClass, ImportedItem, ImportedModifier, ImportedModifierDeck, ImportedParty, ImportedPerk,
} from '../import/digital';
import { modifierDeck, type ModifierDeck } from './rules';

export interface ImportFiles {
  classes: ImportedClass[]; cards: ImportedCard[]; items: ImportedItem[]; perks: ImportedPerk[];
  modifiers: { cards: ImportedModifier[]; decks: ImportedModifierDeck[] };
  scenarios: { id: string; title: string }[];
  party: ImportedParty | null; campaign: ImportedCampaign | null; importedAt?: string;
}

export interface CampaignRules {
  classes: Map<string, ImportedClass>;
  cards: Map<number, ImportedCard>;
  items: Map<string, ImportedItem>;
  perks: Map<string, ImportedPerk>;
  modifiers: Map<string, ImportedModifier>;
  standardDeck: ImportedModifierDeck;
  scenarios: Map<string, string>;
  className(id: string): string;
  scenarioTitle(id: string): string | undefined;
  classPerks(classId: string): ImportedPerk[];
  deckFor(classId: string, ticks: Record<string, number>): ModifierDeck;
}

export function buildRules(files: Pick<ImportFiles, 'classes' | 'cards' | 'items' | 'perks' | 'modifiers' | 'scenarios'>): CampaignRules {
  const classes = new Map(files.classes.map(c => [c.id, c]));
  const perks = new Map(files.perks.map(p => [p.id, p]));
  const standardDeck = files.modifiers.decks.find(d => d.id === 'Standard');
  if (!standardDeck) throw Error('The import has no standard attack modifier deck. Re-run npm run import-digital.');
  const scenarios = new Map(files.scenarios.map(s => [s.id, s.title]));
  const classPerks = (classId: string) => files.perks.filter(p => p.classId === classId).sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
  return {
    classes, perks, standardDeck, scenarios,
    cards: new Map(files.cards.map(c => [c.id, c])),
    items: new Map(files.items.map(i => [i.id, i])),
    modifiers: new Map(files.modifiers.cards.map(m => [m.id, m])),
    className: id => classes.get(id)?.name ?? id.replace(/ID$/, ''),
    scenarioTitle: id => scenarios.get(id),
    classPerks,
    deckFor: (classId, ticks) => modifierDeck(standardDeck, classPerks(classId), ticks),
  };
}

export const IMPORT_BASE = '/private/digital/';

/** Fetches the private import the dev server serves. Throws with a readable message when it is missing or too old. */
export async function fetchImport(base = IMPORT_BASE): Promise<ImportFiles> {
  const get = async <V>(path: string, optional = false): Promise<V | null> => {
    const response = await fetch(base + path);
    if (!response.ok) {
      if (optional) return null;
      throw Error(`${path} is missing from the private import (${response.status}). Run npm run import-digital.`);
    }
    return response.json() as Promise<V>;
  };
  const manifest = await get<{ importer: number; importedAt: string }>('manifest.json');
  const [classes, cards, items, perks, modifiers, scenarios, party, campaign] = await Promise.all([
    get<ImportedClass[]>('classes.json'), get<ImportedCard[]>('cards.json'), get<ImportedItem[]>('items.json'),
    get<ImportedPerk[]>('perks.json'), get<ImportFiles['modifiers']>('modifiers.json'), get<{ id: string; title: string }[]>('scenarios/index.json'),
    get<ImportedParty>('party.json', true), get<ImportedCampaign>('campaign.json', true),
  ]);
  return {
    classes: classes!, cards: cards!, items: items!, perks: perks!, modifiers: modifiers!, scenarios: scenarios!,
    party, campaign, importedAt: manifest?.importedAt,
  };
}
