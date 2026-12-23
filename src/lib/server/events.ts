import { useServer } from '@/store/server';

import { connection } from './client';

const PING_MS = 25_000;
const SILENCE_MS = 10_000;
const FIRST_RETRY_MS = 1_000;
const LAST_RETRY_MS = 30_000;

export type LiveMessage = { type: 'state'; etag: string } | { type: 'books' };

type Handlers = {
  onMessage: (message: LiveMessage) => void;
  /** The connection is up. Something may have changed while it was not. */
  onOpen: () => void;
};

export function parseMessage(data: unknown): LiveMessage | undefined {
  try {
    const message = JSON.parse(String(data)) as { type?: unknown; etag?: unknown };
    if (message.type === 'state' && typeof message.etag === 'string') return { type: 'state', etag: message.etag };
    if (message.type === 'books') return { type: 'books' };
  } catch { /* `pong`, or something this version does not know */ }
  return undefined;
}

/** Keeps a socket with the server while it runs. Messages are hints, so losing one is harmless. */
export function listenToServer({ onMessage, onOpen }: Handlers): { isOpen: () => boolean; retryNow: () => void; stop: () => void } {
  let socket: WebSocket | undefined;
  let open = false;
  let stopped = false;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let ping: ReturnType<typeof setInterval> | undefined;
  let silence: ReturnType<typeof setTimeout> | undefined;

  const drop = () => {
    clearInterval(ping);
    clearTimeout(silence);
    open = false;
    const old = socket;
    socket = undefined;
    if (!old) return;
    old.onopen = old.onmessage = old.onclose = old.onerror = null;
    try { old.close(); } catch { /* never opened */ }
  };

  const schedule = () => {
    drop();
    clearTimeout(retry);
    if (stopped) return;
    const delay = Math.min(LAST_RETRY_MS, FIRST_RETRY_MS * 2 ** failures++);
    // Spread out, so that several devices do not come back at the same instant.
    retry = setTimeout(connect, delay * (0.5 + Math.random() / 2));
  };

  async function connect() {
    try {
      const { url, token } = await connection();
      if (stopped || socket) return;
      // Browsers cannot send headers here. The token never goes in the address, which may be logged.
      const current = new WebSocket(`${url.replace(/^http/, 'ws')}/v1/events`, ['avido', token]);
      socket = current;
      silence = setTimeout(schedule, SILENCE_MS);
      current.onopen = () => {
        clearTimeout(silence);
        open = true;
        failures = 0;
        ping = setInterval(() => {
          clearTimeout(silence);
          silence = setTimeout(schedule, SILENCE_MS);
          try { current.send('ping'); } catch { schedule(); }
        }, PING_MS);
        onOpen();
      };
      current.onmessage = ({ data }) => {
        clearTimeout(silence);
        const message = parseMessage(data);
        if (message) onMessage(message);
      };
      current.onclose = current.onerror = schedule;
    } catch {
      // A wrong token is not going to get better on its own.
      if (useServer.getState().status !== 'unauthorized') schedule();
    }
  }

  void connect();
  return {
    isOpen: () => open,
    retryNow: () => {
      // An open socket is of no use either: it belongs to the network that went away.
      if (stopped) return;
      failures = 0;
      drop();
      clearTimeout(retry);
      void connect();
    },
    stop: () => {
      stopped = true;
      clearTimeout(retry);
      drop();
    },
  };
}
