/**
 * Small seeded random number generator (mulberry32).
 *
 * The game must be deterministic: two phones given the same seed produce the
 * exact same piece sequence. That's what makes head-to-head play fair and
 * lets us sync games by sending inputs instead of whole board states.
 */
export class Rng {
  private state: number;

  constructor(seed: number) {
    this.state = seed | 0;
  }

  /** Returns a float in [0, 1). */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Returns an integer in [0, n). */
  int(n: number): number {
    return Math.floor(this.next() * n);
  }
}

export function randomSeed(): number {
  return (Math.random() * 0x100000000) >>> 0;
}
