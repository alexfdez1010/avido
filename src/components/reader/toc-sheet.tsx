import { Bookmark as BookmarkIcon, Check, Search, Trash2, X } from 'lucide-react-native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, View } from 'react-native';

import { Cta, Sheet, Tap, Txt } from '@/components/kit';
import { panelTheme, SidePanel } from '@/components/reader/side-panel';
import { Input, InputField, InputSlot } from '@/components/ui/input';
import { plural, tx } from '@/i18n';
import { searchBookContent } from '@/lib/reader-helpers';
import type { BookContent, Bookmark, Chapter } from '@/lib/types';
import { CHARS_PER_PAGE } from '@/lib/types';
import { fonts } from '@/theme/fonts';
import type { ReaderTheme } from '@/theme/palette';

export type NavTab = 'toc' | 'bookmarks' | 'search';

type Props = {
  open: boolean;
  onClose: () => void;
  chapters: Chapter[];
  current: number;
  theme: ReaderTheme;
  onPick: (i: number) => void;
  initialTab?: NavTab;
  content?: BookContent | null;
  bookmarks?: Bookmark[];
  isPdf?: boolean;
  charsPerMin?: number;
  onToggleBookmark?: () => void;
  onPickBookmark?: (b: Bookmark) => void;
  onDeleteBookmark?: (id: string) => void;
  onPickSearch?: (chapter: number, block: number) => void;
  /** Shown next to the text instead of over it. The tab then belongs to the screen. */
  docked?: boolean;
  onTab?: (tab: NavTab) => void;
};

export function TocSheet({ theme: pageTheme, ...rest }: Props) {
  return <Navigation {...rest} theme={rest.docked ? panelTheme(pageTheme) : pageTheme} pageTheme={pageTheme} />;
}

function Navigation({
  open,
  onClose,
  chapters,
  current,
  theme,
  pageTheme,
  onPick,
  initialTab = 'toc',
  content = null,
  bookmarks = [],
  isPdf = false,
  charsPerMin = 1000,
  onToggleBookmark,
  onPickBookmark,
  onDeleteBookmark,
  onPickSearch,
  docked = false,
  onTab,
}: Props & { pageTheme: ReaderTheme }) {
  const listRef = useRef<FlatList<Chapter>>(null);
  const [ownTab, setOwnTab] = useState<NavTab>(isPdf ? 'bookmarks' : initialTab);
  const tab = docked ? (isPdf ? 'bookmarks' : initialTab) : ownTab;
  const setTab = docked && onTab ? onTab : setOwnTab;
  const [wasOpen, setWasOpen] = useState(open);
  const [rawQuery, setRawQuery] = useState('');
  const [query, setQuery] = useState('');

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOwnTab(isPdf ? 'bookmarks' : initialTab);
  }

  useEffect(() => {
    const t = setTimeout(() => setQuery(rawQuery), 180);
    return () => clearTimeout(t);
  }, [rawQuery]);

  useEffect(() => {
    if (!open || tab !== 'toc' || !chapters.length) return;
    const target = Math.max(0, Math.min(chapters.length - 1, current - 2));
    const timer = setTimeout(() => {
      listRef.current?.scrollToIndex({ index: target, animated: false });
    }, 60);
    return () => clearTimeout(timer);
  }, [open, tab, current, chapters.length]);

  const sortedBookmarks = useMemo(
    () => [...bookmarks].sort((a, b) => a.progress - b.progress || b.createdAt - a.createdAt),
    [bookmarks]
  );

  const hits = useMemo(
    () => (tab === 'search' && content && query.trim().length >= 2 ? searchBookContent(content, query) : []),
    [content, query, tab]
  );

  const tabs: { id: NavTab; label: string }[] = isPdf
    ? [{ id: 'bookmarks', label: tx('Marcadores', 'Bookmarks') }]
    : [
        { id: 'toc', label: tx('Índice', 'Contents') },
        { id: 'bookmarks', label: tx('Marcadores', 'Bookmarks') },
        { id: 'search', label: tx('Buscar', 'Search') },
      ];

  const body = (
      <View style={{ width: '100%', flex: 1, minHeight: tab === 'toc' ? 280 : 340 }}>
        {tabs.length > 1 ? (
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 6, marginBottom: 14, padding: 4, borderRadius: 14, backgroundColor: theme.surface ?? theme.line }}>
            {tabs.map((item) => {
              const on = item.id === tab;
              return (
                <Tap
                  key={item.id}
                  testID={`reader-nav-tab-${item.id}`}
                  feedback="select"
                  scale={0.98}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  onPress={() => setTab(item.id)}
                  style={{
                    flex: 1,
                    minHeight: 44,
                    borderRadius: 10,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: on ? theme.line : 'transparent',
                    paddingHorizontal: 6,
                  }}
                >
                  <Txt v="label" numberOfLines={1} color={on ? theme.text : theme.muted} style={{ fontSize: 13.5, fontFamily: on ? fonts.uiBold : fonts.uiMedium }}>
                    {item.label}
                  </Txt>
                </Tap>
              );
            })}
          </View>
        ) : docked ? null : (
          <Txt v="eyebrow" color={theme.muted} style={{ marginTop: 8, marginBottom: 12 }}>
            {tx('Marcadores', 'Bookmarks')}
          </Txt>
        )}

        {tab === 'toc' && (
          <FlatList
            ref={listRef}
            data={chapters}
            keyExtractor={(_, i) => String(i)}
            showsVerticalScrollIndicator={docked}
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: 16 }}
            onScrollToIndexFailed={({ index, averageItemLength }) => {
              listRef.current?.scrollToOffset({ offset: Math.max(0, index * (averageItemLength || 52)), animated: false });
            }}
            renderItem={({ item: c, index: i }) => {
              const on = i === current;
              const done = i < current;
              const mins = Math.max(1, Math.round(c.chars / Math.max(200, charsPerMin)));
              const pages = Math.max(1, Math.round(c.chars / CHARS_PER_PAGE));
              return (
                <Tap
                  feedback="select"
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => onPick(i)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingVertical: 12,
                    paddingHorizontal: 12,
                    borderRadius: 12,
                    backgroundColor: on ? theme.line : 'transparent',
                    gap: 12,
                  }}
                >
                  <View style={{ minWidth: 32, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    {done ? (
                      <Check size={14} color={theme.muted} />
                    ) : (
                      <Txt v="mono" color={on ? theme.accent : theme.muted} numberOfLines={1}>
                        {String(i + 1).padStart(2, '0')}
                      </Txt>
                    )}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Txt v="label" color={on ? theme.accent : done ? theme.muted : theme.text} numberOfLines={2} style={{ fontSize: 15, fontFamily: on ? fonts.uiBold : fonts.uiMedium }}>
                      {c.title}
                    </Txt>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 1 }}>
                    <Txt v="mono" color={on ? theme.accent : theme.muted} style={{ fontSize: 11 }}>
                      ~{mins} min
                    </Txt>
                    <Txt v="caption" color={theme.muted} style={{ fontSize: 10.5 }}>
                      {pages} {tx('pág', 'pp')}
                    </Txt>
                  </View>
                </Tap>
              );
            }}
          />
        )}

        {tab === 'bookmarks' && (
          sortedBookmarks.length === 0 ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 32, gap: 12 }}>
              <BookmarkIcon size={32} color={theme.muted} />
              <Txt v="title" color={theme.text} center>
                {tx('Sin marcadores aún', 'No bookmarks yet')}
              </Txt>
              {onToggleBookmark && (
                <View style={{ marginTop: 6 }}>
                  <Cta compact label={tx('Guardar posición actual', 'Bookmark this page')} onPress={onToggleBookmark} />
                </View>
              )}
            </View>
          ) : (
            <FlatList
              data={sortedBookmarks}
              keyExtractor={(b) => b.id}
              showsVerticalScrollIndicator={docked}
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingBottom: 16, gap: 6 }}
              renderItem={({ item: bm }) => {
                const label = isPdf
                  ? `${tx('Página', 'Page')} ${bm.pdfPage ?? 1}`
                  : chapters[bm.chapter]?.title ?? `${tx('Capítulo', 'Chapter')} ${bm.chapter + 1}`;
                return (
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      borderRadius: 14,
                      backgroundColor: theme.surface ?? theme.line,
                      paddingLeft: 14,
                      paddingRight: 4,
                      paddingVertical: 10,
                      gap: 8,
                    }}
                  >
                    <Tap
                      feedback="select"
                      accessibilityRole="button"
                      onPress={() => onPickBookmark?.(bm)}
                      style={{ flex: 1, gap: 4, paddingVertical: 2 }}
                    >
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                        <Txt v="eyebrow" color={theme.accent} numberOfLines={1} style={{ flex: 1, fontSize: 9.5 }}>
                          {label}
                        </Txt>
                        <Txt v="mono" color={theme.muted} style={{ fontSize: 11 }}>
                          {Math.floor(bm.progress * 100)}%
                        </Txt>
                      </View>
                      <Txt v="body" color={theme.text} numberOfLines={2} style={{ fontSize: 14, lineHeight: 19 }}>
                        {bm.excerpt}
                      </Txt>
                    </Tap>
                    {onDeleteBookmark && (
                      <Tap
                        testID={`reader-bookmark-delete-${bm.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={tx('Eliminar marcador', 'Delete bookmark')}
                        feedback="select"
                        onPress={() => onDeleteBookmark(bm.id)}
                        style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
                      >
                        <Trash2 size={16} color={theme.muted} />
                      </Tap>
                    )}
                  </View>
                );
              }}
            />
          )
        )}

        {tab === 'search' && (
          <View style={{ flex: 1, gap: 10 }}>
            <Input style={{ backgroundColor: theme.surface ?? theme.line, borderWidth: 1, borderColor: theme.line, height: 48, borderRadius: 14 }}>
              <InputSlot style={{ paddingLeft: 14 }}>
                <Search size={17} color={theme.muted} />
              </InputSlot>
              <InputField
                testID="reader-search-input"
                autoFocus={docked}
                value={rawQuery}
                onChangeText={setRawQuery}
                placeholder={tx('Buscar en el libro', 'Search in book')}
                placeholderTextColor={theme.muted}
                returnKeyType="search"
                autoCorrect={false}
                style={{ fontFamily: fonts.ui, color: theme.text, fontSize: 15 }}
              />
              {!!rawQuery && (
                <InputSlot
                  accessibilityLabel={tx('Borrar búsqueda', 'Clear search')}
                  style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
                  onPress={() => {
                    setRawQuery('');
                    setQuery('');
                  }}
                >
                  <X size={16} color={theme.muted} />
                </InputSlot>
              )}
            </Input>

            {query.trim().length < 2 ? (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 28 }}>
                <Txt v="caption" color={theme.muted} center>
                  {tx('Escribe al menos 2 letras para buscar', 'Type at least 2 letters to search')}
                </Txt>
              </View>
            ) : hits.length === 0 ? (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 28 }}>
                <Txt v="title" color={theme.text} center>
                  {tx('Sin coincidencias', 'No matches')}
                </Txt>
              </View>
            ) : (
              <>
                <Txt v="eyebrow" color={theme.muted} style={{ fontSize: 9.5 }}>
                  {hits.length} {plural(hits.length, ['coincidencia', 'coincidencias'], ['match', 'matches'])}
                </Txt>
                <FlatList
                  data={hits}
                  keyExtractor={(item, idx) => `${item.chapter}-${item.block}-${idx}`}
                  showsVerticalScrollIndicator={docked}
                  style={{ flex: 1 }}
                  contentContainerStyle={{ paddingBottom: 16, gap: 6 }}
                  keyboardShouldPersistTaps="handled"
                  renderItem={({ item }) => (
                    <Tap
                      feedback="select"
                      accessibilityRole="button"
                      onPress={() => onPickSearch?.(item.chapter, item.block)}
                      style={{
                        borderRadius: 12,
                        backgroundColor: theme.surface ?? theme.line,
                        paddingHorizontal: 14,
                        paddingVertical: 11,
                        gap: 4,
                      }}
                    >
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                        <Txt v="eyebrow" color={theme.muted} numberOfLines={1} style={{ flex: 1, fontSize: 9.5 }}>
                          {item.chapterTitle}
                        </Txt>
                        <Txt v="mono" color={theme.muted} style={{ fontSize: 10.5 }}>
                          {Math.floor(item.progress * 100)}%
                        </Txt>
                      </View>
                      <Txt v="body" color={theme.text} numberOfLines={3} style={{ fontSize: 14, lineHeight: 20 }}>
                        {item.before}
                        <Txt v="body" color={theme.accent} style={{ fontFamily: fonts.uiBold, fontSize: 14 }}>
                          {item.match}
                        </Txt>
                        {item.after}
                      </Txt>
                    </Tap>
                  )}
                />
              </>
            )}
          </View>
        )}
      </View>
  );

  if (docked) return open ? <SidePanel testID="reader-nav-panel" title={isPdf ? tx('Marcadores', 'Bookmarks') : tx('Contenido', 'Contents')} theme={pageTheme} side="left" onClose={onClose}>{body}</SidePanel> : null;
  return (
    <Sheet open={open} onClose={onClose} bg={theme.bg} fg={theme.muted} scrim="rgba(0,0,0,0.42)" scroll={false} maxHeight="78%">
      {body}
    </Sheet>
  );
}
