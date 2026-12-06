import type { Hex } from '../hex';
import source from './salt-vault.json' with { type: 'json' };

type Card = {
  id: string;
  name: string;
  initiative: number;
  strike: number;
  stride: number;
  strikeText: string;
  strideText: string;
};

type Room = { title: string; objective: string; tiles: Hex[]; starts: Hex[] };
export type ContentPack = { schema: 1; id: string; cards: Card[]; room: Room };

const slug = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(value);
const text = (value: unknown): value is string => typeof value === 'string' && Boolean(value.trim());
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

function asRecord(value: unknown, label: string) {
  if (typeof value !== 'object' || !value || Array.isArray(value)) throw Error(`${label} must be an object.`);
  return value as Record<string, unknown>;
}

function parseHexes(value: unknown, label: string) {
  if (!Array.isArray(value) || !value.length) throw Error(`Missing ${label}.`);
  const seen = new Set<string>();
  return value.map((entry: unknown) => {
    const { q, r } = asRecord(entry, 'Hex');
    if (!integer(q, -128, 128) || !integer(r, -128, 128)) throw Error(`Invalid hex in ${label}.`);
    const key = `${q},${r}`;
    if (seen.has(key)) throw Error(`Duplicate hex in ${label}.`);
    seen.add(key);
    return { q, r };
  });
}

function parseRoom(value: unknown): Room {
  const { title, objective, tiles, starts } = asRecord(value, 'Room');
  if (!text(title) || !text(objective)) throw Error('Missing room title or objective.');
  const floor = parseHexes(tiles, 'floor');
  const placements = parseHexes(starts, 'starting positions');
  const keys = new Set(floor.map(({ q, r }) => `${q},${r}`));
  if (placements.length !== 5 || placements.some(({ q, r }) => !keys.has(`${q},${r}`))) {
    throw Error('The encounter needs five distinct starting positions on the floor.');
  }
  return { title, objective, tiles: floor, starts: placements };
}

export function parsePack(data: unknown): ContentPack {
  const { schema, id, cards, room } = asRecord(data, 'Content pack');
  if (schema !== 1 || !slug(id) || !Array.isArray(cards) || cards.length < 2) {
    throw Error('Unsupported content pack or missing cards.');
  }
  const seen = new Set<string>();
  return {
    schema, id, room: parseRoom(room),
    cards: cards.map((entry: unknown) => {
      const { id: cardId, name, initiative, strike, stride, strikeText, strideText } = asRecord(entry, 'Card');
      if (!slug(cardId) || seen.has(cardId) || !text(name) || !text(strikeText) || !text(strideText)
        || !integer(initiative, 1, 99) || !integer(strike, 0, 99) || !integer(stride, 0, 99)) {
        throw Error('Invalid or duplicate card definition.');
      }
      seen.add(cardId);
      return { id: cardId, name, initiative, strike, stride, strikeText, strideText };
    }),
  };
}

export const saltVault = parsePack(source);
