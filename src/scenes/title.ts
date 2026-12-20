import { App, Frame, Scene, pressed } from '../app';
import { drawTitle } from '../draw';
import { Screen } from '../screen';

export class TitleScene implements Scene {
  private frame = 0;
  private cursor = 0;

  constructor(private readonly app: App) {}

  update(f: Frame): Scene | void {
    this.frame++;
    const { app } = this;
    if (pressed(f, 'up') || pressed(f, 'down')) {
      this.cursor = 1 - this.cursor;
      app.sound.select();
    }
    if (pressed(f, 'left')) app.setStartLevel(app.startLevel - 1);
    if (pressed(f, 'right')) app.setStartLevel(app.startLevel + 1);
    if (pressed(f, 'select')) app.toggleSound();
    if (pressed(f, 'start') || pressed(f, 'a')) {
      app.sound.start();
      return this.cursor === 0 ? app.makeSolo() : app.makeVersus();
    }
  }

  render(s: Screen): void {
    const { app } = this;
    drawTitle(s, {
      topScore: app.topScore,
      startLevel: app.startLevel,
      soundOn: app.sound.enabled,
      frame: this.frame,
      cursor: this.cursor,
    });
  }
}
