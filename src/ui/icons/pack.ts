// Registers the Gloomhaven creator icon pack (CC BY-NC-SA 4.0, see gloomhaven/LICENSE.md) with the icon set: each SVG
// file is inlined as markup, tagged `ic gh`, so CSS can size it and `currentColor` can tint the black ones.
// Import this once from a browser entry (the card view does); pure code imports ../icons only.
import { setIconPack } from '../icons';

const files = import.meta.glob('./gloomhaven/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const pack: Record<string, string> = {};
for (const [path, raw] of Object.entries(files)) {
  const name = path.replace(/^.*\//, '').replace(/\.svg$/, '');
  pack[name] = raw.trim().replace('<svg ', '<svg class="ic gh" aria-hidden="true" focusable="false" ');
}
setIconPack(pack);
export const OFFICIAL_ICONS = Object.keys(pack).sort();
