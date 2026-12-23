import { FlashList } from '@shopify/flash-list';
import { Image } from 'expo-image';
import { Redirect, router } from 'expo-router';
import { AlertCircle, ArrowLeft, BookOpen, Download, Search, X } from 'lucide-react-native';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Cta, GUTTER, Tap, Txt } from '@/components/kit';
import { Input, InputField, InputSlot } from '@/components/ui/input';
import { usePalette } from '@/hooks/use-palette';
import { DISCOVER_ENABLED } from '@/lib/distribution';
import { catalogUrl, downloadFreeBook, fetchCatalog, fileNameFor, GUTENBERG_HEADERS, type FreeBook } from '@/lib/gutenberg';
import { coverHeaders } from '@/lib/gutenberg-request';
import { pickFolder } from '@/lib/library';
import { goBack } from '@/platform/go-back';
import { useDesktop } from '@/platform/desktop';
import { useColumn } from '@/platform/layout';
import { useLibrary } from '@/store/library';
import { fonts } from '@/theme/fonts';
import { isEs, tx } from '@/i18n';

type Lang = 'es' | 'en' | '';
const LANGS: { id: Lang; label: string }[] = [
  { id: 'es', label: 'Español' },
  { id: 'en', label: 'English' },
  { id: '', label: tx('Todos', 'All') },
];

type Status = 'loading' | 'error' | string;

function Row({ book, status, done, onPress }: { book: FreeBook; status?: Status; done: boolean; onPress: () => void }) {
  const p = usePalette();
  const [coverFailed, setCoverFailed] = useState(false);
  const busy = status === 'loading';
  return (
    <Tap onPress={onPress} disabled={busy} scale={0.98} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 }}>
      <View style={{ width: 52, height: 78, borderRadius: 5, overflow: 'hidden', backgroundColor: p.surface, alignItems: 'center', justifyContent: 'center' }}>
        {!coverFailed ? (
          <Image source={{ uri: book.cover, headers: coverHeaders(GUTENBERG_HEADERS) }} style={{ width: 52, height: 78 }} contentFit="cover" transition={p.ink ? 0 : 150} onError={() => setCoverFailed(true)} />
        ) : (
          <BookOpen size={18} color={p.faint} />
        )}
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Txt v="label" numberOfLines={2} style={{ fontFamily: fonts.display, fontSize: 16, lineHeight: 20 }}>
          {book.title}
        </Txt>
        {!!book.author && (
          <Txt v="caption" tone="muted" numberOfLines={1}>
            {book.author}
          </Txt>
        )}
        {status === 'error' && (
          <Txt v="caption" tone="ember" numberOfLines={1}>
            {tx('Error al descargar, toca para reintentar', 'Download failed, tap to retry')}
          </Txt>
        )}
      </View>
      <View style={{ width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: done ? 0 : 1, borderColor: p.line, backgroundColor: done ? p.ember : 'transparent' }}>
        {busy ? (
          <ActivityIndicator size="small" color={p.ember} />
        ) : status === 'error' ? (
          <AlertCircle size={18} color={p.text} />
        ) : done ? (
          <BookOpen size={18} color={p.onEmber} />
        ) : (
          <Download size={18} color={p.soft} />
        )}
      </View>
    </Tap>
  );
}

export default function DiscoverRoute() {
  return DISCOVER_ENABLED ? <Discover /> : <Redirect href="/(tabs)/library" />;
}

function Discover() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const desktop = useDesktop();
  const column = useColumn();
  const folderUri = useLibrary((s) => s.folderUri);
  const downloaded = useLibrary((s) => s.downloaded);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [lang, setLang] = useState<Lang>(isEs ? 'es' : 'en');
  const [books, setBooks] = useState<FreeBook[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<Record<number, Status>>({});
  const loadingMore = useRef(false);

  useEffect(() => {
    const t = setTimeout(() => setQuery(q), 450);
    return () => clearTimeout(t);
  }, [q]);

  const firstPage = catalogUrl({ search: query, language: lang || undefined });
  const loading = loadedUrl !== firstPage;
  const current = useRef(firstPage);
  useEffect(() => {
    current.current = firstPage;
  }, [firstPage]);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchCatalog(firstPage, ctrl.signal)
      .then((page) => {
        setBooks(page.books);
        setNext(page.next);
        setFailed(false);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoadedUrl(firstPage);
      });
    return () => ctrl.abort();
  }, [firstPage, attempt]);

  const loadMore = async () => {
    if (!next || loading || loadingMore.current) return;
    loadingMore.current = true;
    const base = firstPage;
    try {
      const page = await fetchCatalog(next);
      if (current.current !== base) return;
      setBooks((prev) => {
        const seen = new Set(prev.map((b) => b.id));
        return [...prev, ...page.books.filter((b) => !seen.has(b.id))];
      });
      setNext(page.next);
    } catch {
      setNext(null);
    } finally {
      loadingMore.current = false;
    }
  };

  const onBook = async (book: FreeBook) => {
    const s = status[book.id];
    if (s === 'loading') return;
    if (s && s !== 'error') return router.push(`/reader/${s}`);
    const name = fileNameFor(book);
    const existing = Object.values(useLibrary.getState().books).find((b) => b.fileName === name && !b.missing);
    if (existing) return router.push(`/reader/${existing.id}`);
    if (!folderUri) return pickFolder();
    setStatus((m) => ({ ...m, [book.id]: 'loading' }));
    try {
      const id = await downloadFreeBook(book);
      setStatus((m) => ({ ...m, [book.id]: id ?? 'error' }));
    } catch (e) {
      console.warn('Book download failed', e);
      setStatus((m) => ({ ...m, [book.id]: 'error' }));
    }
  };

  const header = (
    <View style={{ paddingTop: desktop ? 24 : insets.top + 6 }}>
      <View style={{ paddingBottom: 18 }}>
        <Tap onPress={goBack} accessibilityLabel={tx('Volver', 'Back')} style={{ width: 48, height: 48, marginLeft: -12, alignItems: 'center', justifyContent: 'center' }}>
          <ArrowLeft size={22} color={p.text} />
        </Tap>
        <Txt v="display" style={{ marginTop: 4 }}>{tx('Descubrir', 'Discover')}</Txt>
        <Txt v="caption" tone="muted" style={{ marginTop: 10 }}>
          {Platform.OS === 'web'
            ? tx('Tu servidor pide los libros a Project Gutenberg, que recibe tus búsquedas. Consulta derechos en tu país.', 'Your server asks Project Gutenberg for the books, and it receives your searches. Check rights in your country.')
            : tx('Project Gutenberg recibe tus búsquedas, los libros solicitados y tu IP. Consulta derechos en tu país.', 'Project Gutenberg receives your searches, requested books and IP address. Check rights in your country.')}
        </Txt>
        <Tap accessibilityRole="link" onPress={() => Linking.openURL('https://www.gutenberg.org/policy/privacy_policy.html').catch(() => Alert.alert(tx('No se pudo abrir el enlace', 'Could not open the link'), 'https://www.gutenberg.org/policy/privacy_policy.html'))} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}>
          <Txt v="caption" tone="ember">{tx('Privacidad de Project Gutenberg', 'Project Gutenberg privacy')}</Txt>
        </Tap>
      </View>
      {!folderUri && (
        <View style={{ marginTop: 12, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: p.line, backgroundColor: p.surface, gap: 12 }}>
          <Txt v="label">{tx('Elige una carpeta para guardar los libros', 'Choose a folder to save books')}</Txt>
          <Cta compact label={tx('Elegir carpeta', 'Choose folder')} onPress={pickFolder} />
        </View>
      )}
      <Input style={{ marginTop: 14, backgroundColor: p.surface, borderWidth: 1, borderColor: p.ink ? p.text : p.line, height: 50, borderRadius: 14 }}>
        <InputSlot style={{ paddingLeft: 14 }}>
          <Search size={17} color={p.muted} />
        </InputSlot>
        <InputField value={q} onChangeText={setQ} placeholder={tx('Título o autor', 'Title or author')} placeholderTextColor={p.muted} returnKeyType="search" autoCorrect={false} onSubmitEditing={() => setQuery(q)} style={{ fontFamily: fonts.ui, color: p.text, fontSize: 15 }} />
        {!!q && (
          <InputSlot accessibilityLabel={tx('Borrar búsqueda', 'Clear search')} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }} onPress={() => setQ('')}>
            <X size={16} color={p.muted} />
          </InputSlot>
        )}
      </Input>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 10, marginBottom: 8 }}>
        {LANGS.map((l) => {
          const on = l.id === lang;
          return (
            <Tap key={l.id || 'all'} feedback="select" scale={0.98} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setLang(l.id)} style={{ minHeight: 48, paddingHorizontal: 12, borderRadius: 12, backgroundColor: on ? p.emberSoft : p.surface, justifyContent: 'center' }}>
              <Txt v="label" style={{ fontSize: 14, fontFamily: on ? fonts.uiBold : fonts.uiMedium }} color={on ? p.text : p.muted}>
                {l.label}
              </Txt>
            </Tap>
          );
        })}
      </View>
    </View>
  );

  const empty = loading ? (
    <ActivityIndicator color={p.ember} style={{ marginTop: 60 }} />
  ) : (
    <View style={{ alignItems: 'center', paddingVertical: 50, gap: 14 }}>
      <Txt v="title" center>
        {failed ? tx('Sin conexión', 'No connection') : tx('Nada por aquí', 'Nothing here')}
      </Txt>
      {failed && <Cta compact kind="quiet" label={tx('Reintentar', 'Retry')} onPress={() => {
            setLoadedUrl(null);
            setAttempt((n) => n + 1);
          }} />}
    </View>
  );

  const footer = loading || failed || !(next && books.length > 0) ? null : (
    <View style={{ paddingVertical: 24, alignItems: 'center' }}>
      <ActivityIndicator color={p.ember} />
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <FlashList
        key={desktop ? 2 : 1}
        numColumns={desktop ? 2 : 1}
        data={loading || failed ? [] : books}
        keyExtractor={(b) => String(b.id)}
        extraData={{ status, downloaded, folderUri }}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        onEndReached={loadMore}
        onEndReachedThreshold={0.6}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ ...column, paddingHorizontal: desktop ? 40 : GUTTER, paddingBottom: insets.bottom + 20 }}
        showsVerticalScrollIndicator={desktop}
        renderItem={({ item, index }) => {
          const s = status[item.id];
          const done = (!!s && s !== 'loading' && s !== 'error') || (!!downloaded[item.id] && !s);
          const row = <Row book={item} status={s} done={done} onPress={() => onBook(item)} />;
          return desktop ? <View style={{ flex: 1, paddingRight: index % 2 ? 0 : 32 }}>{row}</View> : row;
        }}
      />
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: p.bg, opacity: 1 }} />
    </View>
  );
}
