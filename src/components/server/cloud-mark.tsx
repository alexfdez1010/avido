import { Cloud } from 'lucide-react-native';
import React from 'react';

import { Tap, Txt } from '@/components/kit';
import { usePalette } from '@/hooks/use-palette';
import { tx } from '@/i18n';
import { ensureLocalBook, errorCode } from '@/lib/server';
import type { Book } from '@/lib/types';
import { showAlert } from '@/platform/alert';
import { useServer } from '@/store/server';

import { serverMessage } from './messages';

/** Shows that a book is only on the server. A tap downloads it without opening it. */
export function CloudMark({ book }: { book: Book }) {
  const p = usePalette();
  const progress = useServer((s) => s.downloading[book.id]);
  if (!book.remote) return null;
  const busy = progress !== undefined;
  const percent = Math.round((progress ?? 0) * 100);
  const download = () => ensureLocalBook(book).catch((error) => showAlert(tx('No se pudo descargar', "Couldn't download it"), serverMessage(errorCode(error))));
  return (
    <Tap
      testID={`library-download-${book.id}`}
      onPress={download}
      disabled={busy}
      feedback="select"
      accessibilityRole="button"
      accessibilityLabel={busy ? tx(`Descargando ${book.title}`, `Downloading ${book.title}`) : tx(`Descargar ${book.title}`, `Download ${book.title}`)}
      accessibilityState={{ busy }}
      accessibilityValue={busy ? { min: 0, max: 100, now: percent } : undefined}
      style={{ minWidth: 40, height: 48, alignItems: 'center', justifyContent: 'center' }}
    >
      {busy ? <Txt v="mono" tone="ember" style={{ fontSize: 11 }}>{percent}%</Txt> : <Cloud size={16} color={p.muted} />}
    </Tap>
  );
}
