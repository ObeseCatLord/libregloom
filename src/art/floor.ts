// How high floor tiles stand. Each revealed tile is nudged up by a few thousandths (so the stone is not one flat plane),
// and anything laid flat on the floor (the green reach hexes, a monster's route and destinations, an area) has to lie
// above the tallest tile, or the tile hides it. Shared by the board and the scene, and checked by a test.
export const TILE_JITTER_STEP = .004;
export const TILE_JITTER_STEPS = 7;
/** The tile's height offset for a hash of its hex. */
export const tileLift = (seed: number) => (seed % TILE_JITTER_STEPS) * TILE_JITTER_STEP;
/** The top of the tallest tile (the tile cylinder's top is at the lift itself). */
export const TILE_TOP_MAX = (TILE_JITTER_STEPS - 1) * TILE_JITTER_STEP;
/** The lowest height a flat mark may sit at. */
export const FLOOR_TOP = TILE_TOP_MAX + .006;
