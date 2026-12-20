import { NetMessage, Role, Transport, TransportFactory } from './transport';

/**
 * Test-only link between two tabs of the same browser (BroadcastChannel).
 * Turn it on with ?net=local in the address bar.
 */
class LocalTransport implements Transport {
  onMessage: ((msg: NetMessage) => void) | null = null;
  onError: ((reason: string) => void) | null = null;
  private readonly channel: BroadcastChannel;

  constructor(
    readonly role: Role,
    readonly code: string,
  ) {
    this.channel = new BroadcastChannel('pocket-blocks-' + code);
    this.channel.onmessage = (e: MessageEvent) => {
      const data = e.data as { from: Role; msg: NetMessage };
      if (data.from !== this.role) this.onMessage?.(data.msg);
    };
  }

  send(msg: NetMessage): void {
    this.channel.postMessage({ from: this.role, msg });
  }

  close(): void {
    this.channel.close();
  }
}

export const localFactory: TransportFactory = {
  host: async (code) => new LocalTransport('host', code),
  join: async (code) => new LocalTransport('guest', code),
};
