// Saving and loading an exact scenario state. A table is its journal (the seed, the setup, and every command in order,
// rollbacks included), so the journal is the save: replaying it gives back the same state and the same undo history.
// The file is the user's own and holds the characters as the table seated them; it is never committed. No DOM.
import type { Command, Journal } from './rules';

export const SCENARIO_FORMAT = 'libregloom-scenario';

export interface ScenarioFile { format: typeof SCENARIO_FORMAT; version: 1; savedAt: string; title: string; revision: number; journal: Journal }

export function scenarioFile(journal: Journal, title: string, revision: number): ScenarioFile {
  return { format: SCENARIO_FORMAT, version: 1, savedAt: new Date().toISOString(), title, revision, journal };
}
export const scenarioFileName = (title: string, revision: number) => `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'scenario'}-r${revision}.json`;

/** Reads a saved scenario. Throws a message saying what is wrong with the file; replaying it (which proves it) is the caller's job. */
export function readScenarioFile(text: string): ScenarioFile {
  if (text.length > 32 * 1024 * 1024) throw Error('That file is too large to be a saved scenario.');
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw Error('That file is not JSON, so it is not a saved scenario.'); }
  const f = data as Partial<ScenarioFile> | null;
  if (!f || typeof f !== 'object' || f.format !== SCENARIO_FORMAT) throw Error(`That is not a saved scenario (it should say "${SCENARIO_FORMAT}"). A saved campaign or character loads from the camp instead.`);
  if (f.version !== 1) throw Error('That scenario was saved by a different version of Libregloom.');
  const j = f.journal as Journal | undefined;
  if (!j || typeof j !== 'object' || !Number.isSafeInteger(j.seed) || !j.setup || typeof j.setup !== 'object' || (typeof j.setup.scenario !== 'string' && !j.setup.fixture) || !Array.isArray(j.setup.members) || !Array.isArray(j.commands)) throw Error('The saved scenario is missing its journal.');
  if (j.commands.length > 100000) throw Error('The saved scenario has too many commands.');
  j.commands.forEach((c: Command, i: number) => {
    if (!c || typeof c.id !== 'string' || !Number.isSafeInteger(c.revision) || !Number.isSafeInteger(c.seat) || !c.action || typeof c.action !== 'object' || typeof (c.action as { type?: unknown }).type !== 'string') throw Error(`Command ${i + 1} of the saved scenario is not valid.`);
  });
  return { format: SCENARIO_FORMAT, version: 1, savedAt: String(f.savedAt ?? ''), title: String(f.title ?? ''), revision: Number.isSafeInteger(f.revision) ? f.revision! : j.commands.length, journal: j };
}
