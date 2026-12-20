import { COLS, Game, ROWS } from './game';
import { GARBAGE, PIECE_CELLS, PieceType } from './pieces';
import { Pattern, SCREEN_H, SCREEN_W, Screen } from './screen';

const TILE = 8;
const WELL_X = 16;
const WELL_Y = 0;
const WELL_W = COLS * TILE;
const WELL_CENTER_X = WELL_X + WELL_W / 2;
const PANEL_X = WELL_X + WELL_W + TILE; // after the right wall
const PANEL_W = SCREEN_W - PANEL_X;

/** One 8x8 look per piece type, so pieces are told apart by texture, not color. */
const TILES: Record<number, Pattern> = {
  1: ['33333333', '30000003', '30333303', '30300303', '30300303', '30333303', '30000003', '33333333'],
  2: ['33333333', '32222223', '32111123', '32111123', '32111123', '32111123', '32222223', '33333333'],
  3: ['33333333', '31111113', '31111113', '31111113', '31111113', '31111113', '31111113', '33333333'],
  4: ['33333333', '32222223', '32222223', '32222223', '32222223', '32222223', '32222223', '33333333'],
  5: ['33333333', '30000003', '30000003', '30033003', '30033003', '30000003', '30000003', '33333333'],
  6: ['33333333', '30000013', '30111123', '30111123', '30111123', '30111123', '31222223', '33333333'],
  7: ['33333333', '31010103', '30101013', '31010103', '30101013', '31010103', '30101013', '33333333'],
  [GARBAGE]: ['33333333', '32323233', '33232323', '32323233', '33232323', '32323233', '33232323', '33333333'],
};

const WALL: Pattern = ['33333333', '11131111', '11131111', '11131111', '33333333', '31111111', '31111111', '31111111'];
const CURTAIN: Pattern = ['33333333', '32222222', '32222222', '33333333', '22223222', '22223222', '33333333', '32222222'];

export function drawTile(s: Screen, x: number, y: number, type: number): void {
  s.pattern(x, y, TILES[type]);
}

function drawWalls(s: Screen): void {
  for (let ty = 0; ty < SCREEN_H / TILE; ty++) {
    s.pattern(0, ty * TILE, WALL);
    s.pattern(TILE, ty * TILE, WALL);
    s.pattern(WELL_X + WELL_W, ty * TILE, WALL);
  }
}

function drawPanelBox(s: Screen, y: number, h: number, label: string, value?: string): void {
  s.rect(PANEL_X + 2, y, PANEL_W - 4, h, 0);
  s.frame(PANEL_X + 2, y, PANEL_W - 4, h, 3);
  s.text(label, PANEL_X + 6, y + 4, 3);
  if (value !== undefined) s.textRight(value, PANEL_X + PANEL_W - 6, y + h - 9, 3);
}

/** Box with a meter of the other player's stack height, plus two labelled numbers. */
function drawMeterBox(
  s: Screen,
  y: number,
  h: number,
  label: string,
  height: number,
  stats: [string, string][],
): void {
  drawPanelBox(s, y, h, label);
  // 18 rows x 2px meter, filled from the bottom.
  const mx = PANEL_X + 8;
  const my = y + 14;
  s.frame(mx - 1, my - 1, 10, ROWS * 2 + 2, 3);
  for (let r = 0; r < ROWS; r++) {
    const filled = ROWS - r <= height;
    s.rect(mx, my + r * 2, 8, 1, filled ? (height >= 14 ? 3 : 2) : 0);
  }
  const tx = PANEL_X + 22;
  stats.forEach(([name, value], i) => {
    s.text(name, tx, my + 2 + i * 18, 3);
    s.text(value, tx + 2, my + 9 + i * 18, 3);
  });
}

/** Draws a piece's first rotation centered on (cx, cy). */
export function drawPieceCentered(s: Screen, type: PieceType, cx: number, cy: number): void {
  const cells = PIECE_CELLS[type][0];
  const xs = cells.map((c) => c[0]);
  const ys = cells.map((c) => c[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const w = (Math.max(...xs) - minX + 1) * TILE;
  const h = (Math.max(...ys) - minY + 1) * TILE;
  const ox = Math.round(cx - w / 2);
  const oy = Math.round(cy - h / 2);
  for (const [x, y] of cells) drawTile(s, ox + (x - minX) * TILE, oy + (y - minY) * TILE, type);
}

/** The in-game screen: walls, well, falling piece and the score panel. */
export type SidePanel =
  | { kind: 'versus'; rivalHeight: number; wins: number; losses: number }
  | { kind: 'team'; partnerHeight: number; teamLines: number; goal: number; level: number };

/** The in-game screen. Pass a 2-player panel to replace score/level with the partner's info. */
export function drawGame(s: Screen, g: Game, curtainRows: number, panel?: SidePanel): void {
  s.clear(1);
  drawWalls(s);
  s.rect(WELL_X, WELL_Y, WELL_W, ROWS * TILE, 0);

  const flashOn = g.clearTimer > 0 && Math.floor(g.clearTimer / 4) % 2 === 0;
  for (let y = 0; y < ROWS; y++) {
    const clearing = g.clearingRows.indexOf(y) !== -1;
    if (clearing && flashOn) {
      s.rect(WELL_X, WELL_Y + y * TILE, WELL_W, TILE, 3);
      continue;
    }
    for (let x = 0; x < COLS; x++) {
      const v = g.board[y][x];
      if (v) drawTile(s, WELL_X + x * TILE, WELL_Y + y * TILE, v);
    }
  }

  if (g.piece) {
    for (const [x, y] of g.cellsOf(g.piece)) {
      if (y >= 0) drawTile(s, WELL_X + x * TILE, WELL_Y + y * TILE, g.piece.type);
    }
  }

  // Game-over curtain rises from the bottom.
  for (let i = 0; i < Math.min(curtainRows, ROWS); i++) {
    const y = ROWS - 1 - i;
    for (let x = 0; x < COLS; x++) s.pattern(WELL_X + x * TILE, WELL_Y + y * TILE, CURTAIN);
  }

  if (panel?.kind === 'versus') {
    drawPanelBox(s, 4, 26, 'LINES', String(g.lines));
    drawMeterBox(s, 34, 58, 'RIVAL', panel.rivalHeight, [
      ['WIN', String(panel.wins)],
      ['LOSE', String(panel.losses)],
    ]);
  } else if (panel?.kind === 'team') {
    drawPanelBox(s, 4, 26, 'TEAM', panel.teamLines + '/' + panel.goal);
    drawMeterBox(s, 34, 58, 'PARTNER', panel.partnerHeight, [
      ['LV', String(panel.level)],
      ['MINE', String(g.lines)],
    ]);
  } else {
    drawPanelBox(s, 4, 26, 'SCORE', String(g.score));
    drawPanelBox(s, 34, 26, 'LEVEL', String(g.level));
    drawPanelBox(s, 64, 26, 'LINES', String(g.lines));
  }
  drawPanelBox(s, 96, 44, 'NEXT');
  drawPieceCentered(s, g.next, PANEL_X + PANEL_W / 2, 124);
}

/** A message box in the middle of the well. */
export function drawWellMessage(s: Screen, lines: string[]): void {
  const h = lines.length * 9 + 9;
  const y = Math.round(72 - h / 2);
  s.rect(WELL_X + 6, y, WELL_W - 12, h, 0);
  s.frame(WELL_X + 6, y, WELL_W - 12, h, 3);
  lines.forEach((line, i) => s.textCentered(line, WELL_CENTER_X, y + 6 + i * 9, 3));
}

export function drawPauseScreen(s: Screen, menu: string[]): void {
  // Hide the board while paused, like the original.
  s.rect(WELL_X, WELL_Y, WELL_W, ROWS * TILE, 0);
  drawWellMessage(s, ['PAUSED', '', ...menu]);
}

export interface TitleInfo {
  topScore: number;
  startLevel: number;
  frame: number;
  /** 0 = 1 player, 1 = 2 player, 2 = options */
  cursor: number;
}

export function drawTitle(s: Screen, t: TitleInfo): void {
  s.clear(0);
  s.frame(2, 2, SCREEN_W - 4, SCREEN_H - 4, 3);
  s.frame(4, 4, SCREEN_W - 8, SCREEN_H - 8, 2);

  s.textCentered('POCKET', SCREEN_W / 2, 10, 3, 3);
  s.textCentered('BLOCKS', SCREEN_W / 2, 28, 3, 3);

  // A little decorative stack.
  const deco: [number, number, number][] = [
    [0, 0, 6], [1, 0, 6], [2, 0, 6], [2, -1, 6],
    [4, 0, 2], [5, 0, 2], [4, -1, 2], [5, -1, 2],
    [7, 0, 3], [8, 0, 3], [9, 0, 3], [8, -1, 3],
    [12, 0, 1], [13, 0, 1], [14, 0, 1], [15, 0, 1],
    [17, 0, 7], [18, 0, 7], [17, -1, 7], [17, -2, 7],
  ];
  for (const [x, y, type] of deco) drawTile(s, 4 + x * 8, 64 + y * 8, type);

  const blink = Math.floor(t.frame / 20) % 3 !== 2;
  const items = ['1 PLAYER', '2 PLAYER', 'OPTIONS'];
  items.forEach((label, i) => {
    const y = 78 + i * 10;
    s.text(label, SCREEN_W / 2 - 16, y, 3);
    if (i === t.cursor && blink) s.text('>', SCREEN_W / 2 - 24, y, 3);
  });
  s.textCentered('< LEVEL ' + t.startLevel + ' >', SCREEN_W / 2, 114, 2);
  s.textCentered('TOP ' + pad(t.topScore, 6), SCREEN_W / 2, 126, 2);
}

/** Full-screen framed page used by the 2-player lobby. */
export function drawPage(s: Screen, title: string, lines: string[], startY = 40): void {
  s.clear(0);
  s.frame(2, 2, SCREEN_W - 4, SCREEN_H - 4, 3);
  s.frame(4, 4, SCREEN_W - 8, SCREEN_H - 8, 2);
  s.textCentered(title, SCREEN_W / 2, 12, 3, 2);
  lines.forEach((line, i) => s.textCentered(line, SCREEN_W / 2, startY + i * 10, 3));
}

/** Big room-code characters with an optional cursor under one of them. */
export function drawCode(s: Screen, code: string, y: number, cursor = -1, showCursor = true): void {
  const cell = 20;
  const x0 = Math.round(SCREEN_W / 2 - (code.length * cell) / 2);
  for (let i = 0; i < code.length; i++) {
    const x = x0 + i * cell;
    s.frame(x + 1, y, cell - 2, 24, 2);
    s.textCentered(code[i], x + cell / 2, y + 5, 3, 3);
    if (i === cursor && showCursor) s.rect(x + 4, y + 26, cell - 8, 2, 3);
  }
}

function pad(n: number, width: number): string {
  let str = String(n);
  while (str.length < width) str = '0' + str;
  return str;
}

// ---------------------------------------------------------------- Bridge mode

const GHOST: Pattern = ['22222222', '21111112', '21010102', '21101012', '21010102', '21101012', '21111112', '22222222'];

function boxAt(s: Screen, x: number, w: number, y: number, h: number, label: string, value?: string): void {
  s.rect(x, y, w, h, 0);
  s.frame(x, y, w, h, 3);
  s.text(label, x + 4, y + 4, 3);
  if (value !== undefined) s.textRight(value, x + w - 4, y + h - 9, 3);
}

export interface BridgeView {
  /** 'left' = host's half, 'right' = guest's half. */
  side: 'left' | 'right';
  partner: number[][];
  lines: number;
  level: number;
  flashRows: number[];
  flashTimer: number;
}

/**
 * Bridge screen: my 10-wide half, the two partner columns nearest the seam,
 * a meter showing how full each of the partner's rows is, and a slim panel.
 */
export function drawBridge(s: Screen, g: Game, v: BridgeView, curtainRows: number): void {
  const left = v.side === 'left';
  const wellX = left ? 8 : 72;
  const seamX = left ? 88 : 56; // two partner columns
  const meterX = left ? 104 : 52;
  const panelX = left ? 108 : 0;
  const wallX = left ? 0 : 152;
  const seamCols = left ? [0, 1] : [8, 9];

  s.clear(1);
  for (let ty = 0; ty < SCREEN_H / TILE; ty++) s.pattern(wallX, ty * TILE, WALL);
  s.rect(wellX, 0, WELL_W, ROWS * TILE, 0);
  s.rect(seamX, 0, 16, ROWS * TILE, 0);

  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const c = g.board[y][x];
      if (c) drawTile(s, wellX + x * TILE, y * TILE, c);
    }
    seamCols.forEach((px, i) => {
      if (v.partner[y][px]) s.pattern(seamX + i * TILE, y * TILE, GHOST);
    });
    // Partner row meter: solid when their half of the row is full.
    const fill = v.partner[y].filter((c) => c !== 0).length;
    s.rect(meterX, y * TILE, 4, TILE, 0);
    if (fill === COLS) s.rect(meterX, y * TILE, 4, TILE, 3);
    else if (fill > 0) {
      const h = Math.max(1, Math.round((fill * 7) / COLS));
      s.rect(meterX + 1, y * TILE + TILE - h, 2, h, 2);
    }
  }
  // Dotted seam line between my half and the partner's.
  const lineX = left ? seamX : seamX + 15;
  for (let y = 0; y < ROWS * TILE; y += 2) s.px(lineX, y, 2);

  if (g.piece) {
    for (const [x, y] of g.cellsOf(g.piece)) {
      if (y >= 0) drawTile(s, wellX + x * TILE, y * TILE, g.piece.type);
    }
  }

  // Flash rows that were just cleared, across the whole width.
  if (v.flashTimer > 0 && Math.floor(v.flashTimer / 4) % 2 === 0) {
    for (const y of v.flashRows) s.rect(left ? 8 : 52, y * TILE, 100, TILE, 3);
  }

  for (let i = 0; i < Math.min(curtainRows, ROWS); i++) {
    const y = ROWS - 1 - i;
    for (let x = 0; x < COLS; x++) s.pattern(wellX + x * TILE, y * TILE, CURTAIN);
  }

  const pw = 52;
  boxAt(s, panelX + 2, pw - 4, 4, 26, 'LINES', String(v.lines));
  boxAt(s, panelX + 2, pw - 4, 34, 26, 'LEVEL', String(v.level));
  boxAt(s, panelX + 2, pw - 4, 64, 30, 'BRIDGE');
  s.textCentered(left ? 'YOU >' : '< YOU', panelX + pw / 2, 80, 2);
  boxAt(s, panelX + 2, pw - 4, 98, 42, 'NEXT');
  drawPieceCentered(s, g.next, panelX + pw / 2, 124);
}

/** Message box centred on a Bridge player's own half. */
export function drawBridgeMessage(s: Screen, side: 'left' | 'right', lines: string[]): void {
  const cx = side === 'left' ? 48 : 112;
  const h = lines.length * 9 + 9;
  const y = Math.round(72 - h / 2);
  s.rect(cx - 34, y, 68, h, 0);
  s.frame(cx - 34, y, 68, h, 3);
  lines.forEach((line, i) => s.textCentered(line, cx, y + 6 + i * 9, 3));
}
