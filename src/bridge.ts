import { Cell } from './pieces';
import { COLS, ROWS, emptyRow, removeRows } from './game';

/**
 * Bridge mode bookkeeping.
 *
 * Each phone owns one 10-wide half of a 20-wide well. A row clears only when
 * it's full on BOTH halves. The host is the referee: it decides every clear,
 * numbers them (the "epoch"), and tells the guest.
 *
 * The tricky part is a piece that lands on one phone while a clear is still
 * on its way from the other. Each placement carries the epoch it was made
 * at; the receiver replays any later clears onto those cells (dropping cells
 * in cleared rows, moving the rest down), which gives exactly the board the
 * sender ends up with. Both phones always agree.
 */
export class BridgeLink {
  /** Mirror of the partner's half. */
  readonly partner: number[][] = [];
  /** Clears applied so far, in order. epoch = clears.length. */
  private readonly clears: number[][] = [];
  lines = 0;

  constructor() {
    for (let y = 0; y < ROWS; y++) this.partner.push(emptyRow());
  }

  get epoch(): number {
    return this.clears.length;
  }

  /** Apply the partner's landed piece, made when they had applied `epoch` clears. */
  applyPartnerPlace(cells: Cell[], type: number, epoch: number): void {
    for (const [x, y] of transformCells(cells, this.clears.slice(epoch))) {
      if (y >= 0 && y < ROWS && x >= 0 && x < COLS) this.partner[y][x] = type;
    }
  }

  /** Rows that are full on both halves (host only). */
  fullRows(mine: number[][]): number[] {
    const rows: number[] = [];
    for (let y = 0; y < ROWS; y++) {
      if (isFull(mine[y]) && isFull(this.partner[y])) rows.push(y);
    }
    return rows;
  }

  /** Record a clear and apply it to the partner mirror. The caller applies it to its own game. */
  recordClear(rows: number[]): void {
    this.clears.push(rows.slice());
    removeRows(this.partner, rows);
    this.lines += rows.length;
  }
}

/** Replays clears onto cells: cells in a cleared row vanish, cells above drop down. */
export function transformCells(cells: Cell[], clears: number[][]): Cell[] {
  let out = cells;
  for (const rows of clears) {
    out = out
      .filter(([, y]) => rows.indexOf(y) === -1)
      .map(([x, y]) => [x, y + rows.filter((r) => r > y).length] as Cell);
  }
  return out;
}

function isFull(row: number[]): boolean {
  return row.every((c) => c !== 0);
}

/** How many of the partner's 10 cells in each row are filled (for the seam meter). */
export function rowFill(board: number[][]): number[] {
  return board.map((row) => row.filter((c) => c !== 0).length);
}
