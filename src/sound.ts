/**
 * Simple square-wave sound effects made on the fly with Web Audio.
 * No audio files. Music comes later.
 *
 * Note: iPhones only allow audio after the first tap, and the ring/silent
 * switch can mute web audio.
 */
type AudioCtor = typeof AudioContext;

export class Sound {
  enabled: boolean;
  private ctx: AudioContext | null = null;

  constructor(enabled: boolean) {
    this.enabled = enabled;
  }

  /** The shared audio context, once unlocked (music uses it too). */
  get context(): AudioContext | null {
    return this.ctx;
  }

  /** Must be called from inside a user gesture (tap or key press). */
  unlock(): void {
    try {
      if (!this.ctx) {
        const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
        const Ctor = w.AudioContext || w.webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      // Playing a silent buffer fully unlocks audio on older iOS.
      const buffer = this.ctx.createBuffer(1, 1, 22050);
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.ctx.destination);
      src.start(0);
    } catch {
      /* no audio available */
    }
  }

  move(): void {
    this.tone(700, 0.025, 0, 0.025);
  }
  rotate(): void {
    this.tone(1050, 0.035, 0, 0.03);
  }
  lock(): void {
    this.tone(160, 0.07, 0, 0.07, 90);
  }
  clear(lines: number): void {
    if (lines >= 4) {
      [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.09, i * 0.06, 0.06));
    } else {
      for (let i = 0; i < lines + 1; i++) this.tone(660 + i * 110, 0.07, i * 0.05, 0.05);
    }
  }
  /** Bumper crop: a rising run that climbs higher with each chain step. */
  chain(step: number): void {
    const base = 523 * Math.pow(2, (step - 2) / 6);
    [1, 1.25, 1.5, 2].forEach((m, i) => this.tone(base * m, 0.08, i * 0.05, 0.06));
  }
  /** Plantings dropping into place after a harvest. */
  settle(): void {
    this.tone(300, 0.06, 0, 0.04, 180);
  }
  levelUp(): void {
    [784, 988, 1175].forEach((f, i) => this.tone(f, 0.08, 0.35 + i * 0.07, 0.05));
  }
  start(): void {
    this.tone(523, 0.06, 0, 0.05);
    this.tone(1047, 0.1, 0.06, 0.05);
  }
  pause(): void {
    this.tone(880, 0.05, 0, 0.04);
    this.tone(660, 0.05, 0.06, 0.04);
  }
  select(): void {
    this.tone(990, 0.04, 0, 0.04);
  }
  gameOver(): void {
    [392, 349, 311, 262, 196].forEach((f, i) => this.tone(f, 0.16, i * 0.15, 0.06));
  }

  private tone(freq: number, dur: number, delay: number, volume: number, endFreq?: number): void {
    const c = this.ctx;
    if (!c || !this.enabled) return;
    const t = c.currentTime + delay;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    gain.gain.value = 0; // avoid a click before the scheduled start
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }
}
