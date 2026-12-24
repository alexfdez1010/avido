import { Cloud, RefreshCw, Unplug } from 'lucide-react-native';
import React, { useState } from 'react';
import { View } from 'react-native';

import { Card, SectionTitle, Sheet, Txt } from '@/components/kit';
import { ConnectForm } from '@/components/server/connect-form';
import { serverMessage } from '@/components/server/messages';
import { usePalette } from '@/hooks/use-palette';
import { LOCALE, plural, tx } from '@/i18n';
import { disconnectServer, isTooLarge, refreshFromServer, SERVER_REQUIRED } from '@/lib/server';
import { showAlert } from '@/platform/alert';
import { useLibrary } from '@/store/library';
import { useServer } from '@/store/server';

import { McpRow } from './mcp-row';
import { Row } from './row';

function lastSync(at: number): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === new Date().toDateString()) return tx(`Sincronizado a las ${time}`, `Synced at ${time}`);
  const day = date.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' });
  return tx(`Sincronizado el ${day} a las ${time}`, `Synced on ${day} at ${time}`);
}

export function ServerSection() {
  const p = usePalette();
  const { url, status, problem, lastSyncAt, uploading } = useServer();
  const large = useLibrary((s) => Object.values(s.books).filter((book) => book.uri && !book.missing && isTooLarge(book)).length);
  const [open, setOpen] = useState(false);

  const synced = lastSyncAt ? lastSync(lastSyncAt) : undefined;
  const hint = status === 'unauthorized' ? tx('El token ya no vale. Toca para conectarte de nuevo.', 'The token no longer works. Tap to connect again.')
    : status === 'error' ? serverMessage(problem)
    : uploading ? tx(`Subiendo libros, ${uploading.done + 1} de ${uploading.total}`, `Uploading books, ${uploading.done + 1} of ${uploading.total}`)
    : status === 'offline' ? [tx('Sin conexión', 'Offline'), synced?.toLowerCase()].filter(Boolean).join(', ')
    : synced;

  const disconnect = () => showAlert(
    tx('¿Desconectar el servidor?', 'Disconnect the server?'),
    SERVER_REQUIRED
      ? tx('Tu progreso y tus libros siguen en el servidor. Tendrás que conectarte otra vez para leer aquí.', 'Your progress and books stay on the server. You will need to connect again to read here.')
      : tx('Tu progreso y tus libros descargados siguen en este dispositivo.', 'Your progress and downloaded books stay on this device.'),
    [
      { text: tx('Cancelar', 'Cancel'), style: 'cancel' },
      { text: tx('Desconectar', 'Disconnect'), style: 'destructive', onPress: () => void disconnectServer().catch(console.warn) },
    ]
  );

  return (
    <>
      <SectionTitle>{tx('Servidor', 'Server')}</SectionTitle>
      <Card style={{ paddingVertical: 6 }}>
        {url ? (
          <>
            <Row
              testID="server-status"
              icon={<Cloud size={17} color={status === 'unauthorized' || status === 'error' ? p.gold : p.soft} />}
              title={url.replace(/^https?:\/\//, '')}
              hint={hint}
              onPress={status === 'unauthorized' ? () => setOpen(true) : undefined}
            />
            <Row testID="server-sync" icon={<RefreshCw size={17} color={p.soft} />} title={status === 'syncing' ? tx('Sincronizando…', 'Syncing…') : tx('Sincronizar ahora', 'Sync now')} disabled={status === 'syncing'} onPress={() => void refreshFromServer()} />
            {status !== 'unauthorized' && <McpRow />}
            <Row testID="server-disconnect" icon={<Unplug size={17} color={p.soft} />} title={tx('Desconectar', 'Disconnect')} onPress={disconnect} />
          </>
        ) : (
          <Row testID="server-connect" icon={<Cloud size={17} color={p.soft} />} title={tx('Conectar un servidor', 'Connect a server')} hint={tx('Sincroniza tu progreso y tus libros', 'Sync your progress and books')} onPress={() => setOpen(true)} />
        )}
      </Card>
      {!!url && large > 0 && (
        <Txt v="caption" tone="muted" style={{ marginTop: 10 }}>
          {large} {plural(large, ['libro pasa de 95 MB y solo está aquí.', 'libros pasan de 95 MB y solo están aquí.'], ['book is over 95 MB and stays only here.', 'books are over 95 MB and stay only here.'])}
        </Txt>
      )}
      <Sheet open={open} onClose={() => setOpen(false)} scroll>
        <View style={{ width: '100%', paddingTop: 8, gap: 16 }}>
          <Txt v="title">{tx('Conectar un servidor', 'Connect a server')}</Txt>
          <ConnectForm onConnected={() => setOpen(false)} />
        </View>
      </Sheet>
    </>
  );
}
