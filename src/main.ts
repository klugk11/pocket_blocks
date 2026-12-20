import './style.css';
import { drawGame, drawPauseScreen, drawTitle, drawWellMessage } from './draw';
import { Game, GameEvent, InputFrame, ROWS } from './game';
import { Button, Input } from './input';
import { randomSeed } from './rng';
import { SCREEN_H, SCREEN_W, Screen } from './screen';
import { Sound } from './sound';
import { load, save } from './storage';

type Mode = 'title' | 'playing' | 'paused' | 'over';

const STEP_MS = 1000 / 60;
const CURTAIN_FRAMES_PER_ROW = 3;

const canvas = document.getElementById('screen') as HTMLCanvasElement;
const screenWrap = document.getElementById('screen-wrap') as HTMLElement;
const led = document.getElementById('led') as HTMLElement;
const ctx = canvas.getContext('2d', { alpha: false })!;
const screen = new Screen(ctx);

const sound = new Sound(load('pb.sound') !== '0');
const input = new Input(
  document.getElementById('dpad') as HTMLElement,
  Array.from(document.querySelectorAll<HTMLElement>('[data-btn]')),
);

let mode: Mode = 'title';
let game: Game | null = null;
let titleFrame = 0;
let overFrame = 0;
let startLevel = clampLevel(Number(load('pb.level') ?? 0));
let topScore = Number(load('pb.top') ?? 0) || 0;

// ---- input side effects that must happen inside the tap itself -----------

input.onPress = () => {
  sound.unlock();
  if (navigator.vibrate) navigator.vibrate(8);
};

// Stop iOS from scrolling, zooming or showing callouts while playing.
document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    input.releaseAll();
    if (mode === 'playing') mode = 'paused';
  }
});

// ---- update -----------------------------------------------------------------

function update(): void {
  const presses = input.takePresses();
  const pressed = (b: Button) => presses.indexOf(b) !== -1;

  switch (mode) {
    case 'title': {
      titleFrame++;
      if (pressed('left')) setStartLevel(startLevel - 1);
      if (pressed('right')) setStartLevel(startLevel + 1);
      if (pressed('select')) toggleSound();
      if (pressed('start') || pressed('a')) {
        game = new Game(randomSeed(), startLevel);
        mode = 'playing';
        sound.start();
      }
      break;
    }
    case 'playing': {
      if (pressed('start')) {
        mode = 'paused';
        sound.pause();
        break;
      }
      if (pressed('select')) toggleSound();
      const frame: InputFrame = {
        left: input.isHeld('left'),
        right: input.isHeld('right'),
        down: input.isHeld('down'),
        a: input.isHeld('a'),
        b: input.isHeld('b'),
      };
      handleEvents(game!.step(frame));
      if (game!.over) {
        mode = 'over';
        overFrame = 0;
        if (game!.score > topScore) {
          topScore = game!.score;
          save('pb.top', String(topScore));
        }
      }
      break;
    }
    case 'paused': {
      if (pressed('start')) {
        mode = 'playing';
        sound.pause();
      }
      if (pressed('select')) toggleSound();
      break;
    }
    case 'over': {
      overFrame++;
      const curtainDone = overFrame > ROWS * CURTAIN_FRAMES_PER_ROW + 30;
      if (curtainDone && (pressed('start') || pressed('a'))) {
        mode = 'title';
        titleFrame = 0;
      }
      break;
    }
  }
}

function handleEvents(events: GameEvent[]): void {
  for (const e of events) {
    switch (e.type) {
      case 'move':
        sound.move();
        break;
      case 'rotate':
        sound.rotate();
        break;
      case 'lock':
        sound.lock();
        break;
      case 'clear':
        sound.clear(e.lines);
        if (navigator.vibrate) navigator.vibrate(e.lines >= 4 ? [30, 40, 30, 40, 60] : 25);
        break;
      case 'levelup':
        sound.levelUp();
        break;
      case 'gameover':
        sound.gameOver();
        if (navigator.vibrate) navigator.vibrate(200);
        break;
    }
  }
}

function setStartLevel(level: number): void {
  startLevel = clampLevel(level);
  save('pb.level', String(startLevel));
  sound.select();
}

function clampLevel(n: number): number {
  return Math.max(0, Math.min(9, Math.floor(n) || 0));
}

function toggleSound(): void {
  sound.enabled = !sound.enabled;
  save('pb.sound', sound.enabled ? '1' : '0');
  sound.select();
}

// ---- render -----------------------------------------------------------------

function render(): void {
  switch (mode) {
    case 'title':
      drawTitle(screen, { topScore, startLevel, soundOn: sound.enabled, frame: titleFrame });
      break;
    case 'playing':
      drawGame(screen, game!, 0);
      break;
    case 'paused':
      drawGame(screen, game!, 0);
      drawPauseScreen(screen);
      break;
    case 'over': {
      const rows = Math.floor(overFrame / CURTAIN_FRAMES_PER_ROW);
      drawGame(screen, game!, rows);
      if (rows >= ROWS) {
        const lines = ['GAME OVER', '', 'SCORE', String(game!.score)];
        if (game!.score > 0 && game!.score === topScore) lines.push('NEW TOP!');
        if (overFrame > ROWS * CURTAIN_FRAMES_PER_ROW + 30) lines.push('', 'PRESS START');
        drawWellMessage(screen, lines);
      }
      break;
    }
  }
  screen.present();
}

// ---- sizing: whole-number scaling keeps every pixel square and sharp -------

function fit(): void {
  const dpr = window.devicePixelRatio || 1;
  const w = screenWrap.clientWidth;
  const h = screenWrap.clientHeight;
  const scale = Math.max(1, Math.floor(Math.min((w * dpr) / SCREEN_W, (h * dpr) / SCREEN_H)));
  const cssW = (SCREEN_W * scale) / dpr;
  const cssH = (SCREEN_H * scale) / dpr;
  canvas.style.width = cssW + 'px';
  canvas.style.height = cssH + 'px';
  canvas.style.left = Math.round((w - cssW) / 2) + 'px';
  canvas.style.top = Math.round((h - cssH) / 2) + 'px';
}

window.addEventListener('resize', fit);
window.addEventListener('orientationchange', () => setTimeout(fit, 200));
fit();

// ---- main loop: fixed 60 updates per second, whatever the display rate ----

let last = performance.now();
let acc = 0;
function loop(now: number): void {
  acc += Math.min(now - last, 250);
  last = now;
  while (acc >= STEP_MS) {
    update();
    acc -= STEP_MS;
  }
  render();
  requestAnimationFrame(loop);
}

led.classList.add('on');
requestAnimationFrame(loop);
