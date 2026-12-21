import { Cell, GARBAGE, PIECE_CELLS, PIECE_GRID, PieceType, pickPlanting } from './pieces';
import { Rng } from './rng';

/** The garden bed: 12 wide x 16 tall. */
export const COLS = 12;
export const ROWS = 16;

/**
 * Board cells hold `type | (id << 4)`: the low 4 bits are the planting type
 * (1-10, or 11 for weeds) and the rest is which planting it came from. The id
 * lets each planting settle as one clump after a harvest. 0 = empty.
 */
export function cellType(v: number): number {
  return v & 15;
}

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
  /** A planting landed. `cells` are its final board positions (used by Bridge mode). */
  | { type: 'lock'; cells: Cell[]; piece: PieceType }
  /** Rows harvested. `chain` is 1 for a normal harvest, 2+ for a bumper crop. */
  | { type: 'clear'; lines: number; chain: number }
  /** A harvest left plantings hanging and they started to settle. */
  | { type: 'settle' }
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
/** Length of the harvest flash. */
export const CLEAR_FRAMES = 28;
/** Frames per row while hanging plantings settle. */
const SETTLE_FRAMES = 3;
/** Pause between a planting landing and the next one appearing. */
const SPAWN_DELAY = 8;
/** Points for harvesting 1-5 rows at once (5 is possible with a standing hedge). */
const ROW_SCORES = [0, 40, 100, 300, 1200, 2000];

export interface GameOptions {
  /**
   * Bridge mode: full rows are NOT cleared locally. The match decides when a
   * row is full on both phones and calls applyExternalClear().
   */
  linked?: boolean;
  /** If false, the level only changes through setLevel() (co-op modes). Default true. */
  autoLevel?: boolean;
}

/**
 * The whole game for one player. Fully deterministic: the same seed plus the
 * same sequence of InputFrames always produces the same game. Rendering,
 * sound and networking live outside this class.
 *
 * After a harvest the cleared rows empty out, and every planting left
 * hanging settles down as a clump (not row by row). If settling fills more
 * rows, those are harvested too: a chain, or "bumper crop", worth more each
 * step.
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
  /** Rows currently flashing before they are harvested. */
  clearingRows: number[] = [];
  clearTimer = 0;
  /** Current chain step during a harvest sequence (0 when idle). */
  chain = 0;
  /** Biggest chain this game. */
  bestChain = 0;
  /** True while hanging plantings are dropping into place. */
  settling = false;
  frame = 0;

  private readonly rng: Rng;
  private spawnTimer = 0;
  private settleTimer = 0;
  private gravityCounter = 0;
  private prev: InputFrame = NO_INPUT;
  private dasDir = 0;
  private dasCounter = 0;
  private softCounter = 0;
  /** Soft drop needs Down released and pressed again after a new piece spawns. */
  private softArmed = true;
  private softCells = 0;
  /** Weed rows waiting to rise from the soil. Each entry is that row's gap column. */
  private pendingGarbage: number[] = [];
  /** Weed rows waiting to be pulled (Team mode help). */
  private pendingCleanup = 0;
  /** While above zero, pieces fall at half speed (Team mode help). */
  slowFrames = 0;
  /** Next planting id (see cellType). */
  private nextId = 1;
  /** Plantings lined up after `next` (seed packets from a partner push in here). */
  private queuedNext: PieceType[] = [];
  private readonly linked: boolean;
  private readonly autoLevel: boolean;

  constructor(seed: number, startLevel = 0, options: GameOptions = {}) {
    this.linked = options.linked ?? false;
    this.autoLevel = options.autoLevel ?? true;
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
    if (this.slowFrames > 0) this.slowFrames--;
    if (!this.over) {
      if (this.clearTimer > 0) {
        if (--this.clearTimer === 0) this.harvestRows(events);
      } else if (this.settling) {
        if (++this.settleTimer >= SETTLE_FRAMES) {
          this.settleTimer = 0;
          if (!this.settleStep()) this.afterSettled(events);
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

  /** Queue weed rows. They rise from the soil before the next planting appears. */
  queueGarbage(holeColumns: number[]): void {
    this.pendingGarbage.push(...holeColumns);
  }

  /** Queue pulling the lowest `count` weed rows (applied before the next planting appears). */
  queueCleanup(count: number): void {
    this.pendingCleanup += count;
  }

  /**
   * Seed packet: hand the falling planting to your partner. Your next planting
   * appears straight away. Returns the planting given, or null if there's
   * nothing falling right now.
   */
  giveAway(): PieceType | null {
    if (!this.piece || this.over) return null;
    const type = this.piece.type;
    this.piece = null;
    this.spawnTimer = 1;
    return type;
  }

  /** A seed packet from your partner: it becomes your very next planting. */
  receiveGift(type: PieceType): void {
    this.queuedNext.unshift(this.next);
    this.next = type;
  }

  setLevel(level: number): void {
    this.level = Math.max(level, this.startLevel);
  }

  /**
   * Remove these rows right now (Bridge mode, when a row is full on both
   * phones). Everything above drops down; a falling piece is nudged up if a
   * dropped block would overlap it.
   */
  applyExternalClear(rows: number[]): void {
    removeRows(this.board, rows);
    const p = this.piece;
    if (p) {
      let tries = 0;
      while (this.collides(p) && tries++ < 4) p.y--;
      if (this.collides(p)) this.over = true;
    }
  }

  /** How many rows tall the settled stack is (0-16). Shown to the other player. */
  stackHeight(): number {
    for (let y = 0; y < ROWS; y++) {
      if (this.board[y].some((c) => c !== 0)) return ROWS - y;
    }
    return 0;
  }

  cellsOf(p: ActivePiece): Cell[] {
    return PIECE_CELLS[p.type][p.rot].map(([cx, cy]) => [p.x + cx, p.y + cy] as Cell);
  }

  // ------------------------------------------------------------ the falling piece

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
    const g = GRAVITY[Math.min(this.level, GRAVITY.length - 1)];
    return this.slowFrames > 0 ? g * 2 : g;
  }

  private rollPiece(previous: number): PieceType {
    let t = pickPlanting(this.level, this.rng.next(), this.rng.next());
    // Re-roll once on a repeat, so the same planting twice in a row is rarer.
    if (t === previous) t = pickPlanting(this.level, this.rng.next(), this.rng.next());
    return t;
  }

  private spawn(events: GameEvent[]): void {
    this.applyGarbage();
    if (this.over) {
      events.push({ type: 'gameover' });
      return;
    }
    const type = this.next;
    this.next = this.queuedNext.length > 0 ? this.queuedNext.shift()! : this.rollPiece(type);
    // Centre the piece and put its top row of cells on the top row of the bed.
    const cells = PIECE_CELLS[type][0];
    const top = Math.min(...cells.map((c) => c[1]));
    this.piece = { type, rot: 0, x: Math.floor((COLS - PIECE_GRID[type]) / 2), y: -top };
    this.gravityCounter = 0;
    this.softCells = 0;
    if (this.prev.down) this.softArmed = false;
    if (this.collides(this.piece)) {
      this.over = true;
      events.push({ type: 'gameover' });
    }
  }

  private applyGarbage(): void {
    if (this.pendingCleanup > 0) {
      const rows: number[] = [];
      for (let y = ROWS - 1; y >= 0 && rows.length < this.pendingCleanup; y--) {
        if (this.board[y].some((c) => cellType(c) === GARBAGE)) rows.push(y);
      }
      removeRows(this.board, rows);
      this.pendingCleanup = 0;
    }
    for (const hole of this.pendingGarbage) {
      const top = this.board.shift()!;
      if (top.some((c) => c !== 0)) this.over = true;
      // Each weed row is its own clump, so it settles as one.
      const v = GARBAGE | (this.nextId++ << 4);
      const row = new Array<number>(COLS).fill(v);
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
    const rot = (p.rot + dir + 4) % 4;
    if (PIECE_CELLS[p.type][rot] === PIECE_CELLS[p.type][p.rot]) return; // shapes that don't turn
    // Wall kicks: nudge sideways (and up one row) instead of failing.
    const kicks: [number, number][] = [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1]];
    for (const [kx, ky] of kicks) {
      const candidate = { ...p, rot, x: p.x + kx, y: p.y + ky };
      if (!this.collides(candidate)) {
        this.piece = candidate;
        events.push({ type: 'rotate' });
        return;
      }
    }
  }

  private lock(events: GameEvent[]): void {
    const p = this.piece!;
    const cells = this.cellsOf(p);
    const v = p.type | (this.nextId++ << 4);
    let aboveTop = false;
    for (const [x, y] of cells) {
      if (y < 0) aboveTop = true;
      else this.board[y][x] = v;
    }
    this.piece = null;
    this.score += this.softCells;
    events.push({ type: 'lock', cells, piece: p.type });

    if (aboveTop) {
      this.over = true;
      events.push({ type: 'gameover' });
      return;
    }
    if (this.linked) {
      this.spawnTimer = SPAWN_DELAY;
      return;
    }
    this.chain = 0;
    if (!this.startHarvest(events)) this.spawnTimer = SPAWN_DELAY;
  }

  // ------------------------------------------------------------ harvest and settling

  /** Starts a harvest if any rows are full. Returns false if there were none. */
  private startHarvest(events: GameEvent[]): boolean {
    const full: number[] = [];
    this.board.forEach((row, y) => {
      if (row.every((c) => c !== 0)) full.push(y);
    });
    if (full.length === 0) return false;

    this.chain++;
    this.bestChain = Math.max(this.bestChain, this.chain);
    const n = full.length;
    this.clearingRows = full;
    this.clearTimer = CLEAR_FRAMES;
    this.score += ROW_SCORES[Math.min(n, 5)] * (this.level + 1) * this.chain;
    this.lines += n;
    events.push({ type: 'clear', lines: n, chain: this.chain });
    const newLevel = Math.max(this.startLevel, Math.floor(this.lines / 10));
    if (this.autoLevel && newLevel > this.level) {
      this.level = newLevel;
      events.push({ type: 'levelup', level: newLevel });
    }
    return true;
  }

  /** The flash is over: empty the harvested rows and let hanging plantings settle. */
  private harvestRows(events: GameEvent[]): void {
    for (const y of this.clearingRows) this.board[y] = emptyRow();
    this.clearingRows = [];
    this.settling = true;
    this.settleTimer = 0;
    // Do the first drop straight away so a harvest with nothing hanging doesn't pause.
    if (this.settleStep()) events.push({ type: 'settle' });
    else this.afterSettled(events);
  }

  private afterSettled(events: GameEvent[]): void {
    this.settling = false;
    if (!this.startHarvest(events)) {
      this.chain = 0;
      this.spawnTimer = SPAWN_DELAY;
    }
  }

  /**
   * Drops every hanging clump by one row, all at once. A clump is a group of
   * touching cells from the same planting (a harvest can split one planting
   * into two clumps). Returns false when nothing could move.
   */
  private settleStep(): boolean {
    const clumps = findClumps(this.board);
    const owner: number[][] = this.board.map((row) => row.map(() => -1));
    clumps.forEach((cl, i) => cl.forEach(([x, y]) => (owner[y][x] = i)));

    // A clump falls if every cell under it is empty, part of itself, or part
    // of a clump that is also falling. Work it out until nothing changes.
    const falling = new Array<boolean>(clumps.length).fill(false);
    let changed = true;
    while (changed) {
      changed = false;
      clumps.forEach((cl, i) => {
        if (falling[i]) return;
        const free = cl.every(([x, y]) => {
          if (y + 1 >= ROWS) return false;
          const below = owner[y + 1][x];
          return below === -1 || below === i || falling[below];
        });
        if (free) {
          falling[i] = true;
          changed = true;
        }
      });
    }
    if (!falling.some((f) => f)) return false;

    // Lift all falling cells, then put them back one row lower.
    const lifted: [number, number, number][] = [];
    clumps.forEach((cl, i) => {
      if (!falling[i]) return;
      for (const [x, y] of cl) {
        lifted.push([x, y + 1, this.board[y][x]]);
        this.board[y][x] = 0;
      }
    });
    for (const [x, y, v] of lifted) this.board[y][x] = v;
    return true;
  }
}

/** Groups of touching cells with the same value (same planting, same id). */
function findClumps(board: number[][]): Cell[][] {
  const seen = board.map((row) => row.map(() => false));
  const clumps: Cell[][] = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (board[y][x] === 0 || seen[y][x]) continue;
      const v = board[y][x];
      const clump: Cell[] = [];
      const stack: Cell[] = [[x, y]];
      seen[y][x] = true;
      while (stack.length) {
        const [cx, cy] = stack.pop()!;
        clump.push([cx, cy]);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx >= 0 && nx < COLS && ny >= 0 && ny < ROWS && !seen[ny][nx] && board[ny][nx] === v) {
            seen[ny][nx] = true;
            stack.push([nx, ny]);
          }
        }
      }
      clumps.push(clump);
    }
  }
  return clumps;
}

/** Removes the given rows in place; rows above drop down and empty rows fill the top. */
export function removeRows(board: number[][], rows: number[]): void {
  if (rows.length === 0) return;
  const kept = board.filter((_, y) => rows.indexOf(y) === -1);
  while (kept.length < ROWS) kept.unshift(emptyRow());
  board.splice(0, ROWS, ...kept);
}

export function emptyRow(): number[] {
  return new Array<number>(COLS).fill(0);
}
