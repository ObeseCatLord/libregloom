// The label flight results and saved bench states carry for the engine that produced them. A production build bakes in the
// commit it was made at. The dev server must not: Vite computes a `define` once, when it starts, so a long-running server
// kept reporting the commit it started on while the checkout moved. In dev the label is read again for every page load and
// handed to the page in a tiny inline script (src/version.ts prefers it); a tree with uncommitted changes says so.
import { execSync } from 'node:child_process';

export type Run = (command: string) => string;
const git: Run = command => execSync(command, { stdio: ['ignore', 'pipe', 'ignore'] }).toString();

/** The short commit of the checkout, "dev" without git. */
export function commitLabel(run: Run = git): string {
  try { return run('git rev-parse --short HEAD').trim() || 'dev'; } catch { return 'dev'; }
}

/** The commit plus "+dirty" when tracked files differ from it (untracked scratch files do not count). */
export function checkoutLabel(run: Run = git): string {
  const commit = commitLabel(run);
  if (commit === 'dev') return commit;
  try { return run('git status --porcelain --untracked-files=no').trim() ? `${commit}+dirty` : commit; } catch { return commit; }
}

/** The inline script that tells a dev page which checkout served it. */
export const labelScript = (label: string) => `window.__LIBREGLOOM_BUILD_LIVE__=${JSON.stringify(label)};`;
