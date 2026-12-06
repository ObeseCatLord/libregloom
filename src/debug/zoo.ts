// Resolves ?fixture= names: zoo/<id> for the bundled rules zoo, local/<name>
// for fixtures saved in this browser, and salt-vault for the original room.
import deck from '../content/zoo/deck.json' with { type: 'json' };
import { zooFixtures } from '../content/zoo/fixtures';
import { saltVault } from '../content/pack';
import { hexToOffset, type Fixture } from './fixture';
import type { Card } from './sandbox';

export const zooDeck = deck.cards as Card[];
const savedKey = (name: string) => `libregloom-fixture:${name}`;
export const fixtureName = (value: string) => /^[a-z0-9][a-z0-9-]{0,47}$/.test(value);

function saltVaultFixture(): Fixture {
  const tiles = saltVault.room.tiles;
  const raw = tiles.map(hexToOffset);
  const minR = Math.min(...raw.map(([, r]) => r));
  const shiftR = minR - (minR & 1);
  const minC = Math.min(...raw.map(([c]) => c));
  // Shift in offset space by an even number of rows so the odd-row stagger is kept.
  const spot = (hex: { q: number; r: number }): [number, number] => {
    const [c, r] = hexToOffset(hex);
    return [c - minC, r - shiftR];
  };
  const shifted = tiles.map(spot);
  const height = Math.max(...shifted.map(([, r]) => r)) + 1;
  const width = Math.max(...shifted.map(([c]) => c)) + 1;
  const floor = new Set(tiles.map(t => spot(t).join(',')));
  const map = Array.from({ length: height }, (_, r) => Array.from({ length: width }, (_, c) => (floor.has(`${c},${r}`) ? '.' : '-')).join(' '));
  const [warden, adept, runner, sentinel, husk] = saltVault.room.starts.map(spot);
  return {
    schema: 1, id: 'salt-vault', title: saltVault.room.title, category: 'Encounters',
    look: 'The Salt Vault’s opening positions in the sandbox, so GM edits can be tried on the room the encounter uses.',
    map, figures: [
      { id: 'warden', name: 'Salt Warden', kind: 'hero', seat: 0, at: warden, hp: 9, look: 'knight' },
      { id: 'adept', name: 'Lantern Adept', kind: 'hero', seat: 1, at: adept, hp: 8, look: 'mage' },
      { id: 'runner', name: 'Tide Runner', kind: 'hero', seat: 2, at: runner, hp: 8, look: 'human' },
      { id: 'sentinel', name: 'Vault Sentinel', kind: 'monster', at: sentinel, hp: 5, initiative: 55, look: 'orc' },
      { id: 'husk', name: 'Ash Husk', kind: 'monster', at: husk, hp: 7, initiative: 55, look: 'skeleton' },
    ],
  };
}

export function findFixture(name: string): Fixture | null {
  if (name === 'salt-vault') return saltVaultFixture();
  const [source, id] = name.split('/');
  if (source === 'zoo') return structuredClone(zooFixtures.find(f => f.id === id) ?? null);
  if (source === 'local' && id && fixtureName(id)) {
    try {
      const raw = localStorage.getItem(savedKey(id));
      return raw ? JSON.parse(raw) as Fixture : null;
    } catch { return null; }
  }
  return null;
}

export function saveFixture(name: string, fixture: Fixture) {
  if (!fixtureName(name)) throw Error('Use lowercase letters, digits and dashes.');
  localStorage.setItem(savedKey(name), JSON.stringify(fixture));
}

export function savedFixtures() {
  const names: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith('libregloom-fixture:')) names.push(key.slice('libregloom-fixture:'.length));
  }
  return names.sort();
}

export const allZoo = () => [...zooFixtures, saltVaultFixture()];
