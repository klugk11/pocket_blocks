import { App, Frame, Scene, pressed } from '../app';
import { drawHarvestTile, drawPageFrame, drawPieceCentered, drawSoil, drawTile } from '../draw';
import { GARBAGE, PIECE_CELLS, PieceType } from '../pieces';
import { SCREEN_W, Screen } from '../screen';

/**
 * How to play: a short illustrated page per rule and per 2-player mode.
 * Left/Right (or A) turn the page, B or Start goes back to the title.
 */
interface Page {
  title: string;
  lines: string[];
  /** Draws the little picture between the title and the text (y 30-70). */
  art: (s: Screen, frame: number) => void;
}

const T = 8; // tile size

/** Draws a planting at an exact rotation with its top-left grid corner at (x, y). */
function planting(s: Screen, type: PieceType, rot: number, x: number, y: number): void {
  for (const [cx, cy] of PIECE_CELLS[type][rot]) drawTile(s, x + cx * T, y + cy * T, type);
}

/** A little bed outline: width/height in tiles, top-left at (x, y). */
function miniBed(s: Screen, x: number, y: number, w: number, h: number): void {
  s.rect(x, y, w * T, h * T, 0);
  s.frame(x - 1, y - 1, w * T + 2, h * T + 2, 2);
}

function arrow(s: Screen, x: number, y: number): void {
  s.text('>', x, y, 3, 2);
}

const blinkOn = (frame: number) => Math.floor(frame / 15) % 2 === 0;

const PAGES: Page[] = [
  {
    title: 'CONTROLS',
    lines: ['D-PAD  MOVE / DROP FASTER', 'A, B   TURN THE PLANTING', 'START  PAUSE', 'SELECT MUSIC ON/OFF, OR', '       SEND A SEED PACKET', '       IN TEAM AND BRIDGE'],
    art: (s, frame) => {
      const rot = Math.floor(frame / 40) % 4;
      planting(s, 4, rot, SCREEN_W / 2 - 12, 34);
    },
  },
  {
    title: 'PLANTINGS',
    lines: ['THREE SIZES TO PLANT:', 'SEEDLINGS (3), SHRUBS (4)', 'AND HEDGES (5).', 'HIGHER LEVELS PLANT', 'MORE OF THE BIG HEDGES.'],
    art: (s) => {
      planting(s, 1, 0, 10, 36);
      planting(s, 2, 0, 14, 52);
      planting(s, 4, 0, 58, 30);
      planting(s, 3, 0, 66, 54);
      planting(s, 8, 0, 108, 36);
      planting(s, 10, 0, 128, 40);
    },
  },
  {
    title: 'HARVEST',
    lines: ['FILL A WHOLE ROW TO', 'HARVEST IT.', 'MORE ROWS AT ONCE', '= MORE POINTS.'],
    art: (s, frame) => {
      const x0 = SCREEN_W / 2 - 40;
      miniBed(s, x0, 38, 10, 3);
      const types = [5, 5, 5, 7, 7, 7, 7, 7, 3, 3];
      types.forEach((t, i) => {
        if (blinkOn(frame)) drawHarvestTile(s, x0 + i * T, 38 + 2 * T);
        else drawTile(s, x0 + i * T, 38 + 2 * T, t);
      });
      drawTile(s, x0 + 8 * T, 38 + T, 3);
      drawTile(s, x0 + 9 * T, 38 + T, 3);
      drawTile(s, x0, 38 + T, 6);
    },
  },
  {
    title: 'BUMPER CROP',
    lines: ['AFTER A HARVEST, PLANTS', 'LEFT HANGING SETTLE DOWN.', 'IF THAT FILLS A ROW, IT', 'IS HARVESTED TOO:', 'A BUMPER CROP! X2, X3...'],
    art: (s, frame) => {
      // Before: a sprout hanging over a gap in the bottom row.
      const ax = 14;
      miniBed(s, ax, 32, 5, 4);
      for (let i = 1; i < 5; i++) drawTile(s, ax + i * T, 32 + 3 * T, 7);
      planting(s, 1, 1, ax - T, 32); // vertical sprout in column 0, rows 0-2
      // Middle: it drops into the gap.
      arrow(s, 60, 44);
      // After: the bottom row is full and harvested again.
      const bx = 88;
      miniBed(s, bx, 32, 5, 4);
      drawTile(s, bx, 32 + T, 1);
      drawTile(s, bx, 32 + 2 * T, 1);
      for (let i = 0; i < 5; i++) {
        if (blinkOn(frame)) drawHarvestTile(s, bx + i * T, 32 + 3 * T);
        else drawTile(s, bx + i * T, 32 + 3 * T, i === 0 ? 1 : 7);
      }
      if (blinkOn(frame)) s.text('X2', bx + 44, 50, 3, 2);
    },
  },
  {
    title: 'WEEDS',
    lines: ['IN 2 PLAYER, WEEDS GROW', 'UP FROM THE SOIL.', 'EACH WEED ROW HAS ONE GAP:', 'FILL IT TO HARVEST THE ROW.'],
    art: (s, frame) => {
      const x0 = SCREEN_W / 2 - 40;
      const rise = Math.floor(frame / 30) % 3;
      miniBed(s, x0, 30, 10, 4);
      for (let r = 0; r <= rise; r++) {
        const gap = (r * 7 + 3) % 10;
        for (let i = 0; i < 10; i++) if (i !== gap) drawTile(s, x0 + i * T, 30 + (3 - r) * T, GARBAGE);
      }
      drawSoil(s, x0, 30 + 4 * T, 80);
    },
  },
  {
    title: 'VERSUS',
    lines: ['HARVEST 2+ ROWS AT ONCE,', 'OR A BUMPER CROP, TO SEND', 'WEEDS TO YOUR RIVAL.', 'FILL YOUR BED AND YOU LOSE.'],
    art: (s, frame) => {
      miniBed(s, 14, 34, 5, 4);
      miniBed(s, 106, 34, 5, 4);
      for (let i = 0; i < 5; i++) drawTile(s, 14 + i * T, 34 + 3 * T, i === 2 ? 6 : 7);
      for (let i = 0; i < 5; i++) if (i !== 1) drawTile(s, 106 + i * T, 34 + 3 * T, GARBAGE);
      const x = 64 + (Math.floor(frame / 6) % 4) * 3;
      drawTile(s, x, 46, GARBAGE);
      arrow(s, x + 12, 46);
    },
  },
  {
    title: 'TEAM',
    lines: ['CLEAR 100 ROWS TOGETHER', 'WHILE WEEDS KEEP RISING.', 'BIG HARVESTS PULL WEEDS', 'FROM YOUR PARTNER. 4 ROWS', 'OR X3 SLOWS THEIR PLANTS.', 'IF EITHER BED FILLS, BOTH LOSE.'],
    art: (s) => {
      miniBed(s, 30, 34, 4, 4);
      miniBed(s, 98, 34, 4, 4);
      planting(s, 4, 0, 30, 34);
      planting(s, 8, 0, 106, 42);
      s.textCentered('+', 80, 48, 3, 2);
    },
  },
  {
    title: 'BRIDGE',
    lines: ['YOUR BED IS ONE HALF OF A', 'DOUBLE-WIDE BED. A ROW IS', 'HARVESTED ONLY WHEN BOTH', 'HALVES ARE FULL. THE BAR', 'BY THE SEAM SHOWS HOW FULL', 'EACH OF THEIR ROWS IS.'],
    art: (s, frame) => {
      const x0 = SCREEN_W / 2 - 64;
      miniBed(s, x0, 38, 16, 3);
      for (let y = 38; y < 38 + 3 * T; y += 2) s.px(x0 + 64, y, 3);
      for (let i = 0; i < 16; i++) {
        if (blinkOn(frame)) drawHarvestTile(s, x0 + i * T, 38 + 2 * T);
        else drawTile(s, x0 + i * T, 38 + 2 * T, i < 8 ? 7 : 3);
      }
      s.text('YOU', x0 + 20, 30, 2);
      s.text('PARTNER', x0 + 82, 30, 2);
    },
  },
  {
    title: 'SEED PACKETS',
    lines: ['TEAM AND BRIDGE ONLY:', 'HARVEST 2+ ROWS AT ONCE', 'TO EARN A SEED PACKET.', 'PRESS SELECT TO SEND YOUR', 'FALLING PLANTING TO YOUR', 'PARTNER. IT IS THEIR NEXT.'],
    art: (s, frame) => {
      // A little seed packet.
      const px = 36;
      s.rect(px, 32, 22, 30, 0);
      s.frame(px, 32, 22, 30, 3);
      s.rect(px + 2, 34, 18, 4, 2);
      drawTile(s, px + 7, 42, 10);
      s.text('SEED', px + 4, 54, 3);
      const x = 66 + (Math.floor(frame / 6) % 4) * 3;
      arrow(s, x, 40);
      drawPieceCentered(s, 8, 118, 46);
    },
  },
];

export class HowToScene implements Scene {
  private page = 0;
  private frame = 0;

  constructor(private readonly app: App) {}

  update(f: Frame): Scene | void {
    this.frame++;
    const { app } = this;
    if (pressed(f, 'b') || pressed(f, 'start')) {
      app.sound.select();
      return app.makeTitle();
    }
    if (pressed(f, 'right') || pressed(f, 'a')) this.turn(1);
    if (pressed(f, 'left')) this.turn(-1);
  }

  render(s: Screen): void {
    const page = PAGES[this.page];
    drawPageFrame(s);
    s.textCentered(page.title, SCREEN_W / 2, 12, 3, 2);
    page.art(s, this.frame);
    page.lines.forEach((line, i) => s.text(line, 12, 74 + i * 8, 3));
    const nav = (this.page > 0 ? '< ' : '  ') + (this.page + 1) + '/' + PAGES.length + (this.page < PAGES.length - 1 ? ' >' : '  ');
    s.text(nav, 12, 125, 2);
    s.textRight('B: BACK', SCREEN_W - 12, 125, 2);
  }

  private turn(d: number): void {
    const next = this.page + d;
    if (next < 0 || next >= PAGES.length) return;
    this.page = next;
    this.frame = 0;
    this.app.sound.move();
  }
}
