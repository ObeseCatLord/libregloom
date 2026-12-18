// Merges flight result files into a short Markdown summary per state: votes, tags, time, notes and bookmarks.
// Headless; tools/flight-summary.ts is the command line around it.
import { VOTES, validateResults, type EntryResult, type FlightResults } from './flight';

export interface SummaryOptions {
  /** Titles for state ids, when known (the bench's own states). */
  titles?: (state: string) => string | undefined;
  /**
   * Stores an annotation's picture and returns the link to write into the Markdown (a path relative to the summary).
   * Without it the summary only counts the pictures.
   */
  saveImage?: (file: { name: string; type: string; base64: string }) => string;
}

const EXTENSION: Record<string, string> = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'anonymous';

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;

export function summarize(files: unknown[], options: SummaryOptions = {}): string {
  const runs: FlightResults[] = files.map(validateResults);
  if (!runs.length) return '# Flight summary\n\nNo result files.\n';
  const flights = [...new Set(runs.map(r => r.flight))];
  const engines = [...new Set(runs.flatMap(r => r.entries.map(e => e.engine)))];
  const players = runs.map(r => r.player || 'anonymous');
  const lines: string[] = [
    `# Flight summary: ${flights.join(', ')}`, '',
    `${runs.length} run${runs.length === 1 ? '' : 's'} (${players.join(', ')}); engine${engines.length === 1 ? '' : 's'} ${engines.join(', ')}.`,
    ...(runs.some(r => r.finishedAt === null) ? ['Some runs are unfinished; their unanswered states count for nothing.'] : []), '',
  ];
  // States in the order the first file lists them, then any only later files have.
  type Row = { run: FlightResults; entry: EntryResult };
  const byKey = new Map<string, { state: string; question: string; rows: Row[] }>();
  for (const run of runs) for (const entry of run.entries) {
    const key = `${entry.state}\u0000${entry.question}`;
    if (!byKey.has(key)) byKey.set(key, { state: entry.state, question: entry.question, rows: [] });
    byKey.get(key)!.rows.push({ run, entry });
  }
  for (const { state, question, rows } of byKey.values()) {
    const answered = rows.filter(r => r.entry.vote !== null);
    const count = (v: string) => answered.filter(r => r.entry.vote === v).length;
    const tags = new Map<string, number>();
    for (const r of answered) if (r.entry.tag) tags.set(r.entry.tag, (tags.get(r.entry.tag) ?? 0) + 1);
    lines.push(`## ${options.titles?.(state) ?? state}`, '', `_${oneLine(question)}_`, '',
      `${VOTES.map(v => `${count(v)} ${v}`).join(', ')}${answered.length < rows.length ? ` (${rows.length - answered.length} unanswered)` : ''}`
      + `${tags.size ? ` · tags: ${[...tags].map(([t, n]) => `${t} x${n}`).join(', ')}` : ''}`
      + ` · median time ${clock(median(answered.map(r => r.entry.seconds)))}`);
    const stateEngines = [...new Set(answered.map(r => r.entry.engine))];
    if (stateEngines.length > 1) lines.push('', `Votes span engines: ${stateEngines.join(', ')}.`);
    const notes = answered.filter(r => r.entry.note);
    if (notes.length) lines.push('', ...notes.map(r => `- ${r.run.player || 'anonymous'} (${r.entry.vote}${r.entry.tag ? `, ${r.entry.tag}` : ''}): ${oneLine(r.entry.note)}`));
    const marks = rows.flatMap(r => r.entry.bookmarks.map(b => `${r.run.player || 'anonymous'} at ${clock(b.at)}${b.note ? `: ${oneLine(b.note)}` : ''}`));
    if (marks.length) lines.push('', `Bookmarks: ${marks.join('; ')}.`);
    const resets = rows.filter(r => r.entry.resets.length);
    if (resets.length) lines.push('', `Resets: ${resets.map(r => `${r.run.player || 'anonymous'} x${r.entry.resets.length} (at ${r.entry.resets.map(x => clock(x.at)).join(', ')})`).join('; ')}.`);
    const marked = rows.flatMap(r => r.entry.annotations.map((a, n) => ({ r, a, n })));
    if (marked.length) {
      lines.push('', 'Annotations:');
      for (const { r, a, n } of marked) {
        const labels = a.strokes.flatMap(k => (k.kind === 'text' ? [`"${oneLine(k.text)}"`] : []));
        const kinds = ['pen', 'arrow', 'text'].map(k => [k, a.strokes.filter(x => x.kind === k).length] as const).filter(([, c]) => c).map(([k, c]) => `${c} ${k}`);
        const who = r.run.player || 'anonymous';
        let link = '';
        if (a.image && options.saveImage) {
          const name = `${slug(state)}-${slug(who)}-${r.run.run.slice(0, 6)}-${n + 1}.${EXTENSION[a.image.type] ?? 'img'}`;
          link = ` ![${oneLine(state)} annotation](${options.saveImage({ name, type: a.image.type, base64: a.image.data })})`;
        } else if (a.image) link = ' (picture not extracted)';
        lines.push(`- ${who} at ${clock(a.at)}${a.note ? `: ${oneLine(a.note)}` : ''} (${kinds.join(', ') || 'no strokes'}${labels.length ? `; labels ${labels.join(', ')}` : ''}${a.image?.layers === 'canvas' ? '; picture shows the 3D canvas only' : ''})${link}`);
      }
    }
    lines.push('');
  }
  return lines.join('\n');
}
