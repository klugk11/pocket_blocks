import { App, Frame, Scene, pressed } from '../app';
import { drawPage } from '../draw';
import { MusicMode } from '../music';
import { Screen } from '../screen';
import { menuLines } from './common';

export class OptionsScene implements Scene {
  private cursor = 0;

  constructor(private readonly app: App) {}

  update(f: Frame): Scene | void {
    const { app } = this;
    if (pressed(f, 'up')) this.move(-1);
    if (pressed(f, 'down')) this.move(1);
    if (pressed(f, 'b')) return app.makeTitle();
    const change = pressed(f, 'a') || pressed(f, 'start') || pressed(f, 'left') || pressed(f, 'right');
    if (change) {
      if (this.cursor === 0) app.toggleSound();
      else if (this.cursor === 1) app.toggleMusic();
      else if (pressed(f, 'a') || pressed(f, 'start')) return app.makeTitle();
    }
  }

  /** Play the music here so it can be heard while switching it on. */
  music(): MusicMode {
    return 'normal';
  }

  render(s: Screen): void {
    const { app } = this;
    const items = ['SOUND FX: ' + onOff(app.sound.enabled), 'MUSIC:    ' + onOff(app.music.enabled), 'BACK'];
    drawPage(s, 'OPTIONS', [...menuLines(items, this.cursor), '', '', 'A: CHANGE  B: BACK'], 44);
  }

  private move(d: number): void {
    this.cursor = (this.cursor + d + 3) % 3;
    this.app.sound.select();
  }
}

function onOff(on: boolean): string {
  return on ? 'ON' : 'OFF';
}
