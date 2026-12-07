// Formats bracketed ability keywords like [Attack], [Heal], [Range], [Fire]
// into styled inline RPG token spans. Collapses Digital's redundant "Word [Word]"
// pattern (e.g. "Heal [Heal] 5" -> "[Heal badge] 5") into a single crisp token.
const KEYWORD_CLASS: Record<string, string> = {
  attack: 'kw-attack',
  move: 'kw-move',
  jump: 'kw-jump',
  heal: 'kw-heal',
  range: 'kw-range',
  target: 'kw-target',
  shield: 'kw-shield',
  retaliate: 'kw-retaliate',
  loot: 'kw-loot',
  xp: 'kw-xp',
  xp1: 'kw-xp',
  xp2: 'kw-xp',
  xp3: 'kw-xp',
  push: 'kw-push',
  pull: 'kw-pull',
  pierce: 'kw-pierce',
  poison: 'kw-cond',
  wound: 'kw-cond',
  stun: 'kw-cond',
  muddle: 'kw-cond',
  immobilize: 'kw-cond',
  disarm: 'kw-cond',
  strengthen: 'kw-cond',
  invisible: 'kw-cond',
  curse: 'kw-cond',
  bless: 'kw-cond',
  fire: 'kw-fire',
  ice: 'kw-ice',
  frost: 'kw-ice',
  air: 'kw-air',
  wind: 'kw-air',
  earth: 'kw-earth',
  light: 'kw-light',
  dark: 'kw-dark',
  lost: 'kw-loss',
  area: 'kw-range',
};

export function formatAbilityRow(text: string): (Node | string)[] {
  const parts: (Node | string)[] = [];
  const re = /\[([^\]]+)\]/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    let prefix = text.slice(last, match.index);
    const raw = match[1].trim();
    const key = raw.toLowerCase().split(/\s+/)[0];

    // Collapse redundant "Word [Word]" (case-insensitive) emitted by Digital import.
    const dupRe = new RegExp(`(^|\\s)${raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+$`, 'i');
    if (dupRe.test(prefix)) {
      prefix = prefix.replace(dupRe, '$1');
    }

    if (prefix) parts.push(prefix);
    const span = document.createElement('span');
    span.className = `kw ${KEYWORD_CLASS[key] ?? ''}`.trim();
    span.textContent = /^xp(\d+)$/i.test(raw) ? raw.replace(/^xp(\d+)$/i, 'XP $1') : raw;
    parts.push(span);
    last = re.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts.length ? parts : [text];
}
