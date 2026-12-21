/**
 * Plantings: the pieces of the garden game.
 *
 * Three sizes, so the game plays (and looks) unlike a classic block puzzle:
 *   seedlings  3 cells   small and forgiving
 *   shrubs     4 cells
 *   hedges     5 cells   awkward but rewarding
 * Higher levels plant more hedges and fewer seedlings.
 *
 * Each shape is drawn in a small square grid; its four rotations are made by
 * rotating that grid clockwise.
 */
export type PieceType = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

/** Cell value used for weed rows (junk sent by the rival / pressure rows). */
export const GARBAGE = 11;

export type Size = 'seedling' | 'shrub' | 'hedge';

interface PlantDef {
  name: string;
  size: Size;
  shape: string[];
  /** Square pieces don't rotate. */
  noRotate?: boolean;
}

export const PLANTS: Record<PieceType, PlantDef> = {
  // Seedlings
  1: { name: 'SPROUT', size: 'seedling', shape: ['...', 'XXX', '...'] },
  2: { name: 'BUD', size: 'seedling', shape: ['X.', 'XX'] },
  // Shrubs
  3: { name: 'CABBAGE', size: 'shrub', shape: ['XX', 'XX'], noRotate: true },
  4: { name: 'TULIP', size: 'shrub', shape: ['...', 'XXX', '.X.'] },
  5: { name: 'CARROT', size: 'shrub', shape: ['...', 'XXX', 'X..'] },
  6: { name: 'VINE', size: 'shrub', shape: ['...', '.XX', 'XX.'] },
  // Hedges
  7: { name: 'HEDGE', size: 'hedge', shape: ['.....', '.....', 'XXXXX', '.....', '.....'] },
  8: { name: 'SUNFLOWER', size: 'hedge', shape: ['XX.', 'XX.', 'X..'] },
  9: { name: 'BERRIES', size: 'hedge', shape: ['...', 'X.X', 'XXX'] },
  10: { name: 'DAISY', size: 'hedge', shape: ['.X.', 'XXX', '.X.'], noRotate: true },
};

export const PIECE_TYPES: PieceType[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

const BY_SIZE: Record<Size, PieceType[]> = { seedling: [], shrub: [], hedge: [] };
for (const t of PIECE_TYPES) BY_SIZE[PLANTS[t].size].push(t);

export type Cell = [x: number, y: number];

function rotateCW(m: string[]): string[] {
  const n = m.length;
  const out: string[] = [];
  for (let r = 0; r < n; r++) {
    let row = '';
    for (let c = 0; c < n; c++) row += m[n - 1 - c][r];
    out.push(row);
  }
  return out;
}

function cellsOf(m: string[]): Cell[] {
  const cells: Cell[] = [];
  m.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === 'X') cells.push([x, y]);
  });
  return cells;
}

/** PIECE_CELLS[type][rotation] -> list of [x, y] offsets inside the piece's grid. */
export const PIECE_CELLS: Cell[][][] = [];
/** Grid size of each piece (for centering the spawn). */
export const PIECE_GRID: number[] = [];
for (const type of PIECE_TYPES) {
  const def = PLANTS[type];
  const rotations: Cell[][] = [];
  let m = def.shape;
  for (let r = 0; r < 4; r++) {
    // Shapes that don't turn reuse one cell list, so the game can tell they didn't rotate.
    rotations.push(def.noRotate && r > 0 ? rotations[0] : cellsOf(m));
    if (!def.noRotate) m = rotateCW(m);
  }
  PIECE_CELLS[type] = rotations;
  PIECE_GRID[type] = def.shape.length;
}

/**
 * Chance of each size at a level. Starts friendly (lots of seedlings), and
 * leans toward hedges as the level climbs.
 */
export function sizeWeights(level: number): Record<Size, number> {
  const t = Math.min(level, 10) / 10;
  return {
    seedling: 0.35 - 0.2 * t,
    shrub: 0.55 - 0.05 * t,
    hedge: 0.1 + 0.25 * t,
  };
}

/** Picks a planting using a random number in [0, 1) for the size and another for the shape. */
export function pickPlanting(level: number, r1: number, r2: number): PieceType {
  const w = sizeWeights(level);
  const size: Size = r1 < w.seedling ? 'seedling' : r1 < w.seedling + w.shrub ? 'shrub' : 'hedge';
  const list = BY_SIZE[size];
  return list[Math.floor(r2 * list.length)];
}
