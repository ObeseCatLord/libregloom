// Inline SVG class crests.

interface CrestSpec {
  accent: string;
  glow: string;
  path: string;
}

const CRESTS: Record<string, CrestSpec> = {
  tinkerer: {
    accent: '#4ec98f',
    glow: 'rgba(78, 201, 143, 0.24)',
    // Alchemical gear + cog
    path: `<circle cx="24" cy="24" r="6" stroke="currentColor" stroke-width="2.2"/><path d="M24 9v4M24 35v4M9 24h4M35 24h4M13.4 13.4l2.8 2.8M31.8 31.8l2.8 2.8M34.6 13.4l-2.8 2.8M16.2 31.8l-2.8 2.8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="24" cy="24" r="2.2" fill="currentColor"/>`,
  },
  brute: {
    accent: '#c9a24d',
    glow: 'rgba(201, 162, 77, 0.26)',
    // Horned helm / shield crest
    path: `<path d="M11 14c0 6 3 10 13 10s13-4 13-10" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M15 22l2 14 7 4 7-4 2-14" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M24 24v16" stroke="currentColor" stroke-width="1.8"/>`,
  },
  hatchet: {
    accent: '#4a90d9',
    glow: 'rgba(74, 144, 217, 0.26)',
    // Throwing axe
    path: `<path d="M14 35L32 13" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M22 13c5-2 10 0 13 5-5 2-9 2-12 0z" fill="currentColor" fill-opacity="0.25" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M15 15l5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
  },
  scoundrel: {
    accent: '#d94f63',
    glow: 'rgba(217, 79, 99, 0.26)',
    // Crossed daggers
    path: `<path d="M13 35L34 14M35 35L14 14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M14 28l6 6M34 28l-6 6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>`,
  },
  mindthief: {
    accent: '#9370db',
    glow: 'rgba(147, 112, 219, 0.26)',
    // Psychic eye / crown
    path: `<path d="M10 24c4-7 24-7 28 0-4 7-24 7-28 0z" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round"/><circle cx="24" cy="24" r="4.2" fill="currentColor" fill-opacity="0.3" stroke="currentColor" stroke-width="2"/><path d="M24 10v4M17 12l2 3M31 12l-2 3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
  },
  spellweaver: {
    accent: '#b882e0',
    glow: 'rgba(184, 130, 224, 0.25)',
    // Arcane diamond star
    path: `<polygon points="24,8 30,18 40,24 30,30 24,40 18,30 8,24 18,18" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="24" cy="24" r="3" fill="currentColor"/>`,
  },
  cragheart: {
    accent: '#8cb86a',
    glow: 'rgba(140, 184, 106, 0.24)',
    // Cracked monolith
    path: `<polygon points="24,9 36,16 36,32 24,39 12,32 12,16" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M24 9l-3 11 5 4-4 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  redguard: {
    accent: '#cf6a48',
    glow: 'rgba(207, 106, 72, 0.26)',
    // Scimitar shield
    path: `<path d="M24 9l12 5v10c0 7-5 12-12 15-7-3-12-8-12-15V14l12-5z" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round"/><path d="M18 24h12M24 18v12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
  },
  demolitionist: {
    accent: '#e0b83c',
    glow: 'rgba(224, 184, 60, 0.26)',
    // Sparked orb
    path: `<circle cx="23" cy="27" r="9" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="2.2"/><path d="M29 19l5-5M34 11v4M37 14h-4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
  },
  voidwarden: {
    accent: '#a9b8cc',
    glow: 'rgba(169, 184, 204, 0.24)',
    // Crescent lantern
    path: `<path d="M28 11a12 12 0 1 0 9 19 10 10 0 1 1-9-19z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round"/><circle cx="30" cy="18" r="2" fill="currentColor"/>`,
  },
};

export function heroCrestSvg(classId: string): string {
  const key = classId.replace(/ID$/i, '').replace(/[^a-z]/gi, '').toLowerCase();
  const spec = CRESTS[key] ?? {
    accent: '#c9a24d',
    glow: 'rgba(201, 162, 77, 0.24)',
    path: `<polygon points="24,10 36,24 24,38 12,24" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><circle cx="24" cy="24" r="3" fill="currentColor"/>`,
  };
  return `<svg class="crest-svg" viewBox="0 0 48 48" fill="none" aria-hidden="true" style="color:${spec.accent}">
    <rect width="48" height="48" fill="#0a0e14"/>
    <circle cx="24" cy="24" r="20" fill="${spec.glow}"/>
    <polygon points="24,4 42,14 42,34 24,44 6,34 6,14" stroke="#222a36" stroke-width="1.2" fill="none"/>
    ${spec.path}
  </svg>`;
}
