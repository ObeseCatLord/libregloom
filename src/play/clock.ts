/** How long ago, for the banners that count a lost connection: "15 s", "1 min 05 s". */
export const ago = (ms: number) => {
  const sec = Math.max(0, Math.round(ms / 1000));
  return sec < 60 ? `${sec} s` : `${Math.floor(sec / 60)} min ${String(sec % 60).padStart(2, '0')} s`;
};
