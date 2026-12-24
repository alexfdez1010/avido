import { Sparkles } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';

import { Sheet } from '@/components/kit';
import { AssistantsPanel } from '@/components/server/assistants-panel';
import { usePalette } from '@/hooks/use-palette';
import { plural, tx } from '@/i18n';
import { errorCode } from '@/lib/server';
import { getMcpSettings, type McpSettings } from '@/lib/server/mcp';
import type { ServerErrorCode } from '@/lib/server/types';
import { useServer } from '@/store/server';

import { Row } from './row';

export type McpState =
  | { kind: 'loading' }
  | { kind: 'ready'; settings: McpSettings }
  /** The server is older than this feature. */
  | { kind: 'outdated' }
  | { kind: 'failed'; code?: ServerErrorCode };

export function McpRow() {
  const p = usePalette();
  const url = useServer((s) => s.url);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<McpState>({ kind: 'loading' });

  const load = useCallback(async () => {
    try {
      const settings = await getMcpSettings();
      setState(settings ? { kind: 'ready', settings } : { kind: 'outdated' });
    } catch (error) {
      setState({ kind: 'failed', code: errorCode(error) });
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it changes after the answer
    void load();
  }, [load, url]);

  // The assistant signs in in another tab, so the list may be old when coming back.
  useEffect(() => {
    if (!open) return;
    const refresh = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [open, load]);

  const connected = state.kind === 'ready' ? state.settings.connections.length : 0;
  return (
    <>
      <Row
        testID="server-mcp"
        icon={<Sparkles size={17} color={p.soft} />}
        title={tx('Asistentes de IA', 'AI assistants')}
        hint={connected ? `${connected} ${plural(connected, ['conectado', 'conectados'], ['connected', 'connected'])}` : tx('Conecta Claude, ChatGPT y otros por MCP', 'Connect Claude, ChatGPT and others over MCP')}
        onPress={() => { setOpen(true); void load(); }}
      />
      <Sheet open={open} onClose={() => setOpen(false)} scroll>
        <AssistantsPanel state={state} reload={load} />
      </Sheet>
    </>
  );
}
