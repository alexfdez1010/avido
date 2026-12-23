import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { Cta, Txt } from '@/components/kit';
import { tx } from '@/i18n';
import { ensureLocalBook, errorCode, flushSync, setOpenBook, syncNow } from '@/lib/server';
import type { ServerErrorCode } from '@/lib/server/types';
import { goBack } from '@/platform/go-back';
import { NARROW_COLUMN } from '@/platform/layout';
import { useLibrary } from '@/store/library';
import { useServer } from '@/store/server';
import { useSettings } from '@/store/settings';
import { readerThemes } from '@/theme/palette';

import { serverMessage } from './messages';

/** Reading never waits longer than this for the server. */
const LONGEST_WAIT_MS = 2_000;
const FRESH_MS = 3_000;

/** Whether another device may have moved on since the last sync. */
function mayBeStale(): boolean {
  const { url, status, lastSyncAt = 0 } = useServer.getState();
  return !!url && (status === 'idle' || status === 'syncing') && Date.now() - lastSyncAt > FRESH_MS;
}

/**
 * Brings the latest position, and the file if it is only on the server, before the reader
 * mounts. Without a server the book opens at once.
 */
export function BookGate({ id, children }: { id: string; children: React.ReactNode }) {
  const theme = readerThemes[useSettings((s) => s.reader.theme)];
  const progress = useServer((s) => s.downloading[id]);
  const [ready, setReady] = useState(() => !mayBeStale() && !useLibrary.getState().books[id]?.remote);
  const [problem, setProblem] = useState<{ code?: ServerErrorCode } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    const open = () => {
      if (!alive) return;
      setOpenBook(id);
      setReady(true);
    };
    void (async () => {
      if (mayBeStale()) await Promise.race([syncNow(), new Promise((resolve) => setTimeout(resolve, LONGEST_WAIT_MS))]);
      const book = useLibrary.getState().books[id];
      try {
        if (alive && book?.remote) await ensureLocalBook(book);
        open();
      } catch (error) {
        if (alive) setProblem({ code: errorCode(error) });
      }
    })();
    return () => { alive = false; };
  }, [id, attempt]);

  useEffect(() => () => {
    setOpenBook(undefined);
    void flushSync();
  }, [id]);

  if (ready) return children;
  return (
    <View testID="reader-waiting" style={{ flex: 1, backgroundColor: theme.bg }}>
      <View style={{ ...NARROW_COLUMN, flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 }}>
        {problem ? (
          <>
            <Txt v="title" color={theme.text} center>{tx('No se pudo descargar el libro', "Couldn't download the book")}</Txt>
            <Txt v="body" color={theme.muted} center>{serverMessage(problem.code)}</Txt>
            <Cta label={tx('Reintentar', 'Try again')} onPress={() => { setProblem(null); setAttempt((n) => n + 1); }} />
            <Cta kind="ghost" label={tx('Volver', 'Back')} onPress={goBack} />
          </>
        ) : (
          <>
            <ActivityIndicator color={theme.accent} />
            {progress !== undefined && (
              <Txt v="mono" color={theme.muted} accessibilityLiveRegion="polite">{tx('Descargando', 'Downloading')} {Math.round(progress * 100)}%</Txt>
            )}
          </>
        )}
      </View>
    </View>
  );
}
