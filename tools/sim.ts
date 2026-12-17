// Runs a table headlessly: a fixture (or an imported scenario) plus a command
// script, then prints the resulting state and game log.
//
//   npm run sim -- <fixture> [commands.json] [--json] [--seed N] [--preview]
//   npm run sim -- --import DIR --scenario ID [commands.json] [--json]
//
// <fixture> is a bundled name (push-into-trap, zoo/push-into-trap, salt-vault)
// or a path to a fixture JSON file. commands.json is a list of actions, each
// either bare ({"type": "move", ...}, played by seat 0, the host) or
// {"seat": 1, "action": {...}}. A command the rules refuse stops the run with
// its message and exit code 1. See docs/rules-zoo.md.
import { readFileSync } from 'node:fs';
import { bundledFixture, zooDeck } from '../src/content/zoo';
import { hexToOffset, type Fixture } from '../src/engine/fixture';
import { previewFocus } from '../src/engine/geometry';
import { fixtureJournal, fixtureTable } from '../src/engine/table';
import { loadContent } from '../src/play/content';
import { createRules, type Action, type Journal, type PlayState, type SeatMember } from '../src/play/rules';
import { nodeFetch } from './lib/node-fetch';

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const json = args.includes('--json'); const preview = args.includes('--preview');
for (const f of ['--json', '--preview']) { const i = args.indexOf(f); if (i >= 0) args.splice(i, 1); }
const seed = Number(flag('--seed') ?? 1);
const importDir = flag('--import'); const scenarioId = flag('--scenario');

function usage(): never {
  console.error('usage: npm run sim -- <fixture|file.json> [commands.json] [--json] [--seed N] [--preview]\n       npm run sim -- --import DIR --scenario ID [commands.json] [--json] [--seed N]');
  process.exit(2);
}

async function main() {
  let rules; let journal: Journal; let content;
  let commandsPath: string | undefined;
  if (importDir) {
    if (!scenarioId) usage();
    const get = nodeFetch(importDir);
    content = await loadContent(get, scenarioId);
    const members = (content.party?.members ?? []) as SeatMember[];
    if (!members.length) throw Error('The import has no party (party.json); sim needs one for imported scenarios.');
    rules = createRules(content);
    journal = { seed, setup: { scenario: scenarioId, members: members.slice(0, 4) }, commands: [] };
    commandsPath = args[0];
  } else {
    const name = args[0];
    if (!name) usage();
    const fixture: Fixture | null = name.endsWith('.json') ? JSON.parse(readFileSync(name, 'utf8')) as Fixture
      : bundledFixture(name) ?? bundledFixture(`zoo/${name}`);
    if (!fixture) throw Error(`No fixture named ${name}. Bundled: zoo/<id> or salt-vault.`);
    ({ content, rules } = fixtureTable(fixture, zooDeck));
    journal = fixtureJournal(fixture, seed);
    commandsPath = args[1];
  }
  const script = commandsPath ? JSON.parse(readFileSync(commandsPath, 'utf8')) as (Action | { seat?: number; action: Action })[] : [];
  if (!Array.isArray(script)) throw Error('The command script is a JSON list.');
  const history: PlayState[] = rules.replay(journal);
  let error: string | null = null;
  for (const [i, entry] of script.entries()) {
    const { seat = 0, action } = 'action' in entry ? entry : { seat: 0, action: entry as Action };
    const command = { id: `sim-${i}`, revision: history.length - 1, seat, action };
    try {
      history.push(rules.apply(history, command));
      journal.commands.push(command);
    } catch (e) { error = `command ${i} (${action.type}): ${(e as Error).message}`; break; }
  }
  const s = history.at(-1)!;
  const view = rules.view(history, 0);
  const summary = {
    title: s.title, round: s.round, phase: s.phase, result: s.result, players: s.players,
    current: view.current, order: view.order.map(e => `${e.name} ${e.initiative}${e.current ? ' (now)' : ''}`),
    elements: s.elements,
    figures: s.figures.map(f => ({ id: f.id, name: f.name, kind: f.kind, at: hexToOffset(f.hex), hex: f.hex, hp: f.hp, maxHp: f.maxHp, alive: f.alive,
      ...(f.elite ? { elite: true } : {}), ...(f.conditions.length ? { conditions: f.conditions } : {}), ...(f.shield ? { shield: f.shield } : {}), ...(f.retaliate ? { retaliate: f.retaliate } : {}) })),
    heroes: s.heroes.map(h => ({ id: h.id, seat: h.seat, hand: h.hand.length, discard: h.discard.length, lost: h.lost.length, active: h.active.length, xp: h.xp, coins: h.coins, exhausted: h.exhausted })),
    ...(s.counters?.length ? { counters: s.counters } : {}),
    lastDraw: s.lastDraw ? { cards: s.lastDraw.cards, result: s.lastDraw.result, damage: s.lastDraw.damage } : null,
    log: view.log.map(l => `${l.active ? '' : '(undone) '}${l.revision}: ${l.text}`),
    ...(preview && content.fixture?.focus ? { preview: previewFocus(content, s, content.fixture.focus) } : {}),
    error, journal,
  };
  if (json) console.log(JSON.stringify(summary, null, 2));
  else {
    console.log(`${s.title} · round ${s.round} · ${s.phase}${s.result ? ` · ${s.result}` : ''}`);
    if (summary.order.length) console.log(`Order: ${summary.order.join(', ')}`);
    const els = Object.entries(s.elements).filter(([, v]) => v).map(([e, v]) => `${e} ${v === 2 ? 'strong' : 'waning'}`);
    if (els.length) console.log(`Elements: ${els.join(', ')}`);
    for (const f of summary.figures) {
      console.log(`  ${f.alive ? ' ' : '✗'} ${f.id.padEnd(16)} ${f.name.padEnd(22)} [${f.at.join(',')}] ${f.hp}/${f.maxHp}${f.conditions ? ` ${f.conditions.join(' ')}` : ''}${f.elite ? ' elite' : ''}`);
    }
    if (summary.preview) console.log(`Preview: ${JSON.stringify(summary.preview)}`);
    console.log('Log:');
    for (const l of summary.log) console.log(`  ${l}`);
    if (error) console.log(`Stopped at ${error}`);
  }
  if (error) process.exitCode = 1;
}

main().catch(e => { console.error((e as Error).message); process.exit(1); });
