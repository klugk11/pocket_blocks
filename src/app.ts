import { Button, Input } from './input';
import { Music, MusicMode } from './music';
import { TransportFactory } from './net/transport';
import { Screen } from './screen';
import { Sound } from './sound';
import { load, save } from './storage';

/** What a scene gets each frame. */
export interface Frame {
  presses: Button[];
  input: Input;
}

/** One screen of the app (title, solo game, 2-player). */
export interface Scene {
  /** Return a different scene to switch to it. */
  update(f: Frame): Scene | void;
  render(s: Screen): void;
  /** Called when the app is backgrounded (phone locked, app switched). */
  onHidden?(): void;
  /** Whether background music should play right now (null = silence). */
  music?(): MusicMode;
}

export function pressed(f: Frame, b: Button): boolean {
  return f.presses.indexOf(b) !== -1;
}

/** Settings and services shared by every scene. */
export class App {
  readonly sound: Sound;
  readonly music: Music;
  topScore: number;
  startLevel: number;
  /** How the phones talk to each other; null until online play is set up. */
  netFactory: TransportFactory | null = null;

  // Scene constructors, filled in by main.ts (avoids circular imports).
  makeTitle!: () => Scene;
  makeSolo!: () => Scene;
  makeVersus!: () => Scene;
  makeOptions!: () => Scene;
  makeHowTo!: () => Scene;

  constructor() {
    this.sound = new Sound(load('pb.sound') !== '0');
    // Music starts switched off until turned on in Options or the pause menu.
    this.music = new Music(this.sound, load('pb.music') === '1');
    this.topScore = Number(load('pb.top') ?? 0) || 0;
    this.startLevel = clampLevel(Number(load('pb.level') ?? 0));
  }

  setStartLevel(level: number): void {
    this.startLevel = clampLevel(level);
    save('pb.level', String(this.startLevel));
    this.sound.select();
  }

  /** Returns true if this is a new top score. */
  submitScore(score: number): boolean {
    if (score <= this.topScore) return false;
    this.topScore = score;
    save('pb.top', String(score));
    return true;
  }

  toggleSound(): void {
    this.sound.enabled = !this.sound.enabled;
    save('pb.sound', this.sound.enabled ? '1' : '0');
    this.sound.select();
  }

  toggleMusic(): void {
    this.music.enabled = !this.music.enabled;
    save('pb.music', this.music.enabled ? '1' : '0');
    this.sound.select();
  }

  vibrate(pattern: number | number[]): void {
    if (navigator.vibrate) navigator.vibrate(pattern);
  }
}

function clampLevel(n: number): number {
  return Math.max(0, Math.min(9, Math.floor(n) || 0));
}
