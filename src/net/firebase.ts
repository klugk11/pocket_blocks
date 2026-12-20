import { FirebaseApp, initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import {
  Database,
  DatabaseReference,
  get,
  getDatabase,
  onChildAdded,
  onDisconnect,
  push,
  ref,
  remove,
  serverTimestamp,
  set,
} from 'firebase/database';
import { NetMessage, Role, Transport, TransportFactory } from './transport';

/**
 * Online link through Firebase Realtime Database.
 *
 * Layout of one room (see database.rules.json for who may read/write what):
 *   rooms/<CODE>/meta        { host: uid, guest?: uid, created }
 *   rooms/<CODE>/msgs/host   messages addressed to the host
 *   rooms/<CODE>/msgs/guest  messages addressed to the guest
 *
 * Each phone signs in anonymously (no login screen), so the rules can tell
 * the two players apart from everyone else. The connection is encrypted
 * (HTTPS/WSS). Each message is deleted as soon as it's read, and the host's
 * room is removed automatically when the host disconnects.
 */
class FirebaseTransport implements Transport {
  onMessage: ((msg: NetMessage) => void) | null = null;
  onError: ((reason: string) => void) | null = null;
  private readonly unsubscribe: () => void;
  private readonly outbox: DatabaseReference;
  private closed = false;

  constructor(
    db: Database,
    readonly role: Role,
    readonly code: string,
  ) {
    const room = 'rooms/' + code;
    const peer: Role = role === 'host' ? 'guest' : 'host';
    this.outbox = ref(db, `${room}/msgs/${peer}`);
    this.unsubscribe = onChildAdded(
      ref(db, `${room}/msgs/${role}`),
      (snap) => {
        const msg = snap.val() as NetMessage;
        void remove(snap.ref).catch(() => undefined);
        if (!this.closed) this.onMessage?.(msg);
      },
      () => {
        if (!this.closed) this.onError?.('link error');
      },
    );
  }

  send(msg: NetMessage): void {
    if (this.closed) return;
    push(this.outbox, msg).catch(() => {
      if (!this.closed) this.onError?.('send failed');
    });
  }

  close(): void {
    this.closed = true;
    this.unsubscribe();
    if (this.role === 'host') void remove(this.outbox.parent!.parent!).catch(() => undefined);
  }
}

export function createFirebaseFactory(config: Record<string, string>): TransportFactory {
  let ready: Promise<{ db: Database; uid: string }> | null = null;

  const connect = () => {
    if (!ready) {
      ready = (async () => {
        const app: FirebaseApp = initializeApp(config);
        const cred = await signInAnonymously(getAuth(app));
        return { db: getDatabase(app), uid: cred.user.uid };
      })();
      ready.catch(() => (ready = null)); // allow retry after a failure
    }
    return ready;
  };

  return {
    async host(code) {
      const { db, uid } = await connect();
      const roomRef = ref(db, 'rooms/' + code);
      const meta = ref(db, `rooms/${code}/meta`);
      if ((await get(meta)).exists()) throw new Error('code in use');
      await set(meta, { host: uid, created: serverTimestamp() });
      await onDisconnect(roomRef).remove();
      return new FirebaseTransport(db, 'host', code);
    },

    async join(code) {
      const { db, uid } = await connect();
      const snap = await get(ref(db, `rooms/${code}/meta`));
      if (!snap.exists()) throw new Error('no game found');
      const meta = snap.val() as { host: string; guest?: string };
      if (meta.guest && meta.guest !== uid) throw new Error('game is full');
      if (!meta.guest) await set(ref(db, `rooms/${code}/meta/guest`), uid);
      return new FirebaseTransport(db, 'guest', code);
    },
  };
}
