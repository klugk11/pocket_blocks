import { COLS, Game, ROWS, cellType } from './game';
import { GARBAGE, PIECE_CELLS, PieceType } from './pieces';
import { Pattern, SCREEN_H, SCREEN_W, Screen } from './screen';

/*
 * Screen layout (160 x 144):
 *
 *   y 0-8     picket fence along the top of the bed
 *   y 8-136   the garden bed, 12 x 16 cells of 8 px
 *   y 136-144 soil
 *
 *   x 0-6     wooden plank   x 6-102 bed   x 102-108 plank   x 108-160 panel
 */
const TILE = 8;
const BED_X = 6;
const BED_Y = 8;
const BED_W = COLS * TILE;
const BED_H = ROWS * TILE;
const BED_CENTER_X = BED_X + BED_W / 2;
const BED_CENTER_Y = BED_Y + BED_H / 2;
const PANEL_X = BED_X + BED_W + 6;
const PANEL_W = SCREEN_W - PANEL_X;

// ---------------------------------------------------------------- art

/** One 8x8 picture per planting (digits are shades 0-3, light to dark). */
const TILES: Record<number, Pattern> = {
  // Sprout: stem with two leaves
  1: ['33333333', '30002003', '30222003', '30022203', '30002003', '30002003', '31111113', '33333333'],
  // Bud: small flower bud on a stem
  2: ['33333333', '30033003', '30322303', '30033003', '30002003', '30022003', '31111113', '33333333'],
  // Cabbage: round leafy head
  3: ['33333333', '32222223', '32211223', '32122123', '32122123', '32211223', '32222223', '33333333'],
  // Tulip: cup flower
  4: ['33333333', '30300303', '30333303', '30333303', '30033003', '30002003', '31111113', '33333333'],
  // Carrot: leafy top, orange root
  5: ['33333333', '30020203', '30002003', '30333003', '30333003', '30033003', '30003003', '33333333'],
  // Vine: curling leaves
  6: ['33333333', '32000003', '30220003', '30022003', '30002203', '30000223', '30000023', '33333333'],
  // Hedge: dense leaves
  7: ['33333333', '32121213', '31212123', '32121213', '31212123', '32121213', '31212123', '33333333'],
  // Sunflower: dark centre, petals
  8: ['33333333', '30222003', '32333203', '32333203', '30222003', '30020003', '30020003', '33333333'],
  // Berries: bush with dark berries
  9: ['33333333', '31111113', '31331313', '31111113', '31313313', '31111113', '31133113', '33333333'],
  // Daisy: light petals round a dark centre
  10: ['33333333', '32202223', '32033023', '30333303', '32033023', '32202223', '32222223', '33333333'],
  // Weeds
  [GARBAGE]: ['33333333', '31211213', '32111123', '31213213', '31232313', '32323233', '32333323', '33333333'],
};

/** Sparkle shown on rows being harvested. */
const HARVEST: Pattern = ['00300030', '03330000', '00300300', '00003330', '30000300', '33300000', '30000030', '00030333'];
const FENCE: Pattern = ['...3....', '..323...', '..303...', '33333333', '..303...', '33333333', '..303...', '..303...'];
const SOIL: Pattern = ['33333333', '22122212', '21222122', '22223222', '12222221', '22122222', '22222122', '22222222'];
const PLANK: Pattern = ['321123', '321123', '321223', '321123', '321123', '322123', '321123', '333333'];
/** Weeds covering the bed at game over. */
const OVERGROWN: Pattern = ['32323232', '23232323', '32123212', '21212121', '12121212', '21212121', '12121212', '21212121'];

export function drawTile(s: Screen, x: number, y: number, type: number): void {
  const pat = TILES[type];
  if (pat) s.pattern(x, y, pat);
}

/** A 4x4 version of a cell, for the slim Bridge panel. */
function drawMiniTile(s: Screen, x: number, y: number): void {
  s.rect(x, y, 4, 4, 3);
  s.rect(x + 1, y + 1, 2, 2, 1);
}

/** Draws a piece's first rotation centred on (cx, cy). */
export function drawPieceCentered(s: Screen, type: PieceType, cx: number, cy: number, mini = false): void {
  const cells = PIECE_CELLS[type][0];
  const size = mini ? 4 : TILE;
  const xs = cells.map((c) => c[0]);
  const ys = cells.map((c) => c[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const w = (Math.max(...xs) - minX + 1) * size;
  const h = (Math.max(...ys) - minY + 1) * size;
  const ox = Math.round(cx - w / 2);
  const oy = Math.round(cy - h / 2);
  for (const [x, y] of cells) {
    const px = ox + (x - minX) * size;
    const py = oy + (y - minY) * size;
    if (mini) drawMiniTile(s, px, py);
    else drawTile(s, px, py, type);
  }
}

// ---------------------------------------------------------------- the bed

/** Fence, soil and the empty bed at the given x. */
function drawBedFrame(s: Screen, bedX: number): void {
  for (let x = 0; x < BED_W; x += TILE) {
    s.pattern(bedX + x, 0, FENCE);
    s.pattern(bedX + x, BED_Y + BED_H, SOIL);
  }
  s.rect(bedX, BED_Y, BED_W, BED_H, 0);
  // Faint soil specks so the bed doesn't look like a blank screen.
  for (let y = 0; y < BED_H; y += 4) {
    for (let x = (y * 3) % 11; x < BED_W; x += 11) s.px(bedX + x, BED_Y + y, 1);
  }
}

function drawBoardCells(s: Screen, g: Game, bedX: number): void {
  const flashOn = g.clearTimer > 0 && Math.floor(g.clearTimer / 4) % 2 === 0;
  for (let y = 0; y < ROWS; y++) {
    const harvesting = g.clearingRows.indexOf(y) !== -1;
    for (let x = 0; x < COLS; x++) {
      const v = g.board[y][x];
      if (!v) continue;
      if (harvesting && flashOn) s.pattern(bedX + x * TILE, BED_Y + y * TILE, HARVEST);
      else drawTile(s, bedX + x * TILE, BED_Y + y * TILE, cellType(v));
    }
  }
  if (g.piece) {
    for (const [x, y] of g.cellsOf(g.piece)) {
      if (y >= 0) drawTile(s, bedX + x * TILE, BED_Y + y * TILE, g.piece.type);
    }
  }
}

function drawOvergrown(s: Screen, bedX: number, rows: number): void {
  for (let i = 0; i < Math.min(rows, ROWS); i++) {
    const y = ROWS - 1 - i;
    for (let x = 0; x < COLS; x++) s.pattern(bedX + x * TILE, BED_Y + y * TILE, OVERGROWN);
  }
}

/** "BUMPER CROP x2" banner while a chain is going. */
function drawChainBanner(s: Screen, g: Game, centerX: number): void {
  if (g.chain < 2 || (g.clearTimer === 0 && !g.settling)) return;
  const y = BED_Y + 4;
  s.rect(centerX - 30, y, 60, 18, 0);
  s.frame(centerX - 30, y, 60, 18, 3);
  s.textCentered('BUMPER CROP', centerX, y + 3, 3);
  s.textCentered('X' + g.chain, centerX, y + 10, 3);
}

// ---------------------------------------------------------------- panel

function drawPanelBox(s: Screen, y: number, h: number, label: string, value?: string): void {
  s.rect(PANEL_X + 2, y, PANEL_W - 4, h, 0);
  s.frame(PANEL_X + 2, y, PANEL_W - 4, h, 3);
  s.text(label, PANEL_X + 5, y + 4, 3);
  if (value !== undefined) s.textRight(value, PANEL_X + PANEL_W - 5, y + h - 9, 3);
}

/** Box with a meter of the other player's bed height, plus two labelled numbers. */
function drawMeterBox(
  s: Screen,
  y: number,
  h: number,
  label: string,
  height: number,
  stats: [string, string][],
): void {
  drawPanelBox(s, y, h, label);
  const mx = PANEL_X + 7;
  const my = y + 13;
  s.frame(mx - 1, my - 1, 10, ROWS * 2 + 2, 3);
  for (let r = 0; r < ROWS; r++) {
    const filled = ROWS - r <= height;
    s.rect(mx, my + r * 2, 8, 1, filled ? (height >= 12 ? 3 : 2) : 0);
  }
  const tx = PANEL_X + 21;
  stats.forEach(([name, value], i) => {
    s.text(name, tx, my + 1 + i * 17, 3);
    s.text(value, tx + 2, my + 8 + i * 17, 3);
  });
}

export type SidePanel =
  | { kind: 'versus'; rivalHeight: number; wins: number; losses: number }
  | { kind: 'team'; partnerHeight: number; teamLines: number; goal: number; level: number; seeds: number };

/** The in-game screen. Pass a 2-player panel to replace score/level with the other player's info. */
export function drawGame(s: Screen, g: Game, overgrownRows: number, panel?: SidePanel): void {
  s.clear(1);
  for (let y = 0; y < SCREEN_H; y += TILE) {
    s.pattern(0, y, PLANK);
    s.pattern(BED_X + BED_W, y, PLANK);
  }
  drawBedFrame(s, BED_X);
  drawBoardCells(s, g, BED_X);
  drawOvergrown(s, BED_X, overgrownRows);
  drawChainBanner(s, g, BED_CENTER_X);

  if (panel?.kind === 'versus') {
    drawPanelBox(s, 4, 26, 'ROWS', String(g.lines));
    drawMeterBox(s, 34, 56, 'RIVAL', panel.rivalHeight, [
      ['WIN', String(panel.wins)],
      ['LOSE', String(panel.losses)],
    ]);
  } else if (panel?.kind === 'team') {
    drawPanelBox(s, 4, 26, 'TEAM', panel.teamLines + '/' + panel.goal);
    drawMeterBox(s, 34, 56, 'PARTNER', panel.partnerHeight, [
      ['LV', String(panel.level)],
      ['SEED', String(panel.seeds)],
    ]);
  } else {
    drawPanelBox(s, 4, 26, 'HARVEST', String(g.score));
    drawPanelBox(s, 34, 26, 'LEVEL', String(g.level));
    drawPanelBox(s, 64, 26, 'ROWS', String(g.lines));
  }
  drawPanelBox(s, 94, 46, 'NEXT');
  drawPieceCentered(s, g.next, PANEL_X + PANEL_W / 2, 121);
}

/** A message box in the middle of the bed. */
export function drawWellMessage(s: Screen, lines: string[]): void {
  drawMessageAt(s, BED_CENTER_X, lines);
}

function drawMessageAt(s: Screen, cx: number, lines: string[]): void {
  const w = 80;
  const h = lines.length * 9 + 9;
  const y = Math.round(BED_CENTER_Y - h / 2);
  s.rect(cx - w / 2, y, w, h, 0);
  s.frame(cx - w / 2, y, w, h, 3);
  s.frame(cx - w / 2 + 2, y + 2, w - 4, h - 4, 1);
  lines.forEach((line, i) => s.textCentered(line, cx, y + 6 + i * 9, 3));
}

export function drawPauseScreen(s: Screen, menu: string[]): void {
  // Cover the bed while paused, so pausing can't be used to plan ahead.
  s.rect(BED_X, BED_Y, BED_W, BED_H, 0);
  drawWellMessage(s, ['PAUSED', '', ...menu]);
}

// ---------------------------------------------------------------- title and pages

export interface TitleInfo {
  topScore: number;
  startLevel: number;
  frame: number;
  /** 0 = 1 player, 1 = 2 player, 2 = how to play, 3 = options */
  cursor: number;
}

export function drawTitle(s: Screen, t: TitleInfo): void {
  s.clear(0);
  // Sun with rays, turning slowly.
  const sunX = 140;
  const sunY = 14;
  for (let a = 0; a < 8; a++) {
    const ang = (a / 8) * Math.PI * 2 + t.frame / 120;
    for (let r = 9; r < 13; r++) s.px(Math.round(sunX + Math.cos(ang) * r), Math.round(sunY + Math.sin(ang) * r), 2);
  }
  for (let y = -6; y <= 6; y++) for (let x = -6; x <= 6; x++) if (x * x + y * y <= 36) s.px(sunX + x, sunY + y, 2);

  s.textCentered('POCKET', SCREEN_W / 2, 8, 3, 3);
  s.textCentered('GARDEN', SCREEN_W / 2, 26, 3, 3);

  // A row of plantings on the soil, with the fence behind.
  for (let x = 0; x < SCREEN_W; x += TILE) s.pattern(x, 46, FENCE);
  const row = [1, 4, 8, 3, 10, 5, 2, 9, 4, 6, 8, 1, 10, 3, 5, 7, 2, 9, 4, 10];
  row.forEach((type, i) => {
    const sway = Math.floor((t.frame + i * 7) / 40) % 2; // a gentle breeze
    drawTile(s, i * 8, 54 - sway, type);
  });
  for (let x = 0; x < SCREEN_W; x += TILE) s.pattern(x, 62, SOIL);

  const blink = Math.floor(t.frame / 20) % 3 !== 2;
  const items = ['1 PLAYER', '2 PLAYER', 'HOW TO PLAY', 'OPTIONS'];
  items.forEach((label, i) => {
    const y = 75 + i * 9;
    s.text(label, SCREEN_W / 2 - 22, y, 3);
    if (i === t.cursor && blink) s.text('>', SCREEN_W / 2 - 30, y, 3);
  });
  s.textCentered('< LEVEL ' + t.startLevel + ' >', SCREEN_W / 2, 116, 2);
  s.textCentered('BEST ' + pad(t.topScore, 6), SCREEN_W / 2, 127, 2);
}

/** Full-screen framed page used by menus and the 2-player lobby. */
export function drawPage(s: Screen, title: string, lines: string[], startY = 40): void {
  s.clear(0);
  for (let x = 0; x < SCREEN_W; x += TILE) {
    s.pattern(x, 0, FENCE);
    s.pattern(x, SCREEN_H - TILE, SOIL);
  }
  s.textCentered(title, SCREEN_W / 2, 14, 3, 2);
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

/*
 * Bridge layout: my 12-wide bed, the two partner columns nearest the seam,
 * a 4 px meter of how full each partner row is, and a slim panel.
 *   left (host):  bed 0-96 | seam 96-112 | meter 112-116 | panel 116-160
 *   right (guest): panel 0-44 | meter 44-48 | seam 48-64 | bed 64-160
 */
const GHOST: Pattern = ['22222222', '21111112', '21010102', '21101012', '21010102', '21101012', '21111112', '22222222'];

function boxAt(s: Screen, x: number, w: number, y: number, h: number, label: string, value?: string): void {
  s.rect(x, y, w, h, 0);
  s.frame(x, y, w, h, 3);
  s.text(label, x + 3, y + 4, 3);
  if (value !== undefined) s.textRight(value, x + w - 3, y + h - 9, 3);
}

export interface BridgeView {
  /** 'left' = host's half, 'right' = guest's half. */
  side: 'left' | 'right';
  partner: number[][];
  lines: number;
  level: number;
  flashRows: number[];
  flashTimer: number;
  seeds: number;
}

export function drawBridge(s: Screen, g: Game, v: BridgeView, overgrownRows: number): void {
  const left = v.side === 'left';
  const bedX = left ? 0 : 64;
  const seamX = left ? 96 : 48;
  const meterX = left ? 112 : 44;
  const panelX = left ? 116 : 0;
  const seamCols = left ? [0, 1] : [COLS - 2, COLS - 1];

  s.clear(1);
  drawBedFrame(s, bedX);
  for (let x = 0; x < 16; x += TILE) {
    s.pattern(seamX + x, 0, FENCE);
    s.pattern(seamX + x, BED_Y + BED_H, SOIL);
  }
  s.rect(seamX, BED_Y, 16, BED_H, 0);

  for (let y = 0; y < ROWS; y++) {
    seamCols.forEach((px, i) => {
      if (v.partner[y][px]) s.pattern(seamX + i * TILE, BED_Y + y * TILE, GHOST);
    });
    const fill = v.partner[y].filter((c) => c !== 0).length;
    s.rect(meterX, BED_Y + y * TILE, 4, TILE, 0);
    if (fill === COLS) s.rect(meterX, BED_Y + y * TILE, 4, TILE, 3);
    else if (fill > 0) {
      const h = Math.max(1, Math.round((fill * 7) / COLS));
      s.rect(meterX + 1, BED_Y + y * TILE + TILE - h, 2, h, 2);
    }
  }
  drawBoardCells(s, g, bedX);

  // Dotted seam line between my half and the partner's.
  const lineX = left ? seamX : seamX + 15;
  for (let y = BED_Y; y < BED_Y + BED_H; y += 2) s.px(lineX, y, 2);

  if (v.flashTimer > 0 && Math.floor(v.flashTimer / 4) % 2 === 0) {
    for (const y of v.flashRows) {
      for (let x = 0; x < 116; x += TILE) s.pattern((left ? 0 : 44) + x, BED_Y + y * TILE, HARVEST);
    }
  }
  drawOvergrown(s, bedX, overgrownRows);

  const pw = 44;
  boxAt(s, panelX + 2, pw - 4, 4, 26, 'ROWS', String(v.lines));
  boxAt(s, panelX + 2, pw - 4, 34, 26, 'LEVEL', String(v.level));
  boxAt(s, panelX + 2, pw - 4, 64, 30, 'BRIDGE');
  s.textCentered(left ? 'YOU >' : '< YOU', panelX + pw / 2, 75, 2);
  s.textCentered('SEED ' + v.seeds, panelX + pw / 2, 84, 3);
  boxAt(s, panelX + 2, pw - 4, 98, 42, 'NEXT');
  drawPieceCentered(s, g.next, panelX + pw / 2, 124, true);
}

/** Message box centred on a Bridge player's own half. */
export function drawBridgeMessage(s: Screen, side: 'left' | 'right', lines: string[]): void {
  drawMessageAt(s, side === 'left' ? 48 : 112, lines);
}

// ---------------------------------------------------------------- banners and how-to art

/** Horizontal centre of the bed for a screen layout. */
export function bedCenterX(layout: 'single' | 'left' | 'right'): number {
  return layout === 'single' ? BED_CENTER_X : layout === 'left' ? 48 : 112;
}

/** A small note near the top of the bed ("SEED PACKET SENT!"). */
export function drawBanner(s: Screen, centerX: number, lines: string[]): void {
  const w = Math.max(...lines.map((l) => s.textWidth(l))) + 10;
  const h = lines.length * 7 + 6;
  const x = Math.round(centerX - w / 2);
  const y = BED_Y + 48; // below where new plantings appear
  s.rect(x, y, w, h, 0);
  s.frame(x, y, w, h, 3);
  lines.forEach((line, i) => s.textCentered(line, centerX, y + 3 + i * 7, 3));
}

/** One cell of the harvest sparkle (for the how-to pages). */
export function drawHarvestTile(s: Screen, x: number, y: number): void {
  s.pattern(x, y, HARVEST);
}

/** A strip of soil (for the how-to pages). */
export function drawSoil(s: Screen, x: number, y: number, width: number): void {
  for (let i = 0; i < width; i += TILE) s.pattern(x + i, y, SOIL);
}

/** Fence and soil frame used by full-screen pages. */
export function drawPageFrame(s: Screen): void {
  s.clear(0);
  for (let x = 0; x < SCREEN_W; x += TILE) {
    s.pattern(x, 0, FENCE);
    s.pattern(x, SCREEN_H - TILE, SOIL);
  }
}
