import { App, Frame, Scene, pressed } from '../app';
import { drawGame, drawPauseScreen, drawWellMessage } from '../draw';
import { Game, ROWS } from '../game';
import { randomSeed } from '../rng';
import { Screen } from '../screen';
import { CURTAIN_FRAMES_PER_ROW, menuLines, playEvents, readInput } from './common';

type State = 'playing' | 'paused' | 'over';

const PAUSE_ITEMS = ['CONTINUE', 'QUIT'];
const OVER_WAIT = ROWS * CURTAIN_FRAMES_PER_ROW + 30;

export class SoloScene implements Scene {
  private readonly game: Game;
  private state: State = 'playing';
  private pauseCursor = 0;
  private overFrame = 0;
  private newTop = false;

  constructor(private readonly app: App) {
    this.game = new Game(randomSeed(), app.startLevel);
  }

  onHidden(): void {
    if (this.state === 'playing') {
      this.state = 'paused';
      this.pauseCursor = 0;
    }
  }

  update(f: Frame): Scene | void {
    const { app, game } = this;
    if (pressed(f, 'select')) app.toggleSound();

    switch (this.state) {
      case 'playing':
        if (pressed(f, 'start')) {
          this.state = 'paused';
          this.pauseCursor = 0;
          app.sound.pause();
          return;
        }
        playEvents(app, game.step(readInput(f)));
        if (game.over) {
          this.state = 'over';
          this.newTop = app.submitScore(game.score);
        }
        return;

      case 'paused':
        if (pressed(f, 'up') || pressed(f, 'down')) {
          this.pauseCursor = 1 - this.pauseCursor;
          app.sound.select();
        }
        if (pressed(f, 'start') || pressed(f, 'a')) {
          if (this.pauseCursor === 1) {
            app.submitScore(game.score);
            return app.makeTitle();
          }
          this.state = 'playing';
          app.sound.pause();
        }
        if (pressed(f, 'b')) {
          this.state = 'playing';
          app.sound.pause();
        }
        return;

      case 'over':
        this.overFrame++;
        if (this.overFrame > OVER_WAIT && (pressed(f, 'start') || pressed(f, 'a'))) return app.makeTitle();
        return;
    }
  }

  render(s: Screen): void {
    const { game } = this;
    switch (this.state) {
      case 'playing':
        drawGame(s, game, 0);
        break;
      case 'paused':
        drawGame(s, game, 0);
        drawPauseScreen(s, menuLines(PAUSE_ITEMS, this.pauseCursor));
        break;
      case 'over': {
        const rows = Math.floor(this.overFrame / CURTAIN_FRAMES_PER_ROW);
        drawGame(s, game, rows);
        if (rows >= ROWS) {
          const lines = ['GAME OVER', '', 'SCORE', String(game.score)];
          if (this.newTop) lines.push('NEW TOP!');
          if (this.overFrame > OVER_WAIT) lines.push('', 'PRESS START');
          drawWellMessage(s, lines);
        }
        break;
      }
    }
  }
}
