import { App, Frame, Scene, pressed } from '../app';
import { BridgeLink } from '../bridge';
import {
  SidePanel,
  bedCenterX,
  drawBanner,
  drawBridge,
  drawBridgeMessage,
  drawCode,
  drawGame,
  drawPage,
  drawWellMessage,
} from '../draw';
import { COLS, Game, GameEvent, NO_INPUT, ROWS } from '../game';
import { MusicMode } from '../music';
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  MatchMode,
  NetMessage,
  PROTOCOL_VERSION,
  Transport,
  randomCode,
} from '../net/transport';
import { Cell, PieceType } from '../pieces';
import { randomSeed } from '../rng';
import { Screen } from '../screen';
import { load, save } from '../storage';
import { CURTAIN_FRAMES_PER_ROW, DANGER_HEIGHT, menuLines, playEvents, readInput } from './common';

type State =
  | 'menu' // HOST / JOIN / BACK
  | 'pickmode' // host chooses VERSUS / TEAM / BRIDGE
  | 'nonet' // online play not configured
  | 'connecting' // waiting for the transport to open
  | 'hosting' // showing our code, waiting for player 2
  | 'entering' // typing a code to join
  | 'joining' // joined, waiting for the host to start
  | 'error' // something went wrong; message shown
  | 'countdown' // 3-2-1 before a round
  | 'playing'
  | 'result' // round over, rematch?
  | 'lost'; // connection lost or the other player left

const MENU_ITEMS = ['HOST GAME', 'JOIN GAME', 'BACK'];
const MODES: MatchMode[] = ['versus', 'team', 'bridge'];
const MODE_NAMES: Record<MatchMode, string> = { versus: 'VERSUS', team: 'TEAM', bridge: 'BRIDGE' };
const MODE_HELP: Record<MatchMode, string[]> = {
  versus: ['BATTLE EACH OTHER.', 'CLEARS SEND JUNK', 'TO YOUR RIVAL.'],
  team: ['SURVIVE TOGETHER.', 'CLEAR 100 LINES.', 'CLEARS HELP YOUR', 'PARTNER.'],
  bridge: ['ONE WIDE WELL.', 'A ROW CLEARS WHEN', 'BOTH HALVES', 'ARE FULL.'],
};
const QUIT_ITEMS = ['CONTINUE', 'QUIT'];

/** Versus: rows harvested at once -> weed rows sent to the rival (plus one per bumper-crop step). */
const GARBAGE_FOR_LINES = [0, 0, 1, 2, 4, 5];
/** Team: lines needed to win, together. */
const TEAM_GOAL = 100;
/** Team: junk rows rise every 20 s at first, down to every 6 s. */
const PRESSURE_START = 1200;
const PRESSURE_MIN = 360;
/** Team: a 4-line clear slows the partner's pieces for 10 s. */
const SLOW_FRAMES = 600;

/** Seed packets: most you can hold, and how long a note stays on screen. */
const MAX_SEEDS = 3;
const BANNER_FRAMES = 75;

const COUNTDOWN_FRAMES = 150;
const FLASH_FRAMES = 28;
const PING_EVERY = 60;
/** No message for this long (6 s) means the other phone is gone. */
const LINK_TIMEOUT = 360;
const JOIN_TIMEOUT = 480;
const OVER_WAIT = ROWS * CURTAIN_FRAMES_PER_ROW;

type Outcome = 'win' | 'lose' | 'teamwin' | 'teamlose';

export class MatchScene implements Scene {
  private state: State;
  private frame = 0;
  private menuCursor = 0;
  private modeCursor = 0;
  private codeChars = [0, 0, 0, 0];
  private codeCursor = 0;
  private message: string[] = [];

  private net: Transport | null = null;
  private connected = false;
  private lastHeard = 0;
  private lastPing = 0;
  private stateStart = 0;

  private mode: MatchMode = 'versus';
  private game: Game | null = null;
  private round = 0;
  private level = 0;
  private otherHeight = 0;
  private sentHeight = -1;
  private wins = 0;
  private losses = 0;
  private outcome: Outcome = 'lose';
  private reason: string[] = [];
  private myReady = false;
  private otherReady = false;
  private quitMenu = false;
  private quitCursor = 0;
  private lostReason = '';
  /** Kept after the link closes, so Bridge still draws on the right side. */
  private isGuest = false;

  // Team
  private partnerLines = 0;
  private pressure = 0;
  // Bridge
  private link: BridgeLink | null = null;
  private flashRows: number[] = [];
  private flashTimer = 0;
  private bridgeBest = Number(load('pb.bridgeBest') ?? 0) || 0;
  // Seed packets (Team and Bridge)
  private seeds = 0;
  private banner: string[] = [];
  private bannerTimer = 0;
  private newBest = false;

  constructor(private readonly app: App) {
    this.state = app.netFactory ? 'menu' : 'nonet';
  }

  // ================================================================ update

  update(f: Frame): Scene | void {
    this.frame++;
    const { app } = this;
    // In a co-op round Select sends a seed packet; everywhere else it toggles music.
    if (pressed(f, 'select')) {
      if (this.state === 'playing' && this.mode !== 'versus' && !this.quitMenu) this.sendSeedPacket();
      else app.toggleMusic();
    }
    if (this.flashTimer > 0) this.flashTimer--;
    if (this.bannerTimer > 0) this.bannerTimer--;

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
        if (pressed(f, 'up')) this.menuCursor = this.wrap(this.menuCursor - 1, MENU_ITEMS.length);
        if (pressed(f, 'down')) this.menuCursor = this.wrap(this.menuCursor + 1, MENU_ITEMS.length);
        if (pressed(f, 'b')) return app.makeTitle();
        if (pressed(f, 'a') || pressed(f, 'start')) {
          app.sound.select();
          if (this.menuCursor === 0) this.setState('pickmode');
          else if (this.menuCursor === 1) this.setState('entering');
          else return app.makeTitle();
        }
        return;

      case 'pickmode':
        if (pressed(f, 'up')) this.modeCursor = this.wrap(this.modeCursor - 1, MODES.length);
        if (pressed(f, 'down')) this.modeCursor = this.wrap(this.modeCursor + 1, MODES.length);
        if (pressed(f, 'b')) this.setState('menu');
        if (pressed(f, 'a') || pressed(f, 'start')) {
          app.sound.select();
          this.mode = MODES[this.modeCursor];
          this.startHosting();
        }
        return;

      case 'connecting':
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
        if (this.frame - this.stateStart < OVER_WAIT) return;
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

    if (this.mode === 'versus') this.versusEvents(events);
    else if (this.mode === 'team') this.teamTick(events);
    else this.bridgeEvents(events);

    if (this.mode !== 'bridge') {
      const h = game.stackHeight();
      if (h !== this.sentHeight) {
        this.sentHeight = h;
        this.send({ t: 'height', h });
      }
    }

    if (this.state !== 'playing') return; // a team win can end the round above

    if (game.over) {
      this.send({ t: 'over', round: this.round });
      if (this.mode === 'versus') {
        this.losses++;
        this.endRound('lose', []);
      } else {
        this.endRound('teamlose', ['YOU', 'TOPPED OUT']);
      }
    }
  }

  // ---------------------------------------------------------------- versus

  private versusEvents(events: GameEvent[]): void {
    for (const e of events) {
      if (e.type === 'clear') {
        const rows = GARBAGE_FOR_LINES[Math.min(e.lines, 5)] + (e.chain - 1);
        if (rows > 0) {
          const hole = Math.floor(Math.random() * COLS);
          this.send({ t: 'garbage', holes: new Array<number>(rows).fill(hole) });
        }
      }
    }
  }

  // ---------------------------------------------------------------- team

  private teamLines(): number {
    return (this.game?.lines ?? 0) + this.partnerLines;
  }

  private teamTick(events: GameEvent[]): void {
    const game = this.game!;
    for (const e of events) {
      if (e.type !== 'clear') continue;
      if (e.lines >= 2 || e.chain >= 2) this.earnSeed();
      this.send({ t: 'lines', n: game.lines });
      // Bigger harvests and bumper crops pull more of your partner's weeds.
      const clean = (e.lines >= 3 ? 2 : e.lines === 2 ? 1 : 0) + (e.chain - 1);
      if (clean > 0) this.send({ t: 'help', kind: 'clean', n: clean });
      if (e.lines >= 4 || e.chain >= 3) this.send({ t: 'help', kind: 'slow', n: SLOW_FRAMES });
    }

    // Junk rows keep rising, faster as the team clears more lines.
    const interval = Math.max(PRESSURE_MIN, PRESSURE_START - this.teamLines() * 10);
    if (++this.pressure >= interval) {
      this.pressure = 0;
      game.queueGarbage([Math.floor(Math.random() * COLS)]);
    }

    this.updateTeamLevel();
    this.checkTeamWin();
  }

  private updateTeamLevel(): void {
    const game = this.game!;
    const level = this.level + Math.floor(this.teamLines() / 10);
    if (level > game.level) {
      game.setLevel(level);
      this.app.sound.levelUp();
    }
  }

  private checkTeamWin(): void {
    if (this.state === 'playing' && this.teamLines() >= TEAM_GOAL) {
      this.wins++;
      this.endRound('teamwin', ['TEAM WINS!']);
    }
  }

  // ---------------------------------------------------------------- bridge

  private bridgeEvents(events: GameEvent[]): void {
    const link = this.link!;
    for (const e of events) {
      if (e.type !== 'lock') continue;
      const cells = e.cells.filter(([, y]) => y >= 0).map(([x, y]) => [x, y] as [number, number]);
      // Send the placement first, so the guest never sees a clear before the piece that caused it.
      if (cells.length > 0) this.send({ t: 'place', cells, p: e.piece, e: link.epoch });
      if (this.net?.role === 'host') this.hostCheckClears();
    }
  }

  /** Host is the referee for Bridge clears. */
  private hostCheckClears(): void {
    const rows = this.link!.fullRows(this.game!.board);
    if (rows.length === 0) return;
    this.applyBridgeClear(rows);
    this.send({ t: 'clear', rows, e: this.link!.epoch });
  }

  private applyBridgeClear(rows: number[]): void {
    const link = this.link!;
    const game = this.game!;
    link.recordClear(rows);
    game.applyExternalClear(rows);
    this.flashRows = rows;
    this.flashTimer = FLASH_FRAMES;
    if (rows.length >= 2) this.earnSeed();
    this.app.sound.clear(rows.length);
    this.app.vibrate(rows.length >= 4 ? [30, 40, 30, 40, 60] : 25);
    const level = this.level + Math.floor(link.lines / 10);
    if (level > game.level) {
      game.setLevel(level);
      this.app.sound.levelUp();
    }
  }

  // ---------------------------------------------------------------- seed packets

  private earnSeed(): void {
    if (this.seeds >= MAX_SEEDS) return;
    this.seeds++;
    this.showBanner(['+1 SEED PACKET', 'SELECT: SEND IT']);
  }

  /** Give the falling planting to your partner; it becomes their very next one. */
  private sendSeedPacket(): void {
    if (this.seeds === 0) {
      this.showBanner(['NO SEED PACKETS', 'HARVEST 2 ROWS']);
      this.app.sound.select();
      return;
    }
    const type = this.game?.giveAway();
    if (!type) return; // nothing falling right now
    this.seeds--;
    this.send({ t: 'gift', p: type });
    this.showBanner(['SEED PACKET SENT!']);
    this.app.sound.start();
    this.app.vibrate(30);
  }

  private showBanner(lines: string[]): void {
    this.banner = lines;
    this.bannerTimer = BANNER_FRAMES;
  }

  // ---------------------------------------------------------------- code entry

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

  private wrap(i: number, n: number): number {
    this.app.sound.select();
    return (i + n) % n;
  }

  // ================================================================ network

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
    this.isGuest = t.role === 'guest';
    t.onMessage = (msg) => this.receive(msg);
    t.onError = (reason) => this.loseLink(reason.toUpperCase().slice(0, 16));
  }

  private send(msg: NetMessage): void {
    this.net?.send(msg);
  }

  private receive(msg: NetMessage): void {
    this.lastHeard = this.frame;
    const role = this.net?.role;
    const inRound = this.state === 'playing' || this.state === 'countdown';

    switch (msg.t) {
      case 'hello':
        if (role !== 'host' || this.state !== 'hosting') return;
        if (msg.v !== PROTOCOL_VERSION) {
          this.loseLink('VERSIONS DIFFER');
          return;
        }
        this.connected = true;
        this.app.sound.start();
        this.app.vibrate(40);
        this.round = 0;
        this.beginRound(randomSeed(), this.app.startLevel, 1, this.mode, true);
        return;

      case 'start':
        if (role !== 'guest' || msg.round <= this.round) return;
        if (msg.v !== PROTOCOL_VERSION) {
          this.closeNet();
          this.showError(['PLEASE CLOSE', 'AND REOPEN BOTH', 'APPS TO UPDATE']);
          return;
        }
        if (this.state === 'joining') {
          this.app.sound.start();
          this.app.vibrate(40);
        }
        this.connected = true;
        this.beginRound(msg.seed, msg.level, msg.round, msg.mode, false);
        return;

      case 'garbage':
        if (inRound) this.game?.queueGarbage(msg.holes);
        return;

      case 'height':
        this.otherHeight = msg.h;
        return;

      case 'lines':
        if (!inRound) return;
        this.partnerLines = msg.n;
        if (this.state === 'playing') {
          this.updateTeamLevel();
          this.checkTeamWin();
        }
        return;

      case 'help':
        if (!inRound || !this.game) return;
        if (msg.kind === 'clean') this.game.queueCleanup(msg.n);
        else this.game.slowFrames = msg.n;
        this.app.sound.levelUp();
        this.app.vibrate(30);
        return;

      case 'gift':
        if (!inRound || !this.game) return;
        this.game.receiveGift(msg.p as PieceType);
        this.showBanner(['A GIFT FROM', 'YOUR PARTNER!']);
        this.app.sound.levelUp();
        this.app.vibrate([20, 40, 20]);
        return;

      case 'place':
        if (!inRound || !this.link) return;
        this.link.applyPartnerPlace(msg.cells as Cell[], msg.p, msg.e);
        if (role === 'host') this.hostCheckClears();
        return;

      case 'clear':
        if (!inRound || !this.link || role !== 'guest') return;
        if (msg.e !== this.link.epoch + 1) {
          this.loseLink('OUT OF SYNC');
          return;
        }
        this.applyBridgeClear(msg.rows);
        return;

      case 'over':
        if (msg.round !== this.round || this.state !== 'playing') return;
        if (this.mode === 'versus') {
          this.wins++;
          this.endRound('win', []);
        } else {
          this.endRound('teamlose', ['PARTNER', 'TOPPED OUT']);
        }
        return;

      case 'ready':
        this.otherReady = true;
        this.maybeStartRound();
        return;

      case 'bye':
        if (this.state === 'playing' && this.mode === 'versus') this.wins++;
        this.loseLink(this.mode === 'versus' ? 'RIVAL LEFT' : 'PARTNER LEFT');
        return;

      case 'ping':
        return;
    }
  }

  /** Host starts the next round once both players pressed Start. */
  private maybeStartRound(): void {
    if (this.net?.role === 'host' && this.state === 'result' && this.myReady && this.otherReady) {
      this.beginRound(randomSeed(), this.level, this.round + 1, this.mode, true);
    }
  }

  private beginRound(seed: number, level: number, round: number, mode: MatchMode, announce: boolean): void {
    if (announce) this.send({ t: 'start', seed, level, round, mode, v: PROTOCOL_VERSION });
    this.mode = mode;
    this.round = round;
    this.level = level;
    const coop = mode !== 'versus';
    this.game = new Game(seed, level, { linked: mode === 'bridge', autoLevel: !coop });
    this.link = mode === 'bridge' ? new BridgeLink() : null;
    this.otherHeight = 0;
    this.sentHeight = -1;
    this.partnerLines = 0;
    this.pressure = 0;
    this.flashTimer = 0;
    this.seeds = 0;
    this.bannerTimer = 0;
    this.myReady = false;
    this.otherReady = false;
    this.quitMenu = false;
    this.newBest = false;
    this.lastHeard = this.frame;
    this.setState('countdown');
  }

  private endRound(outcome: Outcome, reason: string[]): void {
    this.outcome = outcome;
    this.reason = reason;
    this.quitMenu = false;
    if (this.mode === 'bridge' && this.link && this.link.lines > this.bridgeBest) {
      this.bridgeBest = this.link.lines;
      this.newBest = true;
      save('pb.bridgeBest', String(this.bridgeBest));
    }
    this.setState('result');
    if (outcome === 'win' || outcome === 'teamwin') {
      this.app.sound.levelUp();
      this.app.vibrate([40, 60, 40]);
    } else if (outcome === 'teamlose' && !this.game!.over) {
      // Partner topped out: our own board didn't, so play the game-over sound here.
      this.app.sound.gameOver();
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

  // ================================================================ render

  render(s: Screen): void {
    const blink = Math.floor(this.frame / 30) % 2 === 0;
    switch (this.state) {
      case 'nonet':
        drawPage(s, '2 PLAYER', ['ONLINE PLAY', 'IS NOT SET UP', 'YET', '', 'B: BACK']);
        return;
      case 'menu':
        drawPage(s, '2 PLAYER', menuLines(MENU_ITEMS, this.menuCursor), 50);
        return;
      case 'pickmode': {
        const mode = MODES[this.modeCursor];
        drawPage(s, 'GAME TYPE', [...menuLines(MODES.map((m) => MODE_NAMES[m]), this.modeCursor), ''], 36);
        MODE_HELP[mode].forEach((line, i) => s.textCentered(line, 80, 84 + i * 9, 2));
        return;
      }
      case 'connecting':
        drawPage(s, '2 PLAYER', ['CONNECTING' + '...'.slice(0, (this.frame >> 4) % 4), '', '', 'B: CANCEL']);
        return;
      case 'hosting':
        drawPage(s, 'HOST ' + MODE_NAMES[this.mode], ['YOUR CODE:'], 34);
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

    const curtain =
      this.state === 'result' && (this.outcome === 'lose' || this.outcome === 'teamlose')
        ? Math.floor((this.frame - this.stateStart) / CURTAIN_FRAMES_PER_ROW)
        : 0;
    const message = this.messageLines(curtain >= ROWS || curtain === 0);

    if (this.mode === 'bridge') {
      const side = this.isGuest ? 'right' : 'left';
      drawBridge(
        s,
        game,
        {
          side,
          partner: this.link!.partner,
          lines: this.link!.lines,
          level: game.level,
          flashRows: this.flashRows,
          flashTimer: this.flashTimer,
          seeds: this.seeds,
        },
        curtain,
      );
      if (message) drawBridgeMessage(s, side, message);
      else if (this.bannerTimer > 0 && this.state === 'playing') drawBanner(s, bedCenterX(side), this.banner);
      return;
    }

    const panel: SidePanel =
      this.mode === 'versus'
        ? { kind: 'versus', rivalHeight: this.otherHeight, wins: this.wins, losses: this.losses }
        : {
            kind: 'team',
            partnerHeight: this.otherHeight,
            teamLines: this.teamLines(),
            goal: TEAM_GOAL,
            level: game.level,
            seeds: this.seeds,
          };
    drawGame(s, game, curtain, panel);
    if (message) drawWellMessage(s, message);
    else if (this.bannerTimer > 0 && this.state === 'playing') drawBanner(s, bedCenterX('single'), this.banner);
  }

  private messageLines(ready: boolean): string[] | null {
    switch (this.state) {
      case 'countdown': {
        const n = 3 - Math.floor((this.frame - this.stateStart) / 50);
        return [MODE_NAMES[this.mode], 'ROUND ' + this.round, '', 'READY', String(Math.max(n, 1))];
      }
      case 'playing':
        return this.quitMenu ? ['LEAVE MATCH?', '', ...menuLines(QUIT_ITEMS, this.quitCursor)] : null;
      case 'result': {
        if (!ready) return null;
        const lines = this.resultLines();
        if (this.frame - this.stateStart < OVER_WAIT) return lines;
        lines.push('');
        if (this.myReady) lines.push(this.otherReady ? 'STARTING' : 'WAITING...');
        else lines.push('START: AGAIN', this.otherReady ? 'PARTNER READY!' : 'B: QUIT');
        return lines;
      }
      case 'lost':
        return [this.lostReason, '', 'A: OK'];
      default:
        return null;
    }
  }

  private resultLines(): string[] {
    switch (this.mode) {
      case 'versus':
        return [this.outcome === 'win' ? 'YOU WIN!' : 'YOU LOSE', '', this.wins + ' - ' + this.losses];
      case 'team':
        return this.outcome === 'teamwin'
          ? ['TEAM WINS!', '', this.teamLines() + ' LINES', 'WINS: ' + this.wins]
          : ['GAME OVER', ...this.reason, '', 'TEAM ' + this.teamLines() + '/' + TEAM_GOAL];
      case 'bridge':
        return [
          'GAME OVER',
          ...this.reason,
          '',
          'LINES ' + (this.link?.lines ?? 0),
          this.newBest ? 'NEW BEST!' : 'BEST ' + this.bridgeBest,
        ];
    }
  }
}

/** Short, screen-sized version of an error. */
function errorText(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return text.toUpperCase().slice(0, 16);
}
