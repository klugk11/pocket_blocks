/**
 * A 160x144, four-shade framebuffer, like the original handheld screen.
 * Everything is drawn into a byte array of shade indexes (0 = lightest,
 * 3 = darkest), then copied to the canvas once per frame.
 */
export const SCREEN_W = 160;
export const SCREEN_H = 144;

/** Four shades of green, lightest to darkest. */
export const PALETTE: [number, number, number][] = [
  [0xc6, 0xde, 0x8c],
  [0x8c, 0xad, 0x6b],
  [0x4a, 0x73, 0x52],
  [0x18, 0x38, 0x28],
];

/** 8x8 pattern: digits are shades, '.' is transparent. */
export type Pattern = string[];

export class Screen {
  readonly fb = new Uint8Array(SCREEN_W * SCREEN_H);
  private readonly image: ImageData;
  private readonly pixels: Uint32Array;
  private readonly colors: Uint32Array;

  constructor(private readonly ctx: CanvasRenderingContext2D) {
    this.image = ctx.createImageData(SCREEN_W, SCREEN_H);
    this.pixels = new Uint32Array(this.image.data.buffer);
    // ImageData is RGBA in memory; on little-endian devices (all phones) that's ABGR as a uint32.
    this.colors = new Uint32Array(PALETTE.map(([r, g, b]) => ((0xff << 24) | (b << 16) | (g << 8) | r) >>> 0));
  }

  clear(shade: number): void {
    this.fb.fill(shade);
  }

  px(x: number, y: number, shade: number): void {
    if (x >= 0 && y >= 0 && x < SCREEN_W && y < SCREEN_H) this.fb[y * SCREEN_W + x] = shade;
  }

  rect(x: number, y: number, w: number, h: number, shade: number): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, shade);
  }

  /** 1px outline. */
  frame(x: number, y: number, w: number, h: number, shade: number): void {
    this.rect(x, y, w, 1, shade);
    this.rect(x, y + h - 1, w, 1, shade);
    this.rect(x, y, 1, h, shade);
    this.rect(x + w - 1, y, 1, h, shade);
  }

  pattern(x: number, y: number, pat: Pattern): void {
    for (let j = 0; j < pat.length; j++) {
      const row = pat[j];
      for (let i = 0; i < row.length; i++) {
        const ch = row.charCodeAt(i);
        if (ch !== 46 /* '.' */) this.px(x + i, y + j, ch - 48);
      }
    }
  }

  text(s: string, x: number, y: number, shade = 3, scale = 1): void {
    let cx = x;
    for (const ch of s.toUpperCase()) {
      const glyph = FONT[ch];
      if (glyph) {
        for (let j = 0; j < 5; j++) {
          for (let i = 0; i < 3; i++) {
            if (glyph[j][i] === 'X') this.rect(cx + i * scale, y + j * scale, scale, scale, shade);
          }
        }
      }
      cx += 4 * scale;
    }
  }

  textWidth(s: string, scale = 1): number {
    return s.length === 0 ? 0 : (s.length * 4 - 1) * scale;
  }

  textCentered(s: string, centerX: number, y: number, shade = 3, scale = 1): void {
    this.text(s, Math.round(centerX - this.textWidth(s, scale) / 2), y, shade, scale);
  }

  textRight(s: string, rightX: number, y: number, shade = 3, scale = 1): void {
    this.text(s, rightX - this.textWidth(s, scale), y, shade, scale);
  }

  present(): void {
    const { fb, pixels, colors } = this;
    for (let i = 0; i < fb.length; i++) pixels[i] = colors[fb[i]];
    this.ctx.putImageData(this.image, 0, 0);
  }
}

/** Tiny 3x5 pixel font. */
const FONT: Record<string, string[]> = {
  A: ['.X.', 'X.X', 'XXX', 'X.X', 'X.X'],
  B: ['XX.', 'X.X', 'XX.', 'X.X', 'XX.'],
  C: ['.XX', 'X..', 'X..', 'X..', '.XX'],
  D: ['XX.', 'X.X', 'X.X', 'X.X', 'XX.'],
  E: ['XXX', 'X..', 'XX.', 'X..', 'XXX'],
  F: ['XXX', 'X..', 'XX.', 'X..', 'X..'],
  G: ['.XX', 'X..', 'X.X', 'X.X', '.XX'],
  H: ['X.X', 'X.X', 'XXX', 'X.X', 'X.X'],
  I: ['XXX', '.X.', '.X.', '.X.', 'XXX'],
  J: ['..X', '..X', '..X', 'X.X', '.X.'],
  K: ['X.X', 'X.X', 'XX.', 'X.X', 'X.X'],
  L: ['X..', 'X..', 'X..', 'X..', 'XXX'],
  M: ['X.X', 'XXX', 'XXX', 'X.X', 'X.X'],
  N: ['XX.', 'X.X', 'X.X', 'X.X', 'X.X'],
  O: ['.X.', 'X.X', 'X.X', 'X.X', '.X.'],
  P: ['XX.', 'X.X', 'XX.', 'X..', 'X..'],
  Q: ['.X.', 'X.X', 'X.X', 'XX.', '.XX'],
  R: ['XX.', 'X.X', 'XX.', 'X.X', 'X.X'],
  S: ['.XX', 'X..', '.X.', '..X', 'XX.'],
  T: ['XXX', '.X.', '.X.', '.X.', '.X.'],
  U: ['X.X', 'X.X', 'X.X', 'X.X', 'XXX'],
  V: ['X.X', 'X.X', 'X.X', 'X.X', '.X.'],
  W: ['X.X', 'X.X', 'XXX', 'XXX', 'X.X'],
  X: ['X.X', 'X.X', '.X.', 'X.X', 'X.X'],
  Y: ['X.X', 'X.X', '.X.', '.X.', '.X.'],
  Z: ['XXX', '..X', '.X.', 'X..', 'XXX'],
  '0': ['XXX', 'X.X', 'X.X', 'X.X', 'XXX'],
  '1': ['.X.', 'XX.', '.X.', '.X.', 'XXX'],
  '2': ['XX.', '..X', '.X.', 'X..', 'XXX'],
  '3': ['XX.', '..X', '.X.', '..X', 'XX.'],
  '4': ['X.X', 'X.X', 'XXX', '..X', '..X'],
  '5': ['XXX', 'X..', 'XX.', '..X', 'XX.'],
  '6': ['.XX', 'X..', 'XXX', 'X.X', 'XXX'],
  '7': ['XXX', '..X', '.X.', '.X.', '.X.'],
  '8': ['XXX', 'X.X', 'XXX', 'X.X', 'XXX'],
  '9': ['XXX', 'X.X', 'XXX', '..X', 'XX.'],
  '-': ['...', '...', 'XXX', '...', '...'],
  '!': ['.X.', '.X.', '.X.', '...', '.X.'],
  ':': ['...', '.X.', '...', '.X.', '...'],
  '.': ['...', '...', '...', '...', '.X.'],
  '/': ['..X', '..X', '.X.', 'X..', 'X..'],
  '<': ['..X', '.X.', 'X..', '.X.', '..X'],
  '>': ['X..', '.X.', '..X', '.X.', 'X..'],
  ',': ['...', '...', '...', '.X.', 'X..'],
  '+': ['...', '.X.', 'XXX', '.X.', '...'],
  '=': ['...', 'XXX', '...', 'XXX', '...'],
  '?': ['XX.', '..X', '.X.', '...', '.X.'],
  "'": ['.X.', '.X.', '...', '...', '...'],
  '(': ['..X', '.X.', '.X.', '.X.', '..X'],
  ')': ['X..', '.X.', '.X.', '.X.', 'X..'],
  ' ': ['...', '...', '...', '...', '...'],
};
