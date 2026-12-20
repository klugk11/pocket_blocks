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
      this.cursor = (this.cursor + (pressed(f, 'up') ? 2 : 1)) % 3;
      app.sound.select();
    }
    if (pressed(f, 'left')) app.setStartLevel(app.startLevel - 1);
    if (pressed(f, 'right')) app.setStartLevel(app.startLevel + 1);
    if (pressed(f, 'start') || pressed(f, 'a')) {
      if (this.cursor === 2) {
        app.sound.select();
        return app.makeOptions();
      }
      app.sound.start();
      return this.cursor === 0 ? app.makeSolo() : app.makeVersus();
    }
  }

  render(s: Screen): void {
    const { app } = this;
    drawTitle(s, {
      topScore: app.topScore,
      startLevel: app.startLevel,
      frame: this.frame,
      cursor: this.cursor,
    });
  }
}
