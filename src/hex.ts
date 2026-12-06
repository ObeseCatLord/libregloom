export interface Hex { q: number; r: number }

export function hexToWorld({ q, r }: Hex) {
  return { x: Math.sqrt(3) * (q + r / 2), z: 1.5 * r };
}

export function worldToHex(x: number, z: number): Hex {
  const r = z / 1.5;
  const q = x / Math.sqrt(3) - r / 2;
  const s = -q - r;
  let roundedQ = Math.round(q);
  let roundedR = Math.round(r);
  const roundedS = Math.round(s);
  const dq = Math.abs(q - roundedQ);
  const dr = Math.abs(r - roundedR);
  const ds = Math.abs(s - roundedS);
  if (dq > dr && dq > ds) roundedQ = -roundedR - roundedS;
  else if (dr > ds) roundedR = -roundedQ - roundedS;
  return { q: roundedQ || 0, r: roundedR || 0 };
}

export const hexKey = ({ q, r }: Hex) => `${q},${r}`;

export const room = Array.from({ length: 5 }, (_, row) => row - 2)
  .flatMap(r => Array.from({ length: 7 }, (_, col) => ({ q: col - 3, r })))
  .filter(({ q, r }) => Math.abs(q + r) <= 3);
