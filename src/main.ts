import './style.css';
import { App, Scene } from './app';
import { Input } from './input';
import { firebaseConfig } from './net/firebase-config';
import { localFactory } from './net/local';
import { TransportFactory } from './net/transport';
import { HowToScene } from './scenes/howto';
import { OptionsScene } from './scenes/options';
import { SoloScene } from './scenes/solo';
import { TitleScene } from './scenes/title';
import { MatchScene } from './scenes/match';
import { SCREEN_H, SCREEN_W, Screen } from './screen';
import { checkForUpdate, reloadInto } from './update';

const STEP_MS = 1000 / 60;

const canvas = document.getElementById('screen') as HTMLCanvasElement;
const screenWrap = document.getElementById('screen-wrap') as HTMLElement;
const led = document.getElementById('led') as HTMLElement;
const ctx = canvas.getContext('2d', { alpha: false })!;
const screen = new Screen(ctx);

const input = new Input(
  document.getElementById('dpad') as HTMLElement,
  Array.from(document.querySelectorAll<HTMLElement>('[data-btn]')),
);

const app = new App();
app.makeTitle = () => new TitleScene(app);
app.makeSolo = () => new SoloScene(app);
app.makeVersus = () => new MatchScene(app);
app.makeOptions = () => new OptionsScene(app);
app.makeHowTo = () => new HowToScene(app);

// ?net=local links two tabs of one browser, for testing without a server.
if (new URLSearchParams(location.search).get('net') === 'local') app.netFactory = localFactory;
else if (firebaseConfig) app.netFactory = lazyFirebase(firebaseConfig);

/** Loads the Firebase code only when 2-player is actually used. */
function lazyFirebase(config: Record<string, string>): TransportFactory {
  let factory: Promise<TransportFactory> | null = null;
  const load = () => {
    if (!factory) factory = import('./net/firebase').then((m) => m.createFirebaseFactory(config));
    return factory;
  };
  return {
    host: (code) => load().then((f) => f.host(code)),
    join: (code) => load().then((f) => f.join(code)),
  };
}

let scene: Scene = app.makeTitle();
// In local test mode, expose the current scene for automated tests.
if (app.netFactory === localFactory) (window as unknown as { pbScene: () => Scene }).pbScene = () => scene;

// ---- side effects that must happen inside the tap itself -------------------

input.onPress = () => {
  app.sound.unlock();
  app.vibrate(8);
};

// Stop iOS from scrolling, zooming or showing callouts while playing.
document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    input.releaseAll();
    scene.onHidden?.();
  } else {
    lookForUpdate();
  }
});

// ---- automatic updates: only ever reload on the title screen -------------

let pendingUpdate: string | null = null;

function lookForUpdate(): void {
  void checkForUpdate().then((id) => {
    if (id) pendingUpdate = id;
  });
}
lookForUpdate();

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
  // Schedule the next frame first, so one unexpected error can't freeze the game for good.
  requestAnimationFrame(loop);
  try {
    while (acc >= STEP_MS) {
      const next = scene.update({ presses: input.takePresses(), input });
      if (next) scene = next;
      acc -= STEP_MS;
    }
    app.music.update(scene.music ? scene.music() : null);
    scene.render(screen);
    screen.present();
    // Never interrupt a game: apply an update only while on the title screen.
    if (pendingUpdate && scene instanceof TitleScene) {
      const id = pendingUpdate;
      pendingUpdate = null;
      reloadInto(id);
    }
  } catch (err) {
    acc = 0;
    console.error(err);
  }
}

led.classList.add('on');
requestAnimationFrame(loop);
