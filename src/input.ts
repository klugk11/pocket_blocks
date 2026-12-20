/**
 * Touch + keyboard input. Merges every source into one set of held buttons
 * and a queue of fresh presses.
 */
export type Button = 'up' | 'down' | 'left' | 'right' | 'a' | 'b' | 'start' | 'select';

const KEYMAP: Record<string, Button> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  KeyX: 'a',
  KeyK: 'a',
  Space: 'a',
  KeyZ: 'b',
  KeyJ: 'b',
  Enter: 'start',
  ShiftLeft: 'select',
  ShiftRight: 'select',
};

export class Input {
  private readonly keysHeld = new Set<Button>();
  private readonly pointers = new Map<number, Button[]>();
  private held = new Set<Button>();
  private presses: Button[] = [];
  /** Called on every new press, inside the event handler (useful for unlocking audio). */
  onPress: ((b: Button) => void) | null = null;

  constructor(
    private readonly dpad: HTMLElement,
    private readonly buttons: HTMLElement[],
  ) {
    this.bindDpad();
    for (const el of buttons) this.bindButton(el, el.dataset.btn as Button);
    this.bindKeyboard();
    window.addEventListener('blur', () => this.releaseAll());
  }

  isHeld(b: Button): boolean {
    return this.held.has(b);
  }

  /** Returns and clears the presses since the last call. */
  takePresses(): Button[] {
    const p = this.presses;
    this.presses = [];
    return p;
  }

  releaseAll(): void {
    this.keysHeld.clear();
    this.pointers.clear();
    this.recompute();
  }

  private bindDpad(): void {
    const el = this.dpad;
    const directionFor = (e: PointerEvent): Button[] => {
      const r = el.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const dead = r.width * 0.1;
      if (Math.abs(dx) < dead && Math.abs(dy) < dead) return [];
      // Only the dominant direction, so a slightly sloppy thumb doesn't soft-drop by accident.
      if (Math.abs(dx) > Math.abs(dy)) return [dx < 0 ? 'left' : 'right'];
      return [dy < 0 ? 'up' : 'down'];
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* older browsers */
      }
      this.pointers.set(e.pointerId, directionFor(e));
      this.recompute();
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, directionFor(e));
      this.recompute();
    });
    this.bindRelease(el);
  }

  private bindButton(el: HTMLElement, button: Button): void {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* older browsers */
      }
      this.pointers.set(e.pointerId, [button]);
      this.recompute();
    });
    this.bindRelease(el);
  }

  private bindRelease(el: HTMLElement): void {
    const release = (e: PointerEvent) => {
      if (this.pointers.delete(e.pointerId)) this.recompute();
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('lostpointercapture', release);
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      const b = KEYMAP[e.code];
      if (!b) return;
      e.preventDefault();
      if (e.repeat) return;
      this.keysHeld.add(b);
      this.recompute();
    });
    window.addEventListener('keyup', (e) => {
      const b = KEYMAP[e.code];
      if (!b) return;
      this.keysHeld.delete(b);
      this.recompute();
    });
  }

  private recompute(): void {
    const next = new Set<Button>(this.keysHeld);
    this.pointers.forEach((list) => list.forEach((b) => next.add(b)));
    next.forEach((b) => {
      if (!this.held.has(b)) {
        this.presses.push(b);
        this.onPress?.(b);
      }
    });
    this.held = next;
    this.updateVisuals();
  }

  private updateVisuals(): void {
    const dir = (['up', 'down', 'left', 'right'] as Button[]).find((b) => this.held.has(b));
    if (dir) this.dpad.dataset.dir = dir;
    else delete this.dpad.dataset.dir;
    for (const el of this.buttons) {
      el.classList.toggle('pressed', this.held.has(el.dataset.btn as Button));
    }
  }
}
