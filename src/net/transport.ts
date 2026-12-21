/**
 * Everything the two phones say to each other. Kept tiny on purpose: each
 * phone runs its own game from a shared seed, so only a few events need to
 * cross the wire.
 */
export type MatchMode = 'versus' | 'team' | 'bridge';

export type NetMessage =
  /** Guest -> host: I've joined. */
  | { t: 'hello'; v: number }
  /** Host -> guest: start a round with this seed and mode. */
  | { t: 'start'; seed: number; level: number; round: number; mode: MatchMode; v: number }
  /** Versus: rows to add to the receiver's well. Each number is that row's hole column. */
  | { t: 'garbage'; holes: number[] }
  /** Sender's stack height, for the rival/partner meter. */
  | { t: 'height'; h: number }
  /** Team: sender's total lines this round. */
  | { t: 'lines'; n: number }
  /** Team: a gift for the receiver: remove junk rows, or slow their pieces down. */
  | { t: 'help'; kind: 'clean' | 'slow'; n: number }
  /** Team/Bridge: a seed packet. This planting becomes the receiver's very next one. */
  | { t: 'gift'; p: number }
  /** Bridge: a piece landed on the sender's half at these cells, after `e` clears. */
  | { t: 'place'; cells: [number, number][]; p: number; e: number }
  /** Bridge (host -> guest): these rows are full on both halves; this is clear number `e`. */
  | { t: 'clear'; rows: number[]; e: number }
  /** Sender topped out. */
  | { t: 'over'; round: number }
  /** Sender wants a rematch. */
  | { t: 'ready' }
  /** Keep-alive. */
  | { t: 'ping' }
  /** Sender left the match. */
  | { t: 'bye' };

export const PROTOCOL_VERSION = 4;

export type Role = 'host' | 'guest';

export interface Transport {
  readonly role: Role;
  readonly code: string;
  send(msg: NetMessage): void;
  onMessage: ((msg: NetMessage) => void) | null;
  /** Called if the connection can't be made or breaks. */
  onError: ((reason: string) => void) | null;
  close(): void;
}

export interface TransportFactory {
  /** Creates a room with this code and waits for a guest. */
  host(code: string): Promise<Transport>;
  /** Joins an existing room. Rejects with a short message if it can't. */
  join(code: string): Promise<Transport>;
}

/** Room codes avoid look-alike characters (0/O, 1/I/L). */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 4;

export function randomCode(): string {
  const bytes = new Uint8Array(CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let s = '';
  for (let i = 0; i < CODE_LENGTH; i++) s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return s;
}
