import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { ArrowUpDown, BookOpen, Check, Compass, FolderOpen, LayoutGrid, List, RefreshCw, RotateCcw, Search, Trash2, X } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import { Alert, RefreshControl, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Bar, Cover, Cta, GUTTER, PageHeader, Sheet, TAB_BAR_SPACE, Tap, Txt } from '@/components/kit';
import { Input, InputField, InputSlot } from '@/components/ui/input';
import { usePalette } from '@/hooks/use-palette';
import { formatDurationCompact } from '@/lib/dates';
import { DISCOVER_ENABLED } from '@/lib/distribution';
import { deleteBook, pickFolder, scanLibrary } from '@/lib/library';
import { clearBookCache } from '@/lib/paths';
import type { Book } from '@/lib/types';
import { useGame } from '@/store/game';
import { useLibrary, useScan } from '@/store/library';
import { useSettings, type LibrarySort } from '@/store/settings';
import { fonts } from '@/theme/fonts';
import { LOCALE, plural, tx } from '@/i18n';

type Filter = 'all' | 'reading' | 'new' | 'done';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: tx('Todos', 'All') },
  { id: 'reading', label: tx('Leyendo', 'Reading') },
  { id: 'new', label: tx('Por empezar', 'Not started') },
  { id: 'done', label: tx('Terminados', 'Finished') },
];

const SORTS: { id: LibrarySort; label: string }[] = [
  { id: 'recent', label: tx('Recientes', 'Recent') },
  { id: 'title', label: tx('Título', 'Title') },
  { id: 'author', label: tx('Autor', 'Author') },
  { id: 'progress', label: tx('Progreso', 'Progress') },
];

function BookSheet({ book, onClose }: { book: Book | null; onClose: () => void }) {
  const p = usePalette();
  const updateBook = useLibrary((s) => s.updateBook);
  if (!book) return <Sheet open={false} onClose={onClose}><View /></Sheet>;
  const pages = book.totalChars ? Math.round(book.totalChars / 1500) : book.pdfPages;
  const mb = (book.size / 1024 / 1024).toLocaleString(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return (
    <Sheet open={!!book} onClose={onClose}>
      <View style={{ width: '100%', paddingTop: 10 }}>
        <View style={{ flexDirection: 'row', gap: 18 }}>
          <Cover book={book} width={92} />
          <View style={{ flex: 1, gap: 4 }}>
            <Txt v="title" numberOfLines={3}>
              {book.title}
            </Txt>
            {!!book.author && (
              <Txt v="body" tone="muted">
                {book.author}
              </Txt>
            )}
            <Txt v="mono" tone="muted" style={{ marginTop: 6 }} numberOfLines={1}>
              {book.format.toUpperCase()}  {mb} MB{pages ? `  ~${pages} ${tx('pág', 'pp')}` : ''}
            </Txt>
          </View>
        </View>
        <View style={{ flexDirection: 'row', marginTop: 20, gap: 10 }}>
          {[
            { k: tx('Progreso', 'Progress'), v: `${Math.floor(book.progress * 100)}%` },
            { k: tx('Tiempo', 'Time'), v: book.readSeconds ? formatDurationCompact(book.readSeconds) : '—' },
            { k: tx('Estado', 'Status'), v: book.finishedAt ? tx('Leído', 'Read') : book.lastOpenedAt ? tx('Leyendo', 'Reading') : tx('Nuevo', 'New') },
          ].map((s) => (
            <View key={s.k} style={{ flex: 1, minWidth: 0, backgroundColor: p.raised, borderRadius: 12, padding: 12 }}>
              <Txt v="eyebrow" tone="muted" numberOfLines={1} style={{ fontSize: 9 }}>
                {s.k}
              </Txt>
              <Txt v="headline" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ marginTop: 4 }}>
                {s.v}
              </Txt>
            </View>
          ))}
        </View>
        <View style={{ marginTop: 20, gap: 10 }}>
          <Cta
            label={book.finishedAt ? tx('Releer', 'Read again') : book.progress > 0 ? tx('Seguir leyendo', 'Keep reading') : tx('Empezar a leer', 'Start reading')}
            onPress={() => {
              onClose();
              router.push(`/reader/${book.id}`);
            }}
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {!book.finishedAt && book.progress > 0.5 && (
              <View style={{ flex: 1 }}>
                <Cta
                  kind="quiet"
                  compact
                  label={tx('Ya lo terminé', 'I finished it')}
                  icon={<Check size={16} color={p.text} />}
                  onPress={() => {
                    useGame.getState().finishBook(book.id);
                    onClose();
                  }}
                />
              </View>
            )}
            {book.progress > 0 && !book.finishedAt && (
              <View style={{ flex: 1 }}>
                <Cta
                  kind="ghost"
                  compact
                  label={tx('Reiniciar', 'Restart')}
                  icon={<RotateCcw size={15} color={p.text} />}
                  onPress={() => {
                    updateBook(book.id, { progress: 0, location: { chapter: 0, block: 0 }, pdfPage: 1 });
                    onClose();
                  }}
                />
              </View>
            )}
          </View>
          <Cta
            kind="ghost"
            compact
            label={tx('Eliminar libro', 'Delete book')}
            icon={<Trash2 size={15} color={p.text} />}
            onPress={() =>
              Alert.alert(
                tx('¿Eliminar este libro?', 'Delete this book?'),
                tx(`Se borrará «${book.title}» de tu carpeta y del dispositivo.`, `"${book.title}" will be removed from your folder and this device.`),
                [
                  { text: tx('Cancelar', 'Cancel'), style: 'cancel' },
                  {
                    text: tx('Eliminar', 'Delete'),
                    style: 'destructive',
                    onPress: () => {
                      onClose();
                      if (!deleteBook(book)) Alert.alert(tx('No se pudo eliminar el archivo', "Couldn't delete the file"));
                    },
                  },
                ]
              )
            }
          />
          {book.format === 'epub' && (
            <Tap
              onPress={() => {
                clearBookCache(book.id);
                updateBook(book.id, { metaLoaded: false });
                scanLibrary();
                onClose();
              }}
              style={{ alignSelf: 'center', padding: 8 }}
            >
              <Txt v="caption" tone="muted">
                {tx('Volver a procesar el archivo', 'Reprocess file')}
              </Txt>
            </Tap>
          )}
        </View>
      </View>
    </Sheet>
  );
}

export default function Library() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const books = useLibrary((s) => s.books);
  const folderName = useLibrary((s) => s.folderName);
  const folderUri = useLibrary((s) => s.folderUri);
  const scan = useScan();
  const libraryView = useSettings((s) => s.libraryView);
  const librarySort = useSettings((s) => s.librarySort);
  const setSettings = useSettings((s) => s.set);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<Book | null>(null);
  const [sortOpen, setSortOpen] = useState(false);

  const cols = 3;
  const gap = 16;
  const cw = Math.floor((width - GUTTER * 2 - gap * (cols - 1)) / cols);

  const all = useMemo(() => Object.values(books).filter((b) => !b.missing), [books]);
  const counts = useMemo(
    () => ({ all: all.length, reading: all.filter((b) => b.lastOpenedAt && !b.finishedAt).length, new: all.filter((b) => !b.lastOpenedAt && !b.finishedAt).length, done: all.filter((b) => b.finishedAt).length }),
    [all]
  );
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return all
      .filter((b) => (filter === 'reading' ? b.lastOpenedAt && !b.finishedAt : filter === 'new' ? !b.lastOpenedAt && !b.finishedAt : filter === 'done' ? b.finishedAt : true))
      .filter((b) => !needle || b.title.toLowerCase().includes(needle) || b.author?.toLowerCase().includes(needle))
      .sort((a, b) => {
        if (librarySort === 'title') return a.title.localeCompare(b.title, LOCALE);
        if (librarySort === 'author') return (a.author || a.title).localeCompare(b.author || b.title, LOCALE);
        if (librarySort === 'progress') return b.progress - a.progress || a.title.localeCompare(b.title, LOCALE);
        return (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0) || a.title.localeCompare(b.title, LOCALE);
      });
  }, [all, filter, librarySort, q]);

  const iconBtn = { width: 48, height: 48, borderRadius: 14, borderWidth: 1, borderColor: p.ink ? p.text : p.line, alignItems: 'center' as const, justifyContent: 'center' as const };
  const booksSummary = `${counts.all} ${plural(counts.all, ['libro', 'libros'], ['book', 'books'])}${counts.done ? `  ${counts.done} ${plural(counts.done, ['leído', 'leídos'], ['read', 'read'])}` : ''}`;
  const header = (
    <View style={{ paddingTop: insets.top + 18 }}>
      <PageHeader
        eyebrow={booksSummary}
        title={tx('Biblioteca', 'Library')}
        right={
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Tap
              testID="library-view-toggle"
              onPress={() => setSettings({ libraryView: libraryView === 'grid' ? 'list' : 'grid' })}
              accessibilityLabel={libraryView === 'grid' ? tx('Vista lista', 'List view') : tx('Vista cuadrícula', 'Grid view')}
              style={iconBtn}
            >
              {libraryView === 'grid' ? <List size={18} color={p.soft} /> : <LayoutGrid size={18} color={p.soft} />}
            </Tap>
            <Tap
              testID="library-sort-open"
              onPress={() => setSortOpen(true)}
              accessibilityLabel={tx('Ordenar biblioteca', 'Sort library')}
              style={iconBtn}
            >
              <ArrowUpDown size={18} color={librarySort === 'recent' ? p.soft : p.ember} />
            </Tap>
            <Tap onPress={() => scanLibrary()} accessibilityLabel={tx('Actualizar', 'Refresh')} style={iconBtn}>
              <RefreshCw size={18} color={p.soft} />
            </Tap>
            {DISCOVER_ENABLED && <Tap onPress={() => router.push('/discover')} accessibilityLabel={tx('Descubrir', 'Discover')} style={[iconBtn, { backgroundColor: p.emberSoft, borderColor: 'transparent' }]}>
              <Compass size={19} color={p.ember} />
            </Tap>}
          </View>
        }
      >
        <Tap onPress={pickFolder} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, minHeight: 48 }}>
          <FolderOpen size={15} color={p.ember} />
          <Txt v="label" tone="ember" numberOfLines={1} style={{ flexShrink: 1 }}>
            {folderName ?? tx('Elegir carpeta', 'Choose folder')}
          </Txt>
          {scan.scanning && (
            <Txt v="mono" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
              {scan.message}
            </Txt>
          )}
        </Tap>
        {scan.scanning && scan.progress > 0 && scan.progress < 1 && (
          <View style={{ marginTop: 10 }}>
            <Bar value={scan.progress} height={3} />
          </View>
        )}
      </PageHeader>
      <Input style={{ marginTop: 18, backgroundColor: p.surface, borderWidth: 1, borderColor: p.ink ? p.text : p.line, height: 50, borderRadius: 14 }}>
        <InputSlot style={{ paddingLeft: 14 }}>
          <Search size={17} color={p.muted} />
        </InputSlot>
        <InputField value={q} onChangeText={setQ} placeholder={tx('Buscar título o autor', 'Search title or author')} placeholderTextColor={p.muted} returnKeyType="search" autoCorrect={false} style={{ fontFamily: fonts.ui, color: p.text, fontSize: 15 }} />
        {!!q && (
          <InputSlot accessibilityLabel={tx('Borrar búsqueda', 'Clear search')} style={{ width: 48, height: 48, justifyContent: 'center' }} onPress={() => setQ('')}>
            <X size={16} color={p.muted} />
          </InputSlot>
        )}
      </Input>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10, marginBottom: 22, marginHorizontal: -GUTTER }} contentContainerStyle={{ gap: 8, paddingHorizontal: GUTTER }}>
        {FILTERS.map((f) => {
          const on = f.id === filter;
          return (
            <Tap key={f.id} feedback="select" scale={0.98} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setFilter(f.id)} style={{ minHeight: 48, paddingHorizontal: 12, borderRadius: 12, backgroundColor: on ? p.emberSoft : p.surface, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Txt v="label" style={{ fontSize: 14, fontFamily: on ? fonts.uiBold : fonts.uiMedium }} color={on ? p.text : p.muted}>
                {f.label}
              </Txt>
              <Txt v="mono" style={{ fontSize: 10.5 }} color={on ? p.ember : p.muted}>
                {counts[f.id]}
              </Txt>
            </Tap>
          );
        })}
      </ScrollView>
    </View>
  );

  const empty = (
    <View style={{ alignItems: 'center', paddingVertical: 50, paddingHorizontal: 20, gap: 10 }}>
      {q.trim() ? <Search size={36} color={p.muted} /> : <BookOpen size={36} color={p.ember} />}
      <Txt v="title" center>
        {q.trim() ? tx('Sin resultados', 'No results') : !folderUri ? tx('Tu biblioteca empieza aquí', 'Your library starts here') : filter !== 'all' ? tx('No hay libros en esta selección', 'No books in this selection') : tx('Aún no hay libros', 'No books yet')}
      </Txt>
      <Txt v="body" tone="muted" center>
        {q.trim() ? tx('Prueba con otro título o autor, o borra la búsqueda.', 'Try another title or author, or clear your search.') : !folderUri ? tx('Elige la carpeta donde guardas tus EPUB, PDF, TXT o Markdown para empezar a leer.', 'Choose the folder containing your EPUB, PDF, TXT or Markdown books to start reading.') : filter !== 'all' ? tx('Prueba otra selección para ver el resto de tu biblioteca.', 'Try another selection to see the rest of your library.') : tx('Añade archivos EPUB, PDF, TXT o Markdown a tu carpeta y actualiza la biblioteca.', 'Add EPUB, PDF, TXT or Markdown files to your folder and refresh your library.')}
      </Txt>
      <View style={{ marginTop: 10, gap: 8, alignItems: 'center' }}>
        {!!q.trim() && <Cta kind="quiet" label={tx('Borrar búsqueda', 'Clear search')} onPress={() => setQ('')} />}
        {folderUri && !q.trim() && filter !== 'all' && <Cta kind="quiet" label={tx('Ver todos los libros', 'Show all books')} onPress={() => setFilter('all')} />}
        {folderUri && !q.trim() && filter === 'all' && <Cta kind="quiet" label={tx('Actualizar biblioteca', 'Refresh library')} onPress={() => scanLibrary()} />}
        {!folderUri && !q.trim() && <Cta label={tx('Elegir carpeta', 'Choose folder')} onPress={pickFolder} />}
        {DISCOVER_ENABLED && !q.trim() && filter === 'all' && <Cta kind={folderUri ? 'primary' : 'ghost'} icon={<Compass size={18} color={folderUri ? p.onEmber : p.text} />} label={tx('Descubrir clásicos', 'Discover classics')} onPress={() => router.push('/discover')} />}
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <FlashList
        key={libraryView}
        data={list}
        numColumns={libraryView === 'grid' ? cols : 1}
        keyExtractor={(b) => b.id}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={{ paddingHorizontal: GUTTER, paddingBottom: insets.bottom + TAB_BAR_SPACE + 24 }}
        refreshControl={<RefreshControl refreshing={scan.scanning} onRefresh={() => scanLibrary()} tintColor={p.ember} colors={[p.ember]} progressBackgroundColor={p.surface} />}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        renderItem={({ item, index }) =>
          libraryView === 'list' ? (
            <Tap
              onPress={() => router.push(`/reader/${item.id}`)}
              onLongPress={() => setSelected(item)}
              delayLongPress={280}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 }}
            >
              <Cover book={item} width={54} radius={5} />
              <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                <Txt v="label" numberOfLines={2} style={{ fontFamily: fonts.uiBold, fontSize: 15, lineHeight: 19 }}>
                  {item.title}
                </Txt>
                {!!item.author && (
                  <Txt v="caption" tone="muted" numberOfLines={1}>
                    {item.author}
                  </Txt>
                )}
                {item.finishedAt ? (
                  <Txt v="mono" color={p.mint} style={{ fontSize: 11 }}>
                    {tx('Terminado', 'Finished')}
                  </Txt>
                ) : item.progress > 0 ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }}>
                    <View style={{ flex: 1 }}>
                      <Bar value={item.progress} height={3} />
                    </View>
                    <Txt v="mono" tone="muted" style={{ fontSize: 11 }}>
                      {Math.floor(item.progress * 100)}%
                    </Txt>
                  </View>
                ) : (
                  <Txt v="mono" tone="muted" style={{ fontSize: 11 }}>
                    {tx('Sin empezar', 'Not started')}
                  </Txt>
                )}
              </View>
            </Tap>
          ) : (
          <View style={{ flex: 1, alignItems: index % cols === 0 ? 'flex-start' : index % cols === cols - 1 ? 'flex-end' : 'center', marginBottom: 24 }}>
          <View style={{ width: cw }}>
            <Tap onPress={() => router.push(`/reader/${item.id}`)} onLongPress={() => setSelected(item)} delayLongPress={280}>
              <Cover book={item} width={cw} />
              {item.finishedAt ? (
                <View style={{ position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11, backgroundColor: p.mint, alignItems: 'center', justifyContent: 'center' }}>
                  <Check size={13} color={p.bg} strokeWidth={3} />
                </View>
              ) : !item.lastOpenedAt ? (
                <View style={{ position: 'absolute', top: -4, right: -4, width: 14, height: 14, borderRadius: 7, backgroundColor: p.ember, borderWidth: 3, borderColor: p.bg }} />
              ) : null}
            </Tap>
            {item.progress > 0 && !item.finishedAt && (
              <View style={{ marginTop: 8 }}>
                <Bar value={item.progress} height={3} />
              </View>
            )}
            <Tap onPress={() => setSelected(item)} feedback={false}>
              <Txt v="label" numberOfLines={2} style={{ marginTop: 10, fontSize: 13.5, lineHeight: 17, fontFamily: fonts.uiBold }}>
                {item.title}
              </Txt>
              {!!item.author && (
                <Txt v="caption" tone="muted" numberOfLines={1} style={{ fontSize: 12, marginTop: 1 }}>
                  {item.author}
                </Txt>
              )}
            </Tap>
          </View>
          </View>
          )
        }
      />
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: p.bg, opacity: 1 }} />
      <BookSheet book={selected} onClose={() => setSelected(null)} />
      <Sheet open={sortOpen} onClose={() => setSortOpen(false)}>
        <View style={{ width: '100%', paddingTop: 6, gap: 6 }}>
          <Txt v="eyebrow" tone="muted" style={{ marginBottom: 6 }}>
            {tx('Ordenar por', 'Sort by')}
          </Txt>
          {SORTS.map((opt) => {
            const on = librarySort === opt.id;
            return (
              <Tap
                key={opt.id}
                feedback="select"
                onPress={() => {
                  setSettings({ librarySort: opt.id });
                  setSortOpen(false);
                }}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 50, paddingHorizontal: 14, borderRadius: 12, backgroundColor: on ? p.emberSoft : 'transparent' }}
              >
                <Txt v="label" color={on ? p.ember : p.text} style={{ fontFamily: on ? fonts.uiBold : fonts.uiMedium }}>
                  {opt.label}
                </Txt>
                {on && <Check size={17} color={p.ember} />}
              </Tap>
            );
          })}
        </View>
      </Sheet>
    </View>
  );
}
