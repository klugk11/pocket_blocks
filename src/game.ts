import { Cell, GARBAGE, I, O, PIECE_CELLS, PieceType } from './pieces';
import { Rng } from './rng';

export const COLS = 10;
export const ROWS = 18;

/** Buttons held during one 60 Hz frame. The game only ever sees this. */
export interface InputFrame {
  left: boolean;
  right: boolean;
  down: boolean;
  a: boolean;
  b: boolean;
}

export const NO_INPUT: InputFrame = { left: false, right: false, down: false, a: false, b: false };

export type GameEvent =
  | { type: 'move' }
  | { type: 'rotate' }
  | { type: 'lock' }
  | { type: 'clear'; lines: number }
  | { type: 'levelup'; level: number }
  | { type: 'gameover' };

export interface ActivePiece {
  type: PieceType;
  rot: number;
  x: number;
  y: number;
}

/** Frames per row of gravity, by level. */
const GRAVITY = [53, 49, 45, 41, 37, 33, 28, 22, 17, 11, 10, 9, 8, 7, 6, 6, 5, 5, 4, 4, 3];
/** Frames a direction must be held before auto-repeat starts. */
const DAS_DELAY = 14;
/** Frames between auto-repeat moves. */
const DAS_REPEAT = 5;
/** Frames per row while soft-dropping. */
const SOFT_DROP_INTERVAL = 2;
/** Length of the line-clear flash. */
export const CLEAR_FRAMES = 28;
/** Pause between a piece locking and the next one appearing. */
const SPAWN_DELAY = 8;
const LINE_SCORES = [0, 40, 100, 300, 1200];

/**
 * The whole game for one player. Fully deterministic: the same seed plus the
 * same sequence of InputFrames always produces the same game. Rendering,
 * sound and networking live outside this class.
 */
export class Game {
  readonly board: number[][];
  readonly startLevel: number;
  piece: ActivePiece | null = null;
  next: PieceType;
  score = 0;
  lines = 0;
  level: number;
  over = false;
  /** Rows currently flashing before they are removed. */
  clearingRows: number[] = [];
  clearTimer = 0;
  frame = 0;

  private readonly rng: Rng;
  private spawnTimer = 0;
  private gravityCounter = 0;
  private prev: InputFrame = NO_INPUT;
  private dasDir = 0;
  private dasCounter = 0;
  private softCounter = 0;
  /** Soft drop needs Down released and pressed again after a new piece spawns. */
  private softArmed = true;
  private softCells = 0;
  /** Garbage rows waiting to be added (head-to-head). Each entry is the hole column. */
  private pendingGarbage: number[] = [];

  constructor(seed: number, startLevel = 0) {
    this.rng = new Rng(seed);
    this.startLevel = startLevel;
    this.level = startLevel;
    this.board = [];
    for (let y = 0; y < ROWS; y++) this.board.push(emptyRow());
    this.next = this.rollPiece(0);
    this.spawn([]);
  }

  /** Advance the game by one frame (1/60 s). Returns what happened, for sound and haptics. */
  step(input: InputFrame): GameEvent[] {
    const events: GameEvent[] = [];
    this.frame++;
    if (!this.over) {
      if (this.clearTimer > 0) {
        if (--this.clearTimer === 0) {
          this.removeClearedRows();
          this.spawnTimer = SPAWN_DELAY;
        }
      } else if (this.spawnTimer > 0) {
        if (--this.spawnTimer === 0) this.spawn(events);
      } else if (this.piece) {
        this.updatePiece(input, events);
      }
    }
    if (!input.down) this.softArmed = true;
    this.prev = input;
    return events;
  }

  /** Queue rows from the opponent. They rise from the bottom before the next piece appears. */
  queueGarbage(holeColumns: number[]): void {
    this.pendingGarbage.push(...holeColumns);
  }

  /** How many rows tall the settled stack is (0-18). Shown to the opponent. */
  stackHeight(): number {
    for (let y = 0; y < ROWS; y++) {
      if (this.board[y].some((c) => c !== 0)) return ROWS - y;
    }
    return 0;
  }

  cellsOf(p: ActivePiece): Cell[] {
    return PIECE_CELLS[p.type][p.rot].map(([cx, cy]) => [p.x + cx, p.y + cy] as Cell);
  }

  private updatePiece(input: InputFrame, events: GameEvent[]): void {
    // Rotation: A = clockwise, B = counter-clockwise, on press only.
    if (input.a && !this.prev.a) this.rotate(1, events);
    if (input.b && !this.prev.b) this.rotate(-1, events);

    // Sideways movement with delayed auto-repeat.
    const dir = input.left === input.right ? 0 : input.left ? -1 : 1;
    if (dir === 0) {
      this.dasDir = 0;
    } else if (dir !== this.dasDir) {
      this.dasDir = dir;
      this.dasCounter = 0;
      if (this.shift(dir, 0)) events.push({ type: 'move' });
    } else {
      this.dasCounter++;
      if (
        this.dasCounter >= DAS_DELAY &&
        (this.dasCounter - DAS_DELAY) % DAS_REPEAT === 0 &&
        this.shift(dir, 0)
      ) {
        events.push({ type: 'move' });
      }
    }

    // Falling: gravity, sped up by soft drop.
    let drop = false;
    let soft = false;
    if (input.down && this.softArmed) {
      if (++this.softCounter >= SOFT_DROP_INTERVAL) {
        this.softCounter = 0;
        drop = true;
        soft = true;
      }
    } else {
      this.softCounter = SOFT_DROP_INTERVAL - 1; // first soft-drop row happens immediately
    }
    if (++this.gravityCounter >= this.gravity()) drop = true;

    if (drop) {
      this.gravityCounter = 0;
      if (this.shift(0, 1)) {
        if (soft) this.softCells++;
      } else {
        this.lock(events);
      }
    }
  }

  private gravity(): number {
    return GRAVITY[Math.min(this.level, GRAVITY.length - 1)];
  }

  private rollPiece(previous: number): PieceType {
    // Roll 1-8; on 8 or a repeat, roll once more. Makes back-to-back repeats rarer.
    let t = this.rng.int(8) + 1;
    if (t === 8 || t === previous) t = this.rng.int(7) + 1;
    return t as PieceType;
  }

  private spawn(events: GameEvent[]): void {
    this.applyGarbage();
    if (this.over) {
      events.push({ type: 'gameover' });
      return;
    }
    const type = this.next;
    this.next = this.rollPiece(type);
    this.piece = { type, rot: 0, x: type === O ? 4 : 3, y: type === O ? 0 : -1 };
    this.gravityCounter = 0;
    this.softCells = 0;
    if (this.prev.down) this.softArmed = false;
    if (this.collides(this.piece)) {
      this.over = true;
      events.push({ type: 'gameover' });
    }
  }

  private applyGarbage(): void {
    for (const hole of this.pendingGarbage) {
      const top = this.board.shift()!;
      if (top.some((c) => c !== 0)) this.over = true;
      const row = new Array<number>(COLS).fill(GARBAGE);
      row[hole] = 0;
      this.board.push(row);
    }
    this.pendingGarbage = [];
  }

  private collides(p: ActivePiece): boolean {
    for (const [x, y] of this.cellsOf(p)) {
      if (x < 0 || x >= COLS || y >= ROWS) return true;
      if (y >= 0 && this.board[y][x] !== 0) return true;
    }
    return false;
  }

  private shift(dx: number, dy: number): boolean {
    const p = this.piece!;
    const moved = { ...p, x: p.x + dx, y: p.y + dy };
    if (this.collides(moved)) return false;
    this.piece = moved;
    return true;
  }

  private rotate(dir: number, events: GameEvent[]): void {
    const p = this.piece!;
    if (p.type === O) return;
    const rot = (p.rot + dir + 4) % 4;
    // Small wall kicks so rotating next to a wall nudges the piece instead of failing.
    const kicks = p.type === I ? [0, -1, 1, -2, 2] : [0, -1, 1];
    for (const k of kicks) {
      const candidate = { ...p, rot, x: p.x + k };
      if (!this.collides(candidate)) {
        this.piece = candidate;
        events.push({ type: 'rotate' });
        return;
      }
    }
  }

  private lock(events: GameEvent[]): void {
    const p = this.piece!;
    let aboveTop = false;
    for (const [x, y] of this.cellsOf(p)) {
      if (y < 0) aboveTop = true;
      else this.board[y][x] = p.type;
    }
    this.piece = null;
    this.score += this.softCells;
    events.push({ type: 'lock' });

    if (aboveTop) {
      this.over = true;
      events.push({ type: 'gameover' });
      return;
    }

    const full: number[] = [];
    this.board.forEach((row, y) => {
      if (row.every((c) => c !== 0)) full.push(y);
    });

    if (full.length > 0) {
      const n = full.length;
      this.clearingRows = full;
      this.clearTimer = CLEAR_FRAMES;
      this.score += LINE_SCORES[n] * (this.level + 1);
      this.lines += n;
      events.push({ type: 'clear', lines: n });
      const newLevel = Math.max(this.startLevel, Math.floor(this.lines / 10));
      if (newLevel > this.level) {
        this.level = newLevel;
        events.push({ type: 'levelup', level: newLevel });
      }
    } else {
      this.spawnTimer = SPAWN_DELAY;
    }
  }

  private removeClearedRows(): void {
    const kept = this.board.filter((_, y) => this.clearingRows.indexOf(y) === -1);
    while (kept.length < ROWS) kept.unshift(emptyRow());
    this.board.splice(0, ROWS, ...kept);
    this.clearingRows = [];
  }
}

function emptyRow(): number[] {
  return new Array<number>(COLS).fill(0);
}
