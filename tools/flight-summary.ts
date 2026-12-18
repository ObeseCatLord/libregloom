// Merges flight result files (the JSON a player downloads at the end of a flight, version 1 or 2) into a Markdown summary.
//   npm run flight-summary -- results/*.json > summary.md
//   npm run flight-summary -- --out summary.md results/*.json    (also writes the annotation pictures to summary-images/)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { summarize } from '../src/bench/flight-summary';
import { benchState } from '../src/bench/states';

const args = process.argv.slice(2);
let out: string | undefined;
const outAt = args.indexOf('--out');
if (outAt >= 0) { out = args[outAt + 1]; args.splice(outAt, 2); }
if (!args.length || (outAt >= 0 && !out)) { console.error('usage: npm run flight-summary -- [--out summary.md] <result.json>...'); process.exit(2); }
const parsed = args.map(f => {
  try { return JSON.parse(readFileSync(f, 'utf8')) as unknown; } catch (error) { throw Error(`${f}: ${(error as Error).message}`); }
});
let saveImage: Parameters<typeof summarize>[1]['saveImage'];
if (out) {
  const dir = join(dirname(out), `${basename(out).replace(/\.[^.]+$/, '')}-images`);
  saveImage = ({ name, base64 }) => { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, name), Buffer.from(base64, 'base64')); return `${basename(dir)}/${name}`; };
}
const text = summarize(parsed, { titles: id => benchState(id)?.title, saveImage });
if (out) writeFileSync(out, text); else process.stdout.write(text);
