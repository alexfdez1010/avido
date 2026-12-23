import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';

export type LiveMessage = { type: 'state'; etag: string } | { type: 'books' };

/** Holds the open sockets of the reader's devices. It stores no data. */
export class Live extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  override fetch(): Response {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { 'Sec-WebSocket-Protocol': 'avido' },
    });
  }

  broadcast(message: LiveMessage): void {
    const text = JSON.stringify(message);
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(text);
      } catch {
        // Already closing. That device syncs again when it reconnects.
      }
    }
  }

  /** Clients only send `ping`, answered by the runtime. Anything else is ignored. */
  override webSocketMessage(): void {}

  override webSocketClose(socket: WebSocket): void {
    socket.close();
  }
}

/** The caller has checked the token. It is not passed on to the object. */
export async function openSocket(env: Env): Promise<Response> {
  return env.LIVE.getByName('reader').fetch('https://live/', { headers: { Upgrade: 'websocket' } });
}

/** Only a hint for the other devices, so a failure must never reach the write. */
export async function notify(env: Env, message: LiveMessage): Promise<void> {
  try {
    await env.LIVE.getByName('reader').broadcast(message);
  } catch (error) {
    console.error('Could not notify the other devices', error);
  }
}
