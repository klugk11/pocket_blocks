import { App, Frame, Scene, pressed } from '../app';
import { drawCode, drawGame, drawPage, drawWellMessage } from '../draw';
import { COLS, Game, NO_INPUT } from '../game';
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  NetMessage,
  PROTOCOL_VERSION,
  Transport,
  randomCode,
} from '../net/transport';
import { randomSeed } from '../rng';
import { MusicMode } from '../music';
import { Screen } from '../screen';
import { DANGER_HEIGHT, menuLines, playEvents, readInput } from './common';

type State =
  | 'menu' // HOST / JOIN / BACK
  | 'nonet' // online play not configured
  | 'connecting' // waiting for the transport to open
  | 'hosting' // showing our code, waiting for player 2
  | 'entering' // typing a code to join
  | 'joining' // joined, waiting for the host to start
  | 'error' // something went wrong; message shown
  | 'countdown' // 3-2-1 before a round
  | 'playing'
  | 'result' // round over: win or lose, rematch?
  | 'lost'; // connection lost or rival left

const MENU_ITEMS = ['HOST GAME', 'JOIN GAME', 'BACK'];
const QUIT_ITEMS = ['CONTINUE', 'QUIT'];
/** Lines cleared at once -> rows sent to the rival. */
const GARBAGE_FOR_LINES = [0, 0, 1, 2, 4];
const COUNTDOWN_FRAMES = 150;
const PING_EVERY = 60;
/** No message for this long (6 s) means the other phone is gone. */
const LINK_TIMEOUT = 360;
const JOIN_TIMEOUT = 480;

export class VersusScene implements Scene {
  private state: State;
  private frame = 0;
  private menuCursor = 0;
  private codeChars = [0, 0, 0, 0];
  private codeCursor = 0;
  private message: string[] = [];

  private net: Transport | null = null;
  private connected = false;
  private lastHeard = 0;
  private lastPing = 0;
  private stateStart = 0;

  private game: Game | null = null;
  private round = 0;
  private level = 0;
  private rivalHeight = 0;
  private sentHeight = -1;
  private wins = 0;
  private losses = 0;
  private won = false;
  private myReady = false;
  private rivalReady = false;
  private quitMenu = false;
  private quitCursor = 0;
  private lostReason = '';

  constructor(private readonly app: App) {
    this.state = app.netFactory ? 'menu' : 'nonet';
  }

  // ---------------------------------------------------------------- update

  update(f: Frame): Scene | void {
    this.frame++;
    const { app } = this;
    if (pressed(f, 'select')) app.toggleMusic();

    if (this.connected) {
      if (this.frame - this.lastPing >= PING_EVERY) {
        this.send({ t: 'ping' });
        this.lastPing = this.frame;
      }
      if (this.frame - this.lastHeard > LINK_TIMEOUT && this.state !== 'lost') {
        this.loseLink('LINK LOST');
      }
    }

    switch (this.state) {
      case 'nonet':
        if (pressed(f, 'a') || pressed(f, 'b') || pressed(f, 'start')) return app.makeTitle();
        return;

      case 'menu':
        if (pressed(f, 'up')) this.moveMenu(-1);
        if (pressed(f, 'down')) this.moveMenu(1);
        if (pressed(f, 'b')) return app.makeTitle();
        if (pressed(f, 'a') || pressed(f, 'start')) {
          app.sound.select();
          if (this.menuCursor === 0) this.startHosting();
          else if (this.menuCursor === 1) this.setState('entering');
          else return app.makeTitle();
        }
        return;

      case 'connecting':
        if (pressed(f, 'b')) this.backToMenu();
        return;

      case 'hosting':
        if (pressed(f, 'b')) this.backToMenu();
        return;

      case 'entering':
        return this.updateCodeEntry(f);

      case 'joining':
        if (pressed(f, 'b')) this.backToMenu();
        else if (this.frame - this.stateStart > JOIN_TIMEOUT) {
          this.closeNet();
          this.showError(['NO GAME FOUND', 'WITH THAT CODE']);
        }
        return;

      case 'error':
        if (pressed(f, 'a') || pressed(f, 'b') || pressed(f, 'start')) this.backToMenu();
        return;

      case 'countdown':
        if (this.frame - this.stateStart >= COUNTDOWN_FRAMES) {
          this.setState('playing');
          app.sound.start();
        } else if ((this.frame - this.stateStart) % 50 === 0) {
          app.sound.select();
        }
        return;

      case 'playing':
        return this.updatePlaying(f);

      case 'result':
        if (pressed(f, 'b')) return this.leave();
        if ((pressed(f, 'start') || pressed(f, 'a')) && !this.myReady) {
          this.myReady = true;
          this.send({ t: 'ready' });
          app.sound.select();
          this.maybeStartRound();
        }
        return;

      case 'lost':
        if (pressed(f, 'a') || pressed(f, 'b') || pressed(f, 'start')) return this.leave();
        return;
    }
  }

  music(): MusicMode {
    if (this.state !== 'playing' || !this.game) return null;
    return this.game.stackHeight() >= DANGER_HEIGHT ? 'danger' : 'normal';
  }

  onHidden(): void {
    // Can't pause an online match; the other phone will see the link drop.
  }

  private updatePlaying(f: Frame): Scene | void {
    const { app } = this;
    const game = this.game!;

    if (pressed(f, 'start')) {
      this.quitMenu = !this.quitMenu;
      this.quitCursor = 0;
      app.sound.pause();
    } else if (this.quitMenu) {
      if (pressed(f, 'up') || pressed(f, 'down')) {
        this.quitCursor = 1 - this.quitCursor;
        app.sound.select();
      }
      if (pressed(f, 'b')) this.quitMenu = false;
      if (pressed(f, 'a')) {
        if (this.quitCursor === 1) return this.leave();
        this.quitMenu = false;
      }
    }

    // The game keeps running under the quit menu: there's no pausing online.
    const events = game.step(this.quitMenu ? NO_INPUT : readInput(f));
    playEvents(app, events);

    for (const e of events) {
      if (e.type === 'clear') {
        const rows = GARBAGE_FOR_LINES[e.lines];
        if (rows > 0) {
          const hole = Math.floor(Math.random() * COLS);
          this.send({ t: 'garbage', holes: new Array<number>(rows).fill(hole) });
        }
      }
    }

    const h = game.stackHeight();
    if (h !== this.sentHeight) {
      this.sentHeight = h;
      this.send({ t: 'height', h });
    }

    if (game.over) {
      this.send({ t: 'over', round: this.round });
      this.losses++;
      this.endRound(false);
    }
  }

  private updateCodeEntry(f: Frame): void {
    const { app } = this;
    const n = CODE_ALPHABET.length;
    const c = this.codeCursor;
    if (pressed(f, 'up')) this.codeChars[c] = (this.codeChars[c] + 1) % n;
    if (pressed(f, 'down')) this.codeChars[c] = (this.codeChars[c] + n - 1) % n;
    if (pressed(f, 'up') || pressed(f, 'down')) app.sound.move();
    if (pressed(f, 'right') && c < CODE_LENGTH - 1) this.codeCursor++;
    if (pressed(f, 'left') && c > 0) this.codeCursor--;
    if (pressed(f, 'b')) {
      if (c > 0) this.codeCursor--;
      else this.backToMenu();
      return;
    }
    if (pressed(f, 'a') && c < CODE_LENGTH - 1) {
      this.codeCursor++;
      app.sound.select();
      return;
    }
    if (pressed(f, 'start') || pressed(f, 'a')) {
      app.sound.select();
      this.startJoining(this.codeChars.map((i) => CODE_ALPHABET[i]).join(''));
    }
  }

  private moveMenu(d: number): void {
    this.menuCursor = (this.menuCursor + d + MENU_ITEMS.length) % MENU_ITEMS.length;
    this.app.sound.select();
  }

  // ---------------------------------------------------------------- network

  private startHosting(): void {
    const code = randomCode();
    this.setState('connecting');
    this.app
      .netFactory!.host(code)
      .then((t) => {
        if (this.state !== 'connecting') return t.close(); // cancelled meanwhile
        this.attach(t);
        this.setState('hosting');
      })
      .catch((err: unknown) => this.showError(['COULD NOT', 'CREATE GAME', errorText(err)]));
  }

  private startJoining(code: string): void {
    if (this.state !== 'entering') return;
    this.setState('connecting');
    this.app
      .netFactory!.join(code)
      .then((t) => {
        if (this.state !== 'connecting') return t.close();
        this.attach(t);
        this.setState('joining');
        this.send({ t: 'hello', v: PROTOCOL_VERSION });
      })
      .catch((err: unknown) => this.showError(['COULD NOT JOIN', errorText(err)]));
  }

  private attach(t: Transport): void {
    this.net = t;
    t.onMessage = (msg) => this.receive(msg);
    t.onError = (reason) => this.loseLink(reason.toUpperCase().slice(0, 16));
  }

  private send(msg: NetMessage): void {
    this.net?.send(msg);
  }

  private receive(msg: NetMessage): void {
    this.lastHeard = this.frame;
    const role = this.net?.role;

    switch (msg.t) {
      case 'hello':
        if (role !== 'host' || this.state !== 'hosting') return;
        this.connected = true;
        this.app.sound.start();
        this.app.vibrate(40);
        this.round = 0;
        this.beginRound(randomSeed(), this.app.startLevel, 1, true);
        return;

      case 'start':
        if (role !== 'guest' || msg.round <= this.round) return;
        if (this.state === 'joining') {
          this.app.sound.start();
          this.app.vibrate(40);
        }
        this.connected = true;
        this.beginRound(msg.seed, msg.level, msg.round, false);
        return;

      case 'garbage':
        if (this.state === 'playing' || this.state === 'countdown') this.game?.queueGarbage(msg.holes);
        return;

      case 'height':
        this.rivalHeight = msg.h;
        return;

      case 'over':
        if (msg.round !== this.round || this.state !== 'playing') return;
        this.wins++;
        this.endRound(true);
        return;

      case 'ready':
        this.rivalReady = true;
        this.maybeStartRound();
        return;

      case 'bye':
        if (this.state === 'playing') this.wins++;
        this.loseLink('RIVAL LEFT');
        return;

      case 'ping':
        return;
    }
  }

  /** Host starts the next round once both players pressed Start. */
  private maybeStartRound(): void {
    if (this.net?.role === 'host' && this.state === 'result' && this.myReady && this.rivalReady) {
      this.beginRound(randomSeed(), this.level, this.round + 1, true);
    }
  }

  private beginRound(seed: number, level: number, round: number, announce: boolean): void {
    if (announce) this.send({ t: 'start', seed, level, round });
    this.round = round;
    this.level = level;
    this.game = new Game(seed, level);
    this.rivalHeight = 0;
    this.sentHeight = -1;
    this.myReady = false;
    this.rivalReady = false;
    this.quitMenu = false;
    this.lastHeard = this.frame;
    this.setState('countdown');
  }

  private endRound(won: boolean): void {
    this.won = won;
    this.quitMenu = false;
    this.setState('result');
    if (won) {
      this.app.sound.levelUp();
      this.app.vibrate([40, 60, 40]);
    }
  }

  private loseLink(reason: string): void {
    this.lostReason = reason;
    this.closeNet();
    this.setState('lost');
  }

  private closeNet(): void {
    this.connected = false;
    if (this.net) {
      this.net.onMessage = null;
      this.net.onError = null;
      this.net.close();
      this.net = null;
    }
  }

  private leave(): Scene {
    this.send({ t: 'bye' });
    this.closeNet();
    return this.app.makeTitle();
  }

  private backToMenu(): void {
    this.send({ t: 'bye' });
    this.closeNet();
    this.setState('menu');
  }

  private showError(lines: string[]): void {
    this.message = lines;
    this.setState('error');
  }

  private setState(s: State): void {
    this.state = s;
    this.stateStart = this.frame;
  }

  // ---------------------------------------------------------------- render

  render(s: Screen): void {
    const blink = Math.floor(this.frame / 30) % 2 === 0;
    switch (this.state) {
      case 'nonet':
        drawPage(s, '2 PLAYER', ['ONLINE PLAY', 'IS NOT SET UP', 'YET', '', 'B: BACK']);
        return;
      case 'menu':
        drawPage(s, '2 PLAYER', menuLines(MENU_ITEMS, this.menuCursor), 50);
        return;
      case 'connecting':
        drawPage(s, '2 PLAYER', ['CONNECTING' + '...'.slice(0, (this.frame >> 4) % 4), '', '', 'B: CANCEL']);
        return;
      case 'hosting':
        drawPage(s, 'HOST GAME', ['YOUR CODE:'], 34);
        drawCode(s, this.net?.code ?? '', 48);
        s.textCentered(blink ? 'WAITING FOR' : '', 80, 90, 3);
        s.textCentered(blink ? 'PLAYER 2' : '', 80, 100, 3);
        s.textCentered('B: CANCEL', 80, 124, 2);
        return;
      case 'entering': {
        drawPage(s, 'JOIN GAME', ['ENTER CODE:'], 34);
        const code = this.codeChars.map((i) => CODE_ALPHABET[i]).join('');
        drawCode(s, code, 48, this.codeCursor, blink);
        s.textCentered('UP/DOWN: CHANGE', 80, 88, 2);
        s.textCentered('A: NEXT  B: BACK', 80, 100, 2);
        s.textCentered('START: JOIN', 80, 112, 3);
        return;
      }
      case 'joining':
        drawPage(s, 'JOIN GAME', ['JOINING' + '...'.slice(0, (this.frame >> 4) % 4), '', '', 'B: CANCEL'], 50);
        return;
      case 'error':
        drawPage(s, 'OOPS', [...this.message, '', 'A: OK'], 44);
        return;
      default:
        break;
    }

    // In-game states.
    const game = this.game;
    if (!game) {
      drawPage(s, '2 PLAYER', [this.lostReason, '', 'A: OK'], 50);
      return;
    }
    const panel = { rivalHeight: this.rivalHeight, wins: this.wins, losses: this.losses };
    drawGame(s, game, 0, panel);

    switch (this.state) {
      case 'countdown': {
        const n = 3 - Math.floor((this.frame - this.stateStart) / 50);
        drawWellMessage(s, ['ROUND ' + this.round, '', 'READY', '', String(Math.max(n, 1))]);
        return;
      }
      case 'playing':
        if (this.quitMenu) drawWellMessage(s, ['LEAVE MATCH?', '', ...menuLines(QUIT_ITEMS, this.quitCursor)]);
        return;
      case 'result': {
        const lines = [this.won ? 'YOU WIN!' : 'YOU LOSE', '', this.wins + ' - ' + this.losses, ''];
        if (this.myReady) lines.push(this.rivalReady ? 'STARTING' : 'WAITING...');
        else lines.push('START: AGAIN', this.rivalReady ? 'RIVAL READY!' : 'B: QUIT');
        drawWellMessage(s, lines);
        return;
      }
      case 'lost':
        drawWellMessage(s, [this.lostReason, '', this.wins + ' - ' + this.losses, '', 'A: OK']);
        return;
    }
  }
}

/** Short, screen-sized version of an error. */
function errorText(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return text.toUpperCase().slice(0, 16);
}
