import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { BookOpen, Check, ChevronDown, Compass, FolderOpen, FolderPlus, LayoutGrid, List, MoreVertical, RefreshCw, RotateCcw, Search, Trash2, X } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import { Platform, RefreshControl, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Bar, Cover, Cta, PageHeader, Sheet, Tap, Txt, useScreenInsets } from '@/components/kit';
import { CloudMark } from '@/components/server/cloud-mark';
import { Input, InputField, InputSlot } from '@/components/ui/input';
import { usePalette } from '@/hooks/use-palette';
import { LOCALE, plural, tx } from '@/i18n';
import { formatDurationCompact } from '@/lib/dates';
import { DISCOVER_ENABLED } from '@/lib/distribution';
import { deleteBook, pickFolder, scanLibrary } from '@/lib/library';
import { clearBookCache } from '@/lib/paths';
import { refreshFromServer } from '@/lib/server';
import type { Book } from '@/lib/types';
import { showAlert } from '@/platform/alert';
import { useDesktop } from '@/platform/desktop';
import { useColumn, WIDE } from '@/platform/layout';
import { pickBookFiles } from '@/platform/pick-books';
import { useGame } from '@/store/game';
import { useLibrary, useScan } from '@/store/library';
import { useServer } from '@/store/server';
import { useSettings, type LibrarySort } from '@/store/settings';
import { fonts } from '@/theme/fonts';

const web = Platform.OS === 'web';

/** Android reads a folder of the reader. Browsers take the files one by one. */
async function chooseBooks() {
  if (!web) await pickFolder();
  else if (await pickBookFiles()) await scanLibrary();
}

function refresh() {
  scanLibrary().catch(console.warn);
  void refreshFromServer();
}

type Filter = 'all' | 'reading' | 'new' | 'done';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: tx('Todos', 'All') },
  { id: 'reading', label: tx('Leyendo', 'Reading') },
  { id: 'new', label: tx('Sin leer', 'Unread') },
  { id: 'done', label: tx('Leídos', 'Finished') },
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
  const connected = useServer((s) => !!s.url);
  if (!book) return <Sheet open={false} onClose={onClose}><View /></Sheet>;
  const pages = book.totalChars ? Math.round(book.totalChars / 1500) : book.pdfPages;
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
              {book.format.toUpperCase()}{pages ? `  ~${pages} ${tx('pág', 'pp')}` : ''}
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
              showAlert(
                tx('¿Eliminar este libro?', 'Delete this book?'),
                connected
                  ? tx(`Se borrará «${book.title}» de este dispositivo y del servidor.`, `"${book.title}" will be removed from this device and the server.`)
                  : tx(`Se borrará «${book.title}» de tu carpeta y del dispositivo.`, `"${book.title}" will be removed from your folder and this device.`),
                [
                  { text: tx('Cancelar', 'Cancel'), style: 'cancel' },
                  {
                    text: tx('Eliminar', 'Delete'),
                    style: 'destructive',
                    onPress: () => {
                      onClose();
                      if (!deleteBook(book)) showAlert(tx('No se pudo eliminar el archivo', "Couldn't delete the file"));
                    },
                  },
                ]
              )
            }
          />
          {book.format === 'epub' && !book.remote && (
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

  const desktop = useDesktop();
  const column = useColumn();
  const { top, bottom, gutter } = useScreenInsets();
  const gap = desktop ? 24 : width >= WIDE ? 20 : 16;
  // On a computer the scroll bar may take some of the width.
  const inner = width - gutter * 2 - (desktop ? 16 : 0);
  const cols = desktop ? Math.floor((inner + gap) / (180 + gap)) : width >= 800 ? 4 : width >= 600 ? 3 : 2;
  const cw = Math.floor((inner - gap * (cols - 1)) / cols);
  const columns = libraryView === 'grid' ? cols : desktop ? 2 : 1;

  const all = useMemo(() => Object.values(books).filter((b) => !b.missing), [books]);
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

  const sortLabel = SORTS.find((s) => s.id === librarySort)?.label ?? SORTS[0].label;
  const iconBtn = { width: 44, height: 48, borderRadius: 14, borderWidth: p.ink ? 1 : 0, borderColor: p.ink ? p.text : 'transparent', alignItems: 'center' as const, justifyContent: 'center' as const };
  const header = (
    <View style={{ paddingTop: top }}>
      <PageHeader
        title={tx('Biblioteca', 'Library')}
        right={
          <View style={{ flexDirection: 'row', gap: 4 }}>
            <Tap
              testID="library-view-toggle"
              onPress={() => setSettings({ libraryView: libraryView === 'grid' ? 'list' : 'grid' })}
              accessibilityLabel={libraryView === 'grid' ? tx('Vista lista', 'List view') : tx('Vista cuadrícula', 'Grid view')}
              style={iconBtn}
            >
              {libraryView === 'grid' ? <List size={18} color={p.soft} /> : <LayoutGrid size={18} color={p.soft} />}
            </Tap>
            {DISCOVER_ENABLED && (
              <Tap onPress={() => router.push('/discover')} accessibilityLabel={tx('Descubrir', 'Discover')} style={[iconBtn, { backgroundColor: p.emberSoft, borderColor: 'transparent' }]}>
                <Compass size={19} color={p.ember} />
              </Tap>
            )}
          </View>
        }
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Tap testID="library-choose" onPress={chooseBooks} accessibilityRole="button" style={{ flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 }}>
            {web ? <FolderPlus size={16} color={p.ember} /> : <FolderOpen size={16} color={p.ember} />}
            <Txt v="label" tone="ember" numberOfLines={1} style={{ flexShrink: 1 }}>
              {web ? tx('Añadir libros', 'Add books') : folderName ?? tx('Elegir carpeta', 'Choose folder')}
            </Txt>
          </Tap>
          <View style={{ flex: 1, minWidth: 0 }}>
            {scan.scanning && (
              <Txt v="mono" tone="muted" numberOfLines={1}>
                {scan.message}
              </Txt>
            )}
          </View>
          {!!folderUri && (
            <Tap onPress={refresh} disabled={scan.scanning} accessibilityRole="button" accessibilityLabel={tx('Actualizar', 'Refresh')} style={[iconBtn, { opacity: scan.scanning ? 0.4 : 1 }]}>
              <RefreshCw size={18} color={p.soft} />
            </Tap>
          )}
        </View>
        {scan.scanning && scan.progress > 0 && scan.progress < 1 && (
          <View style={{ marginTop: 8 }}>
            <Bar value={scan.progress} height={3} />
          </View>
        )}
      </PageHeader>
      <View style={desktop ? { flexDirection: 'row', alignItems: 'center', gap: 20 } : undefined}>
        <Input style={{ marginTop: 0, ...(desktop ? { flex: 1, width: 'auto' } : null), backgroundColor: p.surface, borderWidth: 1, borderColor: p.ink ? p.text : p.line, height: 50, borderRadius: 14 }}>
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
        <View style={{ flexDirection: 'row', gap: 6, ...(desktop ? { width: 400 } : { marginTop: 12 }) }}>
          {FILTERS.map((f) => {
            const on = f.id === filter;
            return (
              <Tap
                key={f.id}
                feedback="select"
                scale={0.98}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => setFilter(f.id)}
                style={{ flex: 1, minHeight: 44, paddingHorizontal: 6, borderRadius: 22, backgroundColor: on ? p.text : p.surface, alignItems: 'center', justifyContent: 'center' }}
              >
                <Txt v="label" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ fontSize: 13, fontFamily: on ? fonts.uiBold : fonts.uiMedium }} color={on ? p.bg : p.muted}>
                  {f.label}
                </Txt>
              </Tap>
            );
          })}
        </View>
      </View>
      {list.length > 0 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14, marginBottom: 14 }}>
          <Txt v="mono" tone="muted" style={{ fontSize: 11.5 }}>
            {list.length} {plural(list.length, ['libro', 'libros'], ['book', 'books'])}
          </Txt>
          <Tap
            testID="library-sort-open"
            feedback="select"
            hitSlop={{ top: 7, bottom: 7 }}
            onPress={() => setSortOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={tx(`Orden actual: ${sortLabel}`, `Current sort: ${sortLabel}`)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 34, paddingHorizontal: 10, borderRadius: 12, backgroundColor: p.surface }}
          >
            <Txt v="caption" tone={librarySort === 'recent' ? 'soft' : 'ember'} style={{ fontFamily: fonts.uiMedium }}>
              {sortLabel}
            </Txt>
            <ChevronDown size={14} color={librarySort === 'recent' ? p.muted : p.ember} />
          </Tap>
        </View>
      )}
    </View>
  );

  const empty = (
    <View style={{ alignItems: 'center', paddingVertical: 50, paddingHorizontal: 20, gap: 10 }}>
      {q.trim() ? <Search size={36} color={p.muted} /> : <BookOpen size={36} color={p.ember} />}
      <Txt v="title" center>
        {q.trim() ? tx('Sin resultados', 'No results') : !folderUri ? tx('Tu biblioteca empieza aquí', 'Your library starts here') : filter !== 'all' ? tx('No hay libros en esta selección', 'No books in this selection') : tx('Aún no hay libros', 'No books yet')}
      </Txt>
      <Txt v="body" tone="muted" center>
        {q.trim() ? tx('Prueba con otro título o autor, o borra la búsqueda.', 'Try another title or author, or clear your search.') : !folderUri ? tx('Elige la carpeta donde guardas tus EPUB, PDF, TXT o Markdown para empezar a leer.', 'Choose the folder containing your EPUB, PDF, TXT or Markdown books to start reading.') : filter !== 'all' ? tx('Prueba otra selección para ver el resto de tu biblioteca.', 'Try another selection to see the rest of your library.') : web ? tx('Añade archivos EPUB, PDF, TXT o Markdown para empezar a leer.', 'Add EPUB, PDF, TXT or Markdown files to start reading.') : tx('Añade archivos EPUB, PDF, TXT o Markdown a tu carpeta y actualiza la biblioteca.', 'Add EPUB, PDF, TXT or Markdown files to your folder and refresh your library.')}
      </Txt>
      <View style={{ marginTop: 10, gap: 8, alignItems: 'center' }}>
        {!!q.trim() && <Cta kind="quiet" label={tx('Borrar búsqueda', 'Clear search')} onPress={() => setQ('')} />}
        {folderUri && !q.trim() && filter !== 'all' && <Cta kind="quiet" label={tx('Ver todos los libros', 'Show all books')} onPress={() => setFilter('all')} />}
        {web && !q.trim() && filter === 'all' && <Cta label={tx('Añadir libros', 'Add books')} onPress={chooseBooks} />}
        {!web && folderUri && !q.trim() && filter === 'all' && <Cta kind="quiet" label={tx('Actualizar biblioteca', 'Refresh library')} onPress={refresh} />}
        {!web && !folderUri && !q.trim() && <Cta label={tx('Elegir carpeta', 'Choose folder')} onPress={pickFolder} />}
        {DISCOVER_ENABLED && !q.trim() && filter === 'all' && <Cta kind={folderUri ? 'primary' : 'ghost'} icon={<Compass size={18} color={folderUri ? p.onEmber : p.text} />} label={tx('Descubrir clásicos', 'Discover classics')} onPress={() => router.push('/discover')} />}
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <FlashList
        key={`${libraryView}-${columns}`}
        data={list}
        numColumns={columns}
        keyExtractor={(b) => b.id}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={{ ...column, paddingHorizontal: gutter, paddingBottom: bottom }}
        refreshControl={<RefreshControl refreshing={scan.scanning} onRefresh={refresh} tintColor={p.ember} colors={[p.ember]} progressBackgroundColor={p.surface} />}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={desktop}
        renderItem={({ item, index }) =>
          libraryView === 'list' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, ...(desktop ? { flex: 1, paddingRight: index % 2 ? 0 : 32 } : null) }}>
              <Tap
                onPress={() => router.push(`/reader/${item.id}`)}
                onLongPress={() => setSelected(item)}
                delayLongPress={280}
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, minWidth: 0 }}
              >
                <Cover book={item} width={56} radius={5} />
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <Txt v="label" numberOfLines={2} style={{ fontFamily: fonts.uiBold, fontSize: 15.5, lineHeight: 20 }}>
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
              <CloudMark book={item} />
              <Tap
                onPress={() => setSelected(item)}
                accessibilityRole="button"
                accessibilityLabel={tx(`Opciones de ${item.title}`, `Options for ${item.title}`)}
                feedback="select"
                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
              >
                <MoreVertical size={18} color={p.muted} />
              </Tap>
            </View>
          ) : (
            // Cells are equal and covers narrower, so each one shifts a little to leave the same gap.
            <View style={{ flex: 1, paddingLeft: ((index % cols) * gap) / cols, marginBottom: 24 }}>
              <View style={{ width: cw }}>
                <Tap onPress={() => router.push(`/reader/${item.id}`)} onLongPress={() => setSelected(item)} delayLongPress={280}>
                  <Cover book={item} width={cw} />
                </Tap>
                {item.progress > 0 && !item.finishedAt && (
                  <View style={{ marginTop: 8 }}>
                    <Bar value={item.progress} height={3} />
                  </View>
                )}
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginTop: 8, gap: 4 }}>
                  <Tap onPress={() => router.push(`/reader/${item.id}`)} onLongPress={() => setSelected(item)} delayLongPress={280} feedback={false} style={{ flex: 1, minWidth: 0 }}>
                    <Txt v="label" numberOfLines={2} maxFontSizeMultiplier={1.15} style={{ fontSize: 14.5, lineHeight: 19, fontFamily: fonts.uiBold }}>
                      {item.title}
                    </Txt>
                    {!!item.author && (
                      <Txt v="caption" tone="muted" numberOfLines={1} style={{ fontSize: 12.5, marginTop: 2 }}>
                        {item.author}
                      </Txt>
                    )}
                    {!!item.finishedAt && (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}>
                        <Check size={13} color={p.mint} strokeWidth={3} />
                        <Txt v="caption" color={p.mint} style={{ fontFamily: fonts.uiMedium }}>
                          {tx('Terminado', 'Finished')}
                        </Txt>
                      </View>
                    )}
                  </Tap>
                  <CloudMark book={item} />
                  <Tap
                    onPress={() => setSelected(item)}
                    accessibilityRole="button"
                    accessibilityLabel={tx(`Opciones de ${item.title}`, `Options for ${item.title}`)}
                    feedback="select"
                    style={{ width: 40, height: 40, marginRight: -8, marginTop: -4, alignItems: 'center', justifyContent: 'center' }}
                  >
                    <MoreVertical size={17} color={p.muted} />
                  </Tap>
                </View>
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
