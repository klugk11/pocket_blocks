import { App, Frame } from '../app';
import { GameEvent, InputFrame } from '../game';

export const CURTAIN_FRAMES_PER_ROW = 3;

export function readInput(f: Frame): InputFrame {
  return {
    left: f.input.isHeld('left'),
    right: f.input.isHeld('right'),
    down: f.input.isHeld('down'),
    a: f.input.isHeld('a'),
    b: f.input.isHeld('b'),
  };
}

/** Sounds and vibration for things that happened in the game. */
export function playEvents(app: App, events: GameEvent[]): void {
  for (const e of events) {
    switch (e.type) {
      case 'move':
        app.sound.move();
        break;
      case 'rotate':
        app.sound.rotate();
        break;
      case 'lock':
        app.sound.lock();
        break;
      case 'clear':
        if (e.chain >= 2) {
          app.sound.chain(e.chain);
          app.vibrate([30, 30, 30, 30, 30 * e.chain]);
        } else {
          app.sound.clear(e.lines);
          app.vibrate(e.lines >= 4 ? [30, 40, 30, 40, 60] : 25);
        }
        break;
      case 'settle':
        app.sound.settle();
        break;
      case 'levelup':
        app.sound.levelUp();
        break;
      case 'gameover':
        app.sound.gameOver();
        app.vibrate(200);
        break;
    }
  }
}

/** A two-item menu: returns the lines to draw with a cursor on the chosen one. */
export function menuLines(items: string[], cursor: number): string[] {
  const width = Math.max(...items.map((i) => i.length));
  return items.map((item, i) => {
    let line = (i === cursor ? '> ' : '  ') + item;
    while (line.length < width + 2) line += ' ';
    return line;
  });
}

/** Stack height (rows) at which the music speeds up. */
export const DANGER_HEIGHT = 12;
