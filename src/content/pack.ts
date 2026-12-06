import source from './salt-vault.json' with { type: 'json' };

type Card = {
  id: string;
  name: string;
  initiative: number;
  strike: number;
  stride: number;
};

export type ContentPack = { schema: 1; id: string; cards: Card[] };
const slug = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(value);
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

export function parsePack(data: unknown): ContentPack {
  if (typeof data !== 'object' || !data) throw Error('Content pack must be an object.');
  const { schema, id, cards } = data as Record<string, unknown>;
  if (schema !== 1 || !slug(id) || !Array.isArray(cards) || cards.length < 2) {
    throw Error('Unsupported content pack or missing cards.');
  }
  const seen = new Set<string>();
  return {
    schema, id,
    cards: cards.map((entry: unknown) => {
      if (typeof entry !== 'object' || !entry) throw Error('Card must be an object.');
      const { id: cardId, name, initiative, strike, stride } = entry as Record<string, unknown>;
      if (!slug(cardId) || seen.has(cardId) || typeof name !== 'string' || !name.trim()
        || !integer(initiative, 1, 99) || !integer(strike, 0, 99) || !integer(stride, 0, 99)) {
        throw Error('Invalid or duplicate card definition.');
      }
      seen.add(cardId);
      return { id: cardId, name, initiative, strike, stride };
    }),
  };
}

export const saltVault = parsePack(source);
