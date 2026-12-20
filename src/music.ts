import { Sound } from './sound';

/**
 * Original chiptune background music: a pulse-wave lead, a bass line and a
 * light noise snare, sequenced with Web Audio. Speeds up when the stack is
 * getting dangerously high.
 *
 * Notation: one token per eighth note. "A4" plays a note, "-" holds the
 * previous one, "." is silence.
 */
const LEAD = [
  // A section: Am  F  G  E / Am  Dm  E  Am
  'A4 - C5 - E5 - D5 C5',
  'F4 - A4 - C5 - B4 A4',
  'G4 - B4 - D5 - C5 B4',
  'E5 - - - B4 - - .',
  'A4 - C5 - E5 - A5 G5',
  'F5 - E5 - D5 - C5 D5',
  'E5 - C5 - B4 - G#4 B4',
  'A4 - - - - - . .',
  // B section: C  G  Am  E / F  Dm  E  E
  'E5 . E5 G5 C6 - B5 A5',
  'G5 - D5 - G5 - F5 E5',
  'A5 - E5 - C5 - E5 A5',
  'G#5 - - - E5 - - .',
  'F5 - A5 - G5 - F5 E5',
  'D5 - F5 - E5 - D5 C5',
  'B4 - C5 - D5 - E5 -',
  'E5 - - - . . . .',
];

/** One chord root per bar; the bass bounces between it and the octave above. */
const BASS_ROOTS = ['A2', 'F2', 'G2', 'E2', 'A2', 'D2', 'E2', 'A2', 'C3', 'G2', 'A2', 'E2', 'F2', 'D2', 'E2', 'E2'];

const STEPS_PER_BAR = 8;
const BASE_STEP_SECONDS = 60 / 150 / 2; // 150 bpm, eighth notes
const DANGER_SPEED = 1.3;
const LOOKAHEAD = 0.15;
const LEAD_VOLUME = 0.035;
const BASS_VOLUME = 0.05;
const SNARE_VOLUME = 0.025;

export type MusicMode = 'normal' | 'danger' | null;

interface Step {
  lead: number | null | 'hold';
  bass: number;
  snare: boolean;
}

export class Music {
  enabled: boolean;
  private playing = false;
  private step = 0;
  private nextTime = 0;
  private stepSeconds = BASE_STEP_SECONDS;
  private readonly steps: Step[];
  private out: GainNode | null = null;
  private pulse: PeriodicWave | null = null;
  private noise: AudioBuffer | null = null;
  private leadOsc: OscillatorNode | null = null;
  private leadGain: GainNode | null = null;

  constructor(
    private readonly sound: Sound,
    enabled: boolean,
  ) {
    this.enabled = enabled;
    this.steps = buildSteps();
  }

  /** Call every frame with what the current screen wants. */
  update(mode: MusicMode): void {
    const ctx = this.sound.context;
    if (!ctx || !this.enabled || mode === null) {
      if (this.playing) this.stop();
      return;
    }
    if (!this.playing) this.start(ctx);
    this.stepSeconds = mode === 'danger' ? BASE_STEP_SECONDS / DANGER_SPEED : BASE_STEP_SECONDS;

    // After the app was in the background, skip ahead instead of catching up.
    if (this.nextTime < ctx.currentTime) this.nextTime = ctx.currentTime + 0.05;
    while (this.nextTime < ctx.currentTime + LOOKAHEAD) {
      this.schedule(ctx, this.steps[this.step], this.nextTime);
      this.nextTime += this.stepSeconds;
      this.step = (this.step + 1) % this.steps.length;
    }
  }

  private start(ctx: AudioContext): void {
    if (!this.out) {
      this.out = ctx.createGain();
      this.out.connect(ctx.destination);
      this.pulse = makePulseWave(ctx, 0.25);
      this.noise = makeNoise(ctx);
    }
    this.out.gain.cancelScheduledValues(ctx.currentTime);
    this.out.gain.setValueAtTime(1, ctx.currentTime);
    this.playing = true;
    this.step = 0;
    this.nextTime = ctx.currentTime + 0.05;
  }

  private stop(): void {
    const ctx = this.sound.context;
    this.playing = false;
    if (ctx && this.out) {
      // Quick fade so the cut-off doesn't click.
      this.out.gain.setValueAtTime(this.out.gain.value, ctx.currentTime);
      this.out.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.08);
    }
    this.stopLead(ctx ? ctx.currentTime + 0.08 : 0);
  }

  private schedule(ctx: AudioContext, s: Step, t: number): void {
    // Lead: one oscillator per note, held across "-" steps.
    if (s.lead !== 'hold') {
      this.stopLead(t);
      if (s.lead !== null) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.setPeriodicWave(this.pulse!);
        osc.frequency.setValueAtTime(s.lead, t);
        gain.gain.value = 0; // avoid a click before the scheduled start
        gain.gain.setValueAtTime(LEAD_VOLUME, t);
        osc.connect(gain);
        gain.connect(this.out!);
        osc.start(t);
        this.leadOsc = osc;
        this.leadGain = gain;
      }
    }

    // Bass: short plucked notes.
    const bass = ctx.createOscillator();
    const bassGain = ctx.createGain();
    bass.type = 'triangle';
    bass.frequency.setValueAtTime(s.bass, t);
    bassGain.gain.value = 0;
    bassGain.gain.setValueAtTime(BASS_VOLUME, t);
    bassGain.gain.exponentialRampToValueAtTime(0.001, t + this.stepSeconds * 0.9);
    bass.connect(bassGain);
    bassGain.connect(this.out!);
    bass.start(t);
    bass.stop(t + this.stepSeconds);

    if (s.snare) {
      const src = ctx.createBufferSource();
      const g = ctx.createGain();
      src.buffer = this.noise;
      g.gain.value = 0;
      g.gain.setValueAtTime(SNARE_VOLUME, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
      src.connect(g);
      g.connect(this.out!);
      src.start(t);
      src.stop(t + 0.1);
    }
  }

  private stopLead(t: number): void {
    if (this.leadOsc && this.leadGain) {
      const at = Math.max(t, 0);
      this.leadGain.gain.setValueAtTime(LEAD_VOLUME, Math.max(at - 0.01, 0));
      this.leadGain.gain.linearRampToValueAtTime(0, at);
      try {
        this.leadOsc.stop(at + 0.01);
      } catch {
        /* already stopped */
      }
    }
    this.leadOsc = null;
    this.leadGain = null;
  }
}

function buildSteps(): Step[] {
  const steps: Step[] = [];
  LEAD.forEach((bar, b) => {
    const tokens = bar.split(/\s+/);
    if (tokens.length !== STEPS_PER_BAR) throw new Error('music bar ' + b + ' has ' + tokens.length + ' steps');
    const root = noteFreq(BASS_ROOTS[b]);
    tokens.forEach((tok, i) => {
      steps.push({
        lead: tok === '-' ? 'hold' : tok === '.' ? null : noteFreq(tok),
        bass: i % 2 === 0 ? root : root * 2,
        snare: i % 4 === 2,
      });
    });
  });
  return steps;
}

const SEMITONES: Record<string, number> = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };

/** "A4" -> 440, "G#5" -> 830.6 */
function noteFreq(name: string): number {
  const m = /^([A-G])(#?)(\d)$/.exec(name);
  if (!m) throw new Error('bad note ' + name);
  const semis = SEMITONES[m[1]] + (m[2] ? 1 : 0) + (Number(m[3]) - 4) * 12;
  return 440 * Math.pow(2, semis / 12);
}

/** A 25% pulse wave: the reedy tone of old handheld sound chips. */
function makePulseWave(ctx: AudioContext, duty: number): PeriodicWave {
  const n = 32;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);
  for (let k = 1; k < n; k++) {
    real[k] = (2 / (k * Math.PI)) * Math.sin(2 * Math.PI * k * duty);
    imag[k] = (2 / (k * Math.PI)) * (1 - Math.cos(2 * Math.PI * k * duty));
  }
  return ctx.createPeriodicWave(real, imag);
}

function makeNoise(ctx: AudioContext): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 0.1);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}
