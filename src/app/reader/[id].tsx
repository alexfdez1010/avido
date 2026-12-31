import { useKeepAwake } from 'expo-keep-awake';
import { NavigationBar } from 'expo-navigation-bar';
import { useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ArrowLeft, Bookmark as BookmarkIcon, ListTree, RotateCcw, Type, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Platform, StyleSheet, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ViewToken } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Cta, Flame, Ring, Tap, Txt, haptic } from '@/components/kit';
import { BlockView, type BlockStyle, type OnLines } from '@/components/reader/block-view';
import { DesktopBottomBar, DesktopTopBar, PageArrows, TURN_SPACE } from '@/components/reader/desktop-bars';
import { LiveToast } from '@/components/reader/live-toast';
import { PagedView } from '@/components/reader/paged-view';
import { PdfReader } from '@/components/reader/pdf-reader';
import { ReaderFooter, footerHeight, formatMinutes } from '@/components/reader/reader-footer';
import { ReaderScrubber } from '@/components/reader/reader-scrubber';
import { ReaderSettingsSheet } from '@/components/reader/settings-sheet';
import { TocSheet, type NavTab } from '@/components/reader/toc-sheet';
import { BookGate } from '@/components/server/book-gate';
import { ElsewherePill } from '@/components/server/elsewhere-pill';
import { useReaderTheme } from '@/hooks/use-reader-theme';
import { useReadingTracker } from '@/hooks/use-reading-tracker';
import { useSteadyInsets } from '@/hooks/use-steady-insets';
import { tx } from '@/i18n';
import { loadContent } from '@/lib/content';
import { dailyGoalForDate } from '@/lib/daily-goals';
import { dayKey, formatClock } from '@/lib/dates';
import { bookmarkExcerpt, clampDimmer, clampFontSize, findMatchingBookmark, locationForProgress, DIMMER_MAX } from '@/lib/reader-helpers';
import { parseSessionTarget } from '@/lib/reading-plan';
import type { Place } from '@/lib/server/merge';
import { personalCharsPerMin } from '@/lib/stats';
import type { Block, Book, BookContent, Bookmark } from '@/lib/types';
import { CHARS_PER_PAGE, FINISH_THRESHOLD } from '@/lib/types';
import { FlashList, type FlashListRef } from '@/platform/flash-list';
import { useDesktop } from '@/platform/desktop';
import { goBack } from '@/platform/go-back';
import { MEASURES, NARROW_COLUMN, READING_WIDTH } from '@/platform/layout';
import { useFullscreen, usePageWheel, useReaderShortcuts } from '@/platform/reader-input';
import { useGame } from '@/store/game';
import { useLibrary } from '@/store/library';
import { FONT_SIZE_MAX, FONT_SIZE_MIN, footerEmpty, useSettings } from '@/store/settings';
import { readingFonts } from '@/theme/fonts';
import type { ReaderTheme } from '@/theme/palette';
import { captureVolumeKeys } from '../../../modules/volume-keys';

type Item = { key: string; chars: number; type: 'head'; ch: number } | { key: string; chars: number; type: 'block'; ch: number; block: Block; i: number } | { key: string; chars: number; type: 'foot' };
type SheetState = 'none' | 'settings' | NavTab;
type JumpBack = { chapter: number; block: number; pdfPage?: number; progress: number; label: string };

/** From this width on, two pages fit without lines that are too short. */
const SPREAD_WIDTH = 1080;
type GestureBadge = { kind: 'size' | 'dimmer'; text: string };

function GoalChip({ theme }: { theme: ReaderTheme }) {
  const goal = useSettings((s) => dailyGoalForDate(s));
  const sec = useGame((s) => s.days[dayKey()]?.sec ?? 0);
  const met = sec >= goal * 60;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Ring size={22} stroke={3} value={sec / (goal * 60)} color={theme.accent} track={theme.line}>
        {met ? <Flame size={11} /> : null}
      </Ring>
      <Txt v="mono" color={theme.muted} style={{ fontSize: 11 }}>
        {Math.floor(sec / 60)}/{goal} min
      </Txt>
    </View>
  );
}

export default function ReaderRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <BookGate key={id} id={id}>
      <ReaderScreen />
    </BookGate>
  );
}

export function ReaderScreen() {
  useKeepAwake();
  const { id, targetMin: targetParam } = useLocalSearchParams<{ id: string; targetMin?: string }>();
  const targetMin = parseSessionTarget(targetParam);
  const book = useLibrary((s) => s.books[id]);
  const updateBook = useLibrary((s) => s.updateBook);
  const prefs = useSettings((s) => s.reader);
  const setReader = useSettings((s) => s.setReader);
  const eink = useSettings((s) => s.eink);
  const theme = useReaderTheme();
  const isEink = eink || theme.id === 'eink';
  const insets = useSafeAreaInsets();
  const desktop = useDesktop();
  const measure = desktop ? MEASURES[prefs.measure] : READING_WIDTH;
  const [areaWidth, setAreaWidth] = useState(0);
  const columns = desktop && prefs.spread && areaWidth >= SPREAD_WIDTH ? 2 : 1;

  const [content, setContent] = useState<BookContent | null>(null);
  const [loadPct, setLoadPct] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [chapter, setChapter] = useState(book?.location?.chapter ?? 0);
  const [blockPos, setBlockPos] = useState(book?.location?.block ?? 0);
  const [touchChrome, setChrome] = useState(false);
  // On a computer the bars are always there, and panels do not cover the text.
  const chrome = touchChrome && !desktop;
  const [sheet, setSheet] = useState<SheetState>('none');
  const covered = sheet !== 'none' && !desktop;
  const [pdfReady, setPdfReady] = useState(false);
  const textOnly = footerEmpty(prefs.footer);
  // Margins of the text. `insets` is for what is drawn over it.
  const textInsets = useSteadyInsets(textOnly ? 'text' : 'footer');
  // Text that scrolls must end where the footer starts, or its last line cannot be read.
  const footerSpace = !desktop && footerHeight(prefs.footer) ? Math.max(textInsets.bottom, 8) + footerHeight(prefs.footer) : 0;
  // Installed web apps cannot hide the clock and the battery, so nothing may scroll behind them.
  const statusBarSpace = Platform.OS === 'web' ? insets.top : 0;
  const [pos, setPos] = useState(book?.progress ?? 0);
  const [pdfTotal, setPdfTotal] = useState(book?.pdfPages ?? 0);
  const listRef = useRef<FlashListRef<Item>>(null);
  const maxRef = useRef(book?.maxProgress ?? 0);
  const [initialBlock, setInitialBlock] = useState(book?.location?.block ?? 0);
  // Where the reader was sent. While it stays on screen the place does not change, so opening a book
  // never moves it back to the top of the page, which differs between devices.
  const anchor = useRef(book?.location);
  const [enterAtEnd, setEnterAtEnd] = useState(false);
  const [jumpNonce, setJumpNonce] = useState(0);
  const [jumpBack, setJumpBack] = useState<JumpBack | null>(null);
  const [gestureBadge, setGestureBadge] = useState<GestureBadge | null>(null);
  const badgeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const paged = prefs.layout === 'paged';
  const volumeKeys = Platform.OS === 'android' && prefs.volumeKeys;
  const charsPerMin = useMemo(() => personalCharsPerMin(useGame.getState().days), []);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPosition = useRef<Partial<Book> | null>(null);
  const scrollY = useRef(0);
  const viewH = useRef(0);
  const viewW = useRef(0);
  const contentH = useRef(0);

  const dimmerSV = useSharedValue(isEink ? 0 : prefs.dimmer);
  const dimmerStartRef = useRef(prefs.dimmer);
  const dimmerLiveRef = useRef(prefs.dimmer);
  const pinchStartRef = useRef(prefs.size);
  const pinchLastRef = useRef(prefs.size);

  useEffect(() => {
    dimmerSV.set(isEink ? 0 : prefs.dimmer);
    dimmerLiveRef.current = prefs.dimmer;
  }, [dimmerSV, isEink, prefs.dimmer]);

  const showBadge = useCallback((badge: GestureBadge) => {
    setGestureBadge(badge);
    if (badgeTimer.current) clearTimeout(badgeTimer.current);
    badgeTimer.current = setTimeout(() => setGestureBadge(null), 750);
  }, []);

  useEffect(() => () => {
    if (badgeTimer.current) clearTimeout(badgeTimer.current);
  }, []);

  const dimmerStyle = useAnimatedStyle(() => ({
    opacity: dimmerSV.get(),
  }));

  const tracker = useReadingTracker(id, !covered && !error && (book?.format === 'pdf' ? pdfReady : !!content));
  const { poke, addPages } = tracker;
  const dismissSheet = useCallback(() => {
    setSheet('none');
    poke();
  }, [poke]);

  const savePosition = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    if (pendingPosition.current) {
      updateBook(id, pendingPosition.current);
      pendingPosition.current = null;
    }
  }, [id, updateBook]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') savePosition();
    });
    return () => {
      sub.remove();
      savePosition();
    };
  }, [savePosition]);

  const leave = useCallback(() => {
    savePosition();
    tracker.flush();
    goBack();
  }, [savePosition, tracker]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (sheet !== 'none') {
        dismissSheet();
        return true;
      }
      leave();
      return true;
    });
    return () => sub.remove();
  }, [dismissSheet, leave, sheet]);

  useEffect(() => {
    if (!book) return;
    useGame.getState().setHold(true);
    useGame.getState().startSession(book.id, !book.firstOpenedAt);
    return () => {
      useGame.getState().setHold(false);
      useGame.getState().evaluate();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (!book || book.format === 'pdf') return;
    let alive = true;
    loadContent(book, (p) => alive && setLoadPct(p), (places) => {
      // Kept even if the reader has closed, since the next time there is nothing to compare with.
      updateBook(book.id, places);
      if (!alive || !places.location) return;
      setChapter(places.location.chapter);
      setBlockPos(places.location.block);
      setInitialBlock(places.location.block);
      anchor.current = places.location;
    })
      .then((c) => {
        if (!alive) return;
        setContent(c);
        if (!book.totalChars || book.totalChars !== c.totalChars) updateBook(book.id, { totalChars: c.totalChars });
        setChapter((ch) => Math.min(ch, c.chapters.length - 1));
      })
      .catch((e) => alive && setError(String(e?.message ?? e)));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const offsets = useMemo(() => {
    if (!content) return [];
    const out: number[] = [];
    let acc = 0;
    for (const c of content.chapters) {
      out.push(acc);
      acc += c.chars;
    }
    return out;
  }, [content]);

  const chapterStops = useMemo(() => {
    if (!content || content.totalChars <= 0) return [];
    return offsets.map((o) => o / content.totalChars);
  }, [content, offsets]);

  const chapterItems = useCallback(
    (c: number): Item[] => {
      const ch = content?.chapters[c];
      if (!ch) return [];
      return [{ key: `h${c}`, chars: 0, type: 'head', ch: c }, ...ch.blocks.map((b, i) => ({ key: `${c}-${i}`, chars: b.c, type: 'block' as const, ch: c, block: b, i }))];
    },
    [content]
  );

  const items = useMemo<Item[]>(() => {
    if (!content) return [];
    const out = chapterItems(chapter);
    if (chapter === content.chapters.length - 1) out.push({ key: 'foot', chars: 0, type: 'foot' });
    return out;
  }, [chapterItems, content, chapter]);

  const { scrollItems, chapterStart } = useMemo(() => {
    const all: Item[] = [];
    const starts: number[] = [];
    if (content) {
      content.chapters.forEach((_, c) => {
        starts.push(all.length);
        all.push(...chapterItems(c));
      });
      all.push({ key: 'foot', chars: 0, type: 'foot' });
    }
    return { scrollItems: all, chapterStart: starts };
  }, [chapterItems, content]);

  const prefixes = useMemo(
    () =>
      (content?.chapters ?? []).map((ch) => {
        const out: number[] = [];
        let acc = 0;
        for (const b of ch.blocks) {
          out.push(acc);
          acc += b.c;
        }
        return out;
      }),
    [content]
  );
  const prefix = useMemo(() => prefixes[chapter] ?? [], [prefixes, chapter]);

  const record = useCallback(
    (progress: number, location?: { chapter: number; block: number }, pdfPage?: number) => {
      setPos(progress);
      if (location) setBlockPos(location.block);
      if (progress > maxRef.current) {
        const total = content?.totalChars ?? (pdfTotal ? pdfTotal * CHARS_PER_PAGE : 0);
        const pages = ((progress - maxRef.current) * total) / CHARS_PER_PAGE;
        if (pages < 60) addPages(pages);
        maxRef.current = progress;
      }
      if (saveTimer.current) clearTimeout(saveTimer.current);
      pendingPosition.current = { progress, maxProgress: maxRef.current, ...(location ? { location } : {}), ...(pdfPage ? { pdfPage } : {}) };
      saveTimer.current = setTimeout(savePosition, 400);
    },
    [addPages, content, pdfTotal, savePosition]
  );

  const staysAt = useCallback((from: { chapter: number; block: number }, to: { chapter: number; block: number }) => {
    const at = anchor.current;
    const before = (a: typeof from, b: typeof from) => a.chapter < b.chapter || (a.chapter === b.chapter && a.block <= b.block);
    if (at && before(from, at) && before(at, to)) return true;
    anchor.current = undefined;
    return false;
  }, []);

  const viewHandler = useRef<(info: { viewableItems: ViewToken<Item>[] }) => void>(() => {});
  const onViewable = useCallback((info: { viewableItems: ViewToken<Item>[] }) => viewHandler.current(info), []);
  const handleViewable = ({ viewableItems }: { viewableItems: ViewToken<Item>[] }) => {
    if (!content) return;
    poke();
    const visible = viewableItems.map((v) => v.item).filter((it): it is Exclude<Item, { type: 'foot' }> => !!it && it.type !== 'foot');
    const blocks = visible.filter((it): it is Extract<Item, { type: 'block' }> => it.type === 'block');
    const sawFoot = viewableItems.some((v) => v.item?.type === 'foot');
    let c: number;
    let charPos: number;
    let blockIdx = 0;
    if (sawFoot) {
      c = content.chapters.length - 1;
      charPos = content.totalChars;
      blockIdx = Math.max(0, content.chapters[c].blocks.length - 1);
    } else if (visible.length) {
      const first = visible[0];
      c = first.ch;
      blockIdx = first.type === 'block' ? first.i : 0;
      const last = blocks[blocks.length - 1];
      charPos = last ? offsets[last.ch] + prefixes[last.ch][last.i] + last.block.c : offsets[c];
      if (last && staysAt({ chapter: c, block: blockIdx }, { chapter: last.ch, block: last.i })) return;
    } else return;
    if (c !== chapter) {
      if (c > chapter && offsets[c] / content.totalChars >= maxRef.current - 0.0005) useGame.getState().chapterDone();
      setChapter(c);
    }
    record(Math.min(1, charPos / Math.max(1, content.totalChars)), { chapter: c, block: blockIdx });
  };
  useLayoutEffect(() => {
    viewHandler.current = handleViewable;
  });

  const makeJumpLabel = useCallback(
    (chIdx: number, p: number) => {
      if (book?.format === 'pdf') return `${tx('pág', 'p.')} ${book.pdfPage ?? 1}`;
      return `${tx('cap.', 'ch.')} ${chIdx + 1} (${Math.floor(p * 100)}%)`;
    },
    [book]
  );

  const goLocation = useCallback(
    (
      nextChapter: number,
      nextBlock: number,
      opts?: { completeCurrent?: boolean; atEnd?: boolean; saveReturn?: boolean; progressOverride?: number; closeSheet?: boolean }
    ) => {
      if (!content) return;
      const n = Math.max(0, Math.min(content.chapters.length - 1, nextChapter));
      const maxBlock = Math.max(0, content.chapters[n].blocks.length - 1);
      const b = Math.max(0, Math.min(maxBlock, nextBlock));
      poke();
      if (opts?.saveReturn) {
        setJumpBack({ chapter, block: blockPos, progress: pos, label: makeJumpLabel(chapter, pos) });
      }
      if (opts?.completeCurrent) {
        const endProgress = (offsets[chapter] + content.chapters[chapter].chars) / Math.max(1, content.totalChars);
        if (endProgress >= maxRef.current - 0.0005 && book?.location?.chapter !== n) useGame.getState().chapterDone();
        record(Math.min(1, endProgress), { chapter: n, block: b });
      } else {
        const targetChar = (offsets[n] ?? 0) + (prefixes[n]?.[b] ?? 0);
        const targetProgress = opts?.progressOverride ?? Math.min(1, targetChar / Math.max(1, content.totalChars));
        record(targetProgress, { chapter: n, block: b });
      }
      anchor.current = b > 0 && !opts?.atEnd ? { chapter: n, block: b } : undefined;
      setInitialBlock(b);
      setBlockPos(b);
      setEnterAtEnd(!!opts?.atEnd);
      setChapter(n);
      setJumpNonce((k) => k + 1);
      if (opts?.closeSheet !== false && !desktop) setSheet('none');
      if (!paged) {
        const idx = (chapterStart[n] ?? 0) + (b > 0 ? b + 1 : 0);
        requestAnimationFrame(() => listRef.current?.scrollToIndex({ index: idx, animated: false }));
      }
    },
    [blockPos, book?.location?.chapter, chapter, chapterStart, content, desktop, makeJumpLabel, offsets, paged, poke, pos, prefixes, record]
  );

  const goChapter = useCallback(
    (next: number, completeCurrent = false, atEnd = false, saveReturn = false) => {
      goLocation(next, 0, { completeCurrent, atEnd, saveReturn });
    },
    [goLocation]
  );

  const restoreJumpBack = useCallback(() => {
    if (!jumpBack) return;
    const target = jumpBack;
    setJumpBack(null);
    if (book?.format === 'pdf' && target.pdfPage) {
      record(target.progress, undefined, target.pdfPage);
      updateBook(id, { pdfPage: target.pdfPage, progress: target.progress });
      return;
    }
    goLocation(target.chapter, target.block, { saveReturn: false, progressOverride: target.progress });
  }, [book?.format, goLocation, id, jumpBack, record, updateBook]);

  const goElsewhere = useCallback(
    (place: Place) => {
      if (book?.format === 'pdf') {
        setJumpBack({ chapter: 0, block: 0, pdfPage: book.pdfPage ?? 1, progress: pos, label: makeJumpLabel(0, pos) });
        record(place.progress, undefined, place.pdfPage ?? 1);
        updateBook(id, { pdfPage: place.pdfPage ?? 1, progress: place.progress });
      } else if (place.location) {
        goLocation(place.location.chapter, place.location.block, { saveReturn: true, progressOverride: place.progress });
      }
    },
    [book, goLocation, id, makeJumpLabel, pos, record, updateBook]
  );

  const finish = useCallback(() => {
    savePosition();
    tracker.flush();
    useGame.getState().chapterDone();
    useGame.getState().finishBook(id);
    goBack();
  }, [id, savePosition, tracker]);

  const toggle = useCallback(() => {
    poke();
    // A click only starts a selection there.
    if (!desktop) setChrome((c) => !c);
  }, [desktop, poke]);

  const turnPage = useCallback(
    (dir: 1 | -1) => {
      if (!content) return;
      poke();
      const max = Math.max(0, contentH.current - viewH.current);
      const y = scrollY.current;
      const step = viewH.current - textInsets.bottom - 48 - prefs.size * prefs.lineHeight;
      const next = Math.max(0, Math.min(max, y + dir * step));
      scrollY.current = next;
      listRef.current?.scrollToOffset({ offset: next, animated: !eink });
    },
    [content, eink, textInsets.bottom, poke, prefs.lineHeight, prefs.size]
  );

  const onPagedPage = useCallback(
    (first: number, last: number, atEnd: boolean) => {
      if (!content) return;
      const ch = content.chapters[chapter];
      const firstItem = items[first];
      const lastItem = items[last];
      const blockIdx = firstItem?.type === 'block' ? firstItem.i : firstItem?.type === 'foot' ? Math.max(0, ch.blocks.length - 1) : 0;
      let charPos: number;
      if (atEnd || lastItem?.type === 'foot') charPos = offsets[chapter] + ch.chars;
      else if (lastItem?.type === 'block') charPos = offsets[chapter] + prefix[lastItem.i] + lastItem.block.c;
      else charPos = offsets[chapter];
      const stays = lastItem?.type === 'block' && staysAt({ chapter, block: blockIdx }, { chapter, block: lastItem.i });
      if (stays && !atEnd) return;
      // The last page of a chapter counts as read even when the book opens there.
      record(Math.min(1, charPos / Math.max(1, content.totalChars)), stays ? anchor.current : { chapter, block: blockIdx });
    },
    [chapter, content, items, offsets, prefix, record, staysAt]
  );

  const onPagedEdge = useCallback(
    (dir: 1 | -1) => {
      if (!content) return;
      if (dir > 0 && chapter < content.chapters.length - 1) goChapter(chapter + 1, true);
      else if (dir < 0 && chapter > 0) goChapter(chapter - 1, false, true);
    },
    [chapter, content, goChapter]
  );

  const onTap = useCallback(
    (x: number) => {
      if (!eink || chrome || desktop) return toggle();
      const w = viewW.current || 1;
      if (x < w * 0.3) turnPage(-1);
      else if (x > w * 0.7) turnPage(1);
      else toggle();
    },
    [chrome, desktop, eink, toggle, turnPage]
  );

  const pagedTurn = useRef<((dir: 1 | -1) => void) | null>(null);
  const volumeHandler = useRef<(dir: 1 | -1) => void>(() => {});
  useLayoutEffect(() => {
    volumeHandler.current = (dir) => (paged ? pagedTurn.current?.(dir) : turnPage(dir));
  });
  // On web the arrows, space and page keys arrive through the same callback.
  const volumeOn = (volumeKeys || Platform.OS === 'web') && !!content && !covered;
  useEffect(() => {
    if (!volumeOn) return;
    return captureVolumeKeys((dir) => volumeHandler.current(dir));
  }, [volumeOn]);

  const onDimmerStart = useCallback(() => {
    dimmerStartRef.current = dimmerLiveRef.current;
  }, []);

  const onDimmerChange = useCallback(
    (deltaRatio: number) => {
      const next = clampDimmer(dimmerStartRef.current - deltaRatio * DIMMER_MAX);
      dimmerLiveRef.current = next;
      dimmerSV.set(next);
      const brightness = Math.round((1 - next / DIMMER_MAX) * 68 + 32);
      showBadge({ kind: 'dimmer', text: `${tx('Brillo', 'Brightness')} ${brightness}%` });
    },
    [dimmerSV, showBadge]
  );

  const onDimmerEnd = useCallback(() => {
    setReader({ dimmer: dimmerLiveRef.current });
  }, [setReader]);

  const isPdf = book?.format === 'pdf';
  const pdfZoom = useRef<((dir: 1 | -1) => void) | null>(null);
  const fullscreen = useFullscreen(desktop);
  const turnPaged = useCallback((dir: 1 | -1) => pagedTurn.current?.(dir), []);
  usePageWheel(desktop && paged && !isPdf && !!content, turnPaged);

  const pinchActive = !isPdf && !volumeKeys && prefs.pinchZoom && !desktop && !covered;

  const pinchRefs = useRef({ size: prefs.size, setReader, showBadge });
  useLayoutEffect(() => {
    pinchRefs.current = { size: prefs.size, setReader, showBadge };
  });

  const pinchGesture = useMemo(() => {
    if (!pinchActive || typeof Gesture.Pinch !== 'function') return undefined;
    /* eslint-disable react-hooks/refs -- gesture callbacks run outside render */
    return Gesture.Pinch()
      .runOnJS(true)
      .onStart(() => {
        pinchStartRef.current = pinchRefs.current.size;
        pinchLastRef.current = pinchRefs.current.size;
      })
      .onUpdate((e) => {
        const next = clampFontSize(pinchStartRef.current * e.scale, FONT_SIZE_MIN, FONT_SIZE_MAX);
        if (next !== pinchLastRef.current) {
          pinchLastRef.current = next;
          pinchRefs.current.setReader({ size: next });
          haptic('select');
          pinchRefs.current.showBadge({ kind: 'size', text: `${next} pt` });
        }
      });
    /* eslint-enable react-hooks/refs */
  }, [pinchActive]);

  const tapHandler = useRef<(x: number) => void>(() => {});
  useLayoutEffect(() => {
    tapHandler.current = onTap;
  });
  const scrollGesture = useMemo(() => {
    const tap = Gesture.Tap()
      .maxDuration(260)
      .maxDistance(10)
      .runOnJS(true)
      // eslint-disable-next-line react-hooks/refs -- gesture callback, runs outside render
      .onEnd((e) => tapHandler.current(e.x));
    return pinchGesture && typeof Gesture.Simultaneous === 'function' ? Gesture.Simultaneous(tap, pinchGesture) : tap;
  }, [pinchGesture]);

  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollY.current = e.nativeEvent.contentOffset.y;
    contentH.current = e.nativeEvent.contentSize.height;
  }, []);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    viewH.current = e.nativeEvent.layout.height;
    viewW.current = e.nativeEvent.layout.width;
  }, []);

  const st: BlockStyle = useMemo(
    () => ({ font: readingFonts[prefs.font], size: prefs.size, lineHeight: prefs.lineHeight, margin: prefs.margin, justify: prefs.justify, indent: prefs.indent, theme, measure }),
    [measure, prefs, theme]
  );

  const currentBookmark = useMemo(
    () => findMatchingBookmark(book?.bookmarks, { chapter, block: blockPos, pdfPage: book?.pdfPage ?? 1 }, !!isPdf),
    [blockPos, book?.bookmarks, book?.pdfPage, chapter, isPdf]
  );

  const toggleBookmark = useCallback(() => {
    if (!book) return;
    haptic('select');
    const existing = book.bookmarks ?? [];
    if (currentBookmark) {
      updateBook(book.id, { bookmarks: existing.filter((b) => b.id !== currentBookmark.id) });
      return;
    }
    const createdAt = Date.now();
    const bm: Bookmark = {
      id: `bm-${createdAt.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      chapter: isPdf ? 0 : chapter,
      block: isPdf ? 0 : blockPos,
      ...(isPdf ? { pdfPage: book.pdfPage ?? 1 } : {}),
      progress: pos,
      excerpt: isPdf ? `${tx('Página', 'Page')} ${book.pdfPage ?? 1}` : bookmarkExcerpt(content, chapter, blockPos, book.title),
      createdAt,
    };
    updateBook(book.id, { bookmarks: [...existing, bm] });
  }, [blockPos, book, chapter, content, currentBookmark, isPdf, pos, updateBook]);

  const deleteBookmark = useCallback(
    (bmId: string) => {
      if (!book) return;
      updateBook(book.id, { bookmarks: (book.bookmarks ?? []).filter((b) => b.id !== bmId) });
    },
    [book, updateBook]
  );

  const pickBookmark = useCallback(
    (bm: Bookmark) => {
      if (!book) return;
      if (isPdf && bm.pdfPage) {
        setJumpBack({ chapter: 0, block: 0, pdfPage: book.pdfPage ?? 1, progress: pos, label: makeJumpLabel(0, pos) });
        record(bm.progress, undefined, bm.pdfPage);
        updateBook(book.id, { pdfPage: bm.pdfPage, progress: bm.progress });
        if (!desktop) setSheet('none');
        return;
      }
      goLocation(bm.chapter, bm.block, { saveReturn: true, progressOverride: bm.progress });
    },
    [book, desktop, goLocation, isPdf, makeJumpLabel, pos, record, updateBook]
  );

  const openPanel = (next: SheetState) => {
    poke();
    setSheet((now) => (now === next ? 'none' : next));
  };
  const navOpen = sheet === 'toc' || sheet === 'bookmarks' || sheet === 'search';
  const toggleContents = () => openPanel(sheet === 'bookmarks' ? sheet : isPdf ? 'bookmarks' : 'toc');
  const zoom = (dir: 1 | -1) => {
    if (isPdf) return pdfZoom.current?.(dir);
    const size = clampFontSize(prefs.size + dir, FONT_SIZE_MIN, FONT_SIZE_MAX);
    setReader({ size });
    showBadge({ kind: 'size', text: `${size} pt` });
  };
  useReaderShortcuts(desktop && !!book && !error, (command) => {
    if (command === 'contents') toggleContents();
    else if (command === 'search') {
      if (!isPdf) setSheet('search');
    } else if (command === 'settings') openPanel('settings');
    else if (command === 'bookmark') toggleBookmark();
    else if (command === 'fullscreen') fullscreen.toggle();
    else if (command === 'close') dismissSheet();
    else zoom(command === 'larger' ? 1 : -1);
  });

  const describeScrub = useCallback(
    (ratio: number) => {
      const pct = Math.floor(ratio * 100);
      if (isPdf) {
        const total = pdfTotal || book?.pdfPages || 1;
        const page = Math.max(1, Math.min(total, Math.round(ratio * (total - 1)) + 1));
        return { title: `${tx('Página', 'Page')} ${page}`, detail: `${pct}%   ${page}/${total}` };
      }
      if (!content) return { title: `${pct}%`, detail: '' };
      const loc = locationForProgress(content, offsets, ratio);
      const totalP = Math.max(1, Math.round(content.totalChars / CHARS_PER_PAGE));
      const pNum = Math.min(totalP, Math.max(1, Math.floor(ratio * totalP) + 1));
      return {
        title: content.chapters[loc.chapter]?.title ?? `${tx('Capítulo', 'Chapter')} ${loc.chapter + 1}`,
        detail: `${pct}%   ${tx('p.', 'p.')} ${pNum}/${totalP}`,
      };
    },
    [book?.pdfPages, content, isPdf, offsets, pdfTotal]
  );

  const onScrubCommit = useCallback(
    (ratio: number) => {
      if (!book) return;
      if (isPdf) {
        const total = pdfTotal || book.pdfPages || 1;
        const page = Math.max(1, Math.min(total, Math.round(ratio * (total - 1)) + 1));
        setJumpBack({ chapter: 0, block: 0, pdfPage: book.pdfPage ?? 1, progress: pos, label: makeJumpLabel(0, pos) });
        record(ratio, undefined, page);
        updateBook(book.id, { pdfPage: page, progress: ratio });
        return;
      }
      if (!content) return;
      const loc = locationForProgress(content, offsets, ratio);
      goLocation(loc.chapter, loc.block, { saveReturn: true, progressOverride: ratio, closeSheet: false });
    },
    [book, content, goLocation, isPdf, makeJumpLabel, offsets, pdfTotal, pos, record, updateBook]
  );

  if (!book) {
    return (
      <View style={{ ...NARROW_COLUMN, flex: 1, backgroundColor: theme.bg, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
        <Txt v="title" color={theme.text}>
          {tx('Libro no encontrado', 'Book not found')}
        </Txt>
        <View style={{ marginTop: 20 }}>
          <Cta label={tx('Volver', 'Back')} onPress={() => goBack()} />
        </View>
      </View>
    );
  }

  const ch = content?.chapters[chapter];
  const chapterLeftChars = ch ? Math.max(0, offsets[chapter] + ch.chars - pos * (content?.totalChars ?? 0)) : 0;
  const minsLeft = Math.max(1, Math.round(chapterLeftChars / charsPerMin));
  const totalChars = isPdf ? (pdfTotal || book.pdfPages || 0) * CHARS_PER_PAGE : (content?.totalChars ?? book.totalChars ?? 0);
  const totalPages = isPdf ? pdfTotal || book.pdfPages || 0 : Math.max(1, Math.round(totalChars / CHARS_PER_PAGE));
  const currentPage = isPdf ? (book.pdfPage ?? 1) : Math.min(totalPages, Math.floor(pos * totalPages) + 1);
  const footerInput = {
    progress: pos,
    chapterLeftMin: isPdf || !ch ? null : chapterLeftChars / charsPerMin,
    bookLeftMin: ((1 - pos) * totalChars) / charsPerMin,
    page: currentPage,
    pages: totalPages,
    chapterTitle: isPdf ? undefined : ch?.title,
    sessionSec: tracker.sessionSec,
  };

  const renderItem = ({ item }: { item: Item }, onLines?: OnLines) => {
    if (textOnly && item.type !== 'block') return null;
    if (item.type === 'head')
      return (
        <View style={{ width: '100%', maxWidth: measure, alignSelf: 'center', paddingHorizontal: prefs.margin, paddingTop: paged ? 12 : item.ch === 0 ? desktop ? 40 : textInsets.top - statusBarSpace + 64 : 72, paddingBottom: 18 }}>
          <Txt v="eyebrow" color={theme.accent}>
            {tx('Capítulo', 'Chapter')} {item.ch + 1} {tx('de', 'of')} {content?.chapters.length}
          </Txt>
          {content && !/^h[12]$/.test(content.chapters[item.ch].blocks[0]?.k ?? '') && (
            <Txt style={{ fontFamily: 'Fraunces_600SemiBold', fontSize: prefs.size * 1.4, lineHeight: prefs.size * 1.7, color: theme.text, marginTop: 10 }}>{content.chapters[item.ch].title}</Txt>
          )}
        </View>
      );
    if (item.type === 'block') return <BlockView block={item.block} st={st} first={item.i === 0} onLines={onLines} />;
    return (
      <View style={{ width: '100%', maxWidth: measure, alignSelf: 'center', paddingHorizontal: prefs.margin, paddingTop: 40, paddingBottom: paged ? 24 : textInsets.bottom + 120 }}>
        <View style={{ paddingTop: 28, alignItems: 'center' }}>
          <Txt style={{ fontFamily: 'Fraunces_900Black_Italic', fontSize: 44, color: theme.accent }}>{tx('Fin', 'The end')}</Txt>
          <View style={{ height: 20 }} />
          <Cta label={book.finishedAt ? tx('Volver a la biblioteca', 'Back to library') : tx('Terminar libro', 'Finish book')} onPress={book.finishedAt ? leave : finish} />
        </View>
      </View>
    );
  };

  const loading = !isPdf && !content && !error;
  const canFinish = !book.finishedAt && (pos >= FINISH_THRESHOLD || (isPdf && pdfTotal > 0 && (book.pdfPage ?? 1) >= pdfTotal));
  const barsFloat = fullscreen.full && sheet === 'none';
  const position = {
    progress: pos,
    theme,
    chapterStops: isPdf ? undefined : chapterStops,
    canPrevChapter: isPdf ? (book.pdfPage ?? 1) > 1 : chapter > 0,
    canNextChapter: isPdf ? pdfTotal > 0 && (book.pdfPage ?? 1) < pdfTotal : !!content && chapter < content.chapters.length - 1,
    onPrevChapter: () => {
      if (isPdf) {
        const prevP = Math.max(1, (book.pdfPage ?? 1) - 1);
        record(pdfTotal <= 1 ? 1 : (prevP - 1) / (pdfTotal - 1), undefined, prevP);
        updateBook(id, { pdfPage: prevP });
      } else goChapter(chapter - 1, false, false, true);
    },
    onNextChapter: () => {
      if (isPdf) {
        const nextP = Math.min(pdfTotal || 1, (book.pdfPage ?? 1) + 1);
        record(pdfTotal <= 1 ? 1 : (nextP - 1) / (pdfTotal - 1), undefined, nextP);
        updateBook(id, { pdfPage: nextP });
      } else goChapter(chapter + 1, false, false, true);
    },
    describeProgress: describeScrub,
    onCommit: onScrubCommit,
  };
  const jumpBackPill = jumpBack && (
    <View style={{ alignSelf: 'center', marginBottom: 10, flexDirection: 'row', alignItems: 'center', borderRadius: 999, backgroundColor: theme.surface ?? theme.bg, borderWidth: 1, borderColor: theme.line, paddingLeft: 14, paddingRight: 4, minHeight: 40 }}>
      <Tap
        testID="reader-jump-back"
        feedback="select"
        accessibilityRole="button"
        onPress={restoreJumpBack}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingRight: 8 }}
      >
        <RotateCcw size={14} color={theme.accent} />
        <Txt v="label" color={theme.text} style={{ fontSize: 13 }}>
          {tx('Volver a', 'Back to')} {jumpBack.label}
        </Txt>
      </Tap>
      <Tap
        accessibilityRole="button"
        accessibilityLabel={tx('Descartar retorno', 'Dismiss jump back')}
        onPress={() => setJumpBack(null)}
        style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}
      >
        <X size={14} color={theme.muted} />
      </Tap>
    </View>
  );
  const contents = (docked: boolean) => (
    <TocSheet
      docked={docked}
      onTab={setSheet}
      open={navOpen}
      onClose={dismissSheet}
      chapters={content?.chapters ?? []}
      current={chapter}
      theme={theme}
      initialTab={navOpen ? sheet : 'toc'}
      content={content}
      bookmarks={book.bookmarks}
      isPdf={!!isPdf}
      charsPerMin={charsPerMin}
      onPick={(i) => goChapter(i, false, false, true)}
      onToggleBookmark={toggleBookmark}
      onPickBookmark={pickBookmark}
      onDeleteBookmark={deleteBookmark}
      onPickSearch={(chIdx, blIdx) => goLocation(chIdx, blIdx, { saveReturn: true })}
    />
  );

  return (
    <View testID={textOnly && !chrome && sheet === 'none' ? 'reader-text-only' : 'reader-screen'} style={{ flex: 1, backgroundColor: theme.bg }}>
      <StatusBar style={theme.statusBar} hidden={!chrome} animated />
      <NavigationBar hidden={textOnly && !chrome && sheet === 'none' && !error && !loading} />
      {desktop && (
        <DesktopTopBar
          theme={theme}
          title={book.title}
          subtitle={isPdf ? undefined : ch?.title}
          panel={sheet}
          pdf={!!isPdf}
          bookmarked={!!currentBookmark}
          float={barsFloat}
          visible={fullscreen.near}
          full={fullscreen.full}
          extra={
            canFinish ? (
              <Tap testID="reader-finish" accessibilityRole="button" onPress={finish} style={{ height: 36, paddingHorizontal: 14, marginRight: 8, borderRadius: 10, justifyContent: 'center', backgroundColor: theme.accent }}>
                <Txt v="label" color={theme.bg} style={{ fontSize: 14 }}>{tx('Terminar libro', 'Finish book')}</Txt>
              </Tap>
            ) : (
              <View style={{ marginRight: 12 }}>
                <GoalChip theme={theme} />
              </View>
            )
          }
          onClose={leave}
          onContents={toggleContents}
          onSearch={() => openPanel('search')}
          onSettings={() => openPanel('settings')}
          onBookmark={toggleBookmark}
          onFullscreen={fullscreen.available ? fullscreen.toggle : undefined}
          onZoom={zoom}
        />
      )}
      <View style={{ flex: 1, flexDirection: 'row' }}>
        {desktop && contents(true)}
        <View testID="reader-area" style={{ flex: 1, minWidth: 0 }} onLayout={(e) => setAreaWidth(e.nativeEvent.layout.width)}>
          {error ? (
            <View style={{ ...NARROW_COLUMN, flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
              <Txt v="title" color={theme.text} center>
                {tx('No se pudo abrir el libro', "Couldn't open the book")}
              </Txt>
              <Txt v="body" color={theme.muted} center style={{ marginTop: 10 }}>
                {error}
              </Txt>
              <View style={{ marginTop: 22 }}>
                <Cta label={tx('Volver', 'Back')} onPress={() => goBack()} />
              </View>
            </View>
          ) : loading ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
              <ActivityIndicator color={theme.accent} />
              <Txt v="mono" color={theme.muted}>
                {tx('Preparando páginas', 'Preparing pages')}{loadPct ? `  ${Math.round(loadPct * 100)}%` : '…'}
              </Txt>
            </View>
          ) : isPdf ? (
            <View style={{ flex: 1, marginTop: statusBarSpace, marginBottom: footerSpace }}>
              <PdfReader
                book={book}
                theme={theme}
                onTap={toggle}
                onError={setError}
                zoomRef={pdfZoom}
                onLoad={(n) => {
                  setPdfReady(true);
                  setPdfTotal(n);
                  if (book.pdfPages !== n) updateBook(id, { pdfPages: n, totalChars: n * CHARS_PER_PAGE });
                }}
                onPage={(page, n) => {
                  poke();
                  record(n <= 1 ? 1 : (page - 1) / (n - 1), undefined, page);
                }}
              />
            </View>
          ) : paged ? (
            <PagedView
              key={`${chapter}-${jumpNonce}`}
              items={items}
              renderItem={(item, _i, onLines) => renderItem({ item }, onLines)}
              initialIndex={initialBlock > 0 ? initialBlock + 1 : 0}
              startAtEnd={enterAtEnd}
              bg={theme.bg}
              topPad={desktop ? 32 : textInsets.top + 8}
              columns={columns}
              sidePad={desktop ? TURN_SPACE : 0}
              pageWidth={desktop ? measure : undefined}
              selectable={desktop}
              bottomPad={desktop ? 52 : (footerSpace || Math.max(textInsets.bottom, 12)) + 8}
              chrome={chrome}
              layoutKey={`${prefs.font}-${prefs.size}-${prefs.lineHeight}-${prefs.margin}-${prefs.justify}-${prefs.indent}-${footerHeight(prefs.footer)}-${textOnly}-${columns}-${measure}`}
              onPage={onPagedPage}
              onEdge={onPagedEdge}
              onToggle={toggle}
              onTurn={poke}
              animate={!isEink}
              swipeEnabled={!volumeKeys && !desktop}
              tapZones={desktop ? 'swipeOnly' : prefs.tapZones}
              turnStyle={isEink ? 'none' : prefs.turnStyle}
              edgeDimmerEnabled={prefs.edgeDimmer && !isEink && !volumeKeys}
              onDimmerStart={onDimmerStart}
              onDimmerChange={onDimmerChange}
              onDimmerEnd={onDimmerEnd}
              pinchGesture={pinchGesture}
              turnRef={pagedTurn}
              canPrev={chapter > 0}
              canNext={!!content && chapter < content.chapters.length - 1}
            />
          ) : (
            <GestureDetector gesture={scrollGesture} userSelect={desktop ? 'text' : 'none'}>
              <View testID="reader-scroll" style={{ flex: 1, marginTop: statusBarSpace, marginBottom: footerSpace }} onLayout={onLayout}>
                <FlashList
                  ref={listRef}
                  data={scrollItems}
                  contentContainerStyle={textOnly ? { paddingTop: textInsets.top - statusBarSpace + 8, paddingBottom: Math.max(textInsets.bottom, 12) + 8 } : undefined}
                  renderItem={renderItem}
                  keyExtractor={(it) => it.key}
                  getItemType={(it) => (it.type === 'block' ? it.block.k : it.type)}
                  initialScrollIndex={(chapterStart[chapter] ?? 0) + (initialBlock > 0 ? initialBlock + 1 : 0) || undefined}
                  onViewableItemsChanged={onViewable}
                  viewabilityConfig={{ itemVisiblePercentThreshold: 60, minimumViewTime: 250 }}
                  onScrollBeginDrag={poke}
                  scrollEnabled={!volumeKeys}
                  onScroll={onScroll}
                  scrollEventThrottle={32}
                  onContentSizeChange={(_, h) => {
                    contentH.current = h;
                  }}
                  showsVerticalScrollIndicator={desktop}
                  extraData={prefs}
                />
              </View>
            </GestureDetector>
          )}
          {desktop && paged && !isPdf && !!content && <PageArrows theme={theme} onTurn={turnPaged} />}
          {desktop && jumpBack && <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 4, zIndex: 16 }}>{jumpBackPill}</View>}
        </View>
        {desktop && <ReaderSettingsSheet docked open={sheet === 'settings'} onClose={dismissSheet} fixedLayout={!!isPdf} />}
      </View>
      {desktop && !textOnly && !error && !loading && (
        <DesktopBottomBar theme={theme} prefs={prefs.footer} input={footerInput} float={barsFloat} visible={fullscreen.near}>
          <ReaderScrubber {...position} />
        </DesktopBottomBar>
      )}

      {!desktop && !textOnly && !chrome && !error && !loading && <ReaderFooter prefs={prefs.footer} input={footerInput} theme={theme} margin={prefs.margin} bottomInset={textInsets.bottom} />}

      {gestureBadge && !covered && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: insets.top + (chrome || desktop ? 72 : 20),
            alignSelf: 'center',
            paddingHorizontal: 14,
            paddingVertical: 7,
            borderRadius: 999,
            backgroundColor: theme.surface ?? theme.bg,
            borderWidth: 1,
            borderColor: theme.line,
            zIndex: 40,
          }}
        >
          <Txt v="mono" color={theme.text} style={{ fontSize: 12 }}>
            {gestureBadge.text}
          </Txt>
        </View>
      )}

      {chrome && (
        <>
          <Animated.View
            entering={FadeIn.duration(160)}
            exiting={FadeOut.duration(160)}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              paddingTop: insets.top + 6,
              paddingHorizontal: 8,
              paddingBottom: 8,
              backgroundColor: theme.surface ?? theme.bg,
              borderBottomWidth: 1,
              borderBottomColor: theme.line,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
              <Tap testID="reader-close" onPress={leave} accessibilityLabel={tx('Cerrar lectura', 'Close reading')} accessibilityRole="button" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                <ArrowLeft size={22} color={theme.text} />
              </Tap>
              <View style={{ flex: 1, paddingHorizontal: 4 }}>
                <Txt v="label" color={theme.text} numberOfLines={1}>
                  {book.title}
                </Txt>
                <Txt v="caption" color={theme.muted} numberOfLines={1}>
                  {isPdf ? `${tx('Página', 'Page')} ${book.pdfPage ?? 1} ${tx('de', 'of')} ${pdfTotal || '–'}` : ch?.title}
                </Txt>
              </View>
              <Tap
                testID="reader-bookmark"
                onPress={toggleBookmark}
                accessibilityLabel={currentBookmark ? tx('Quitar marcador', 'Remove bookmark') : tx('Guardar marcador', 'Add bookmark')}
                accessibilityRole="button"
                accessibilityState={{ selected: !!currentBookmark }}
                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
              >
                <BookmarkIcon size={20} color={currentBookmark ? theme.accent : theme.text} fill={currentBookmark ? theme.accent : 'transparent'} />
              </Tap>
              <Tap
                testID="reader-toc"
                onPress={() => setSheet(isPdf ? 'bookmarks' : 'toc')}
                accessibilityLabel={isPdf ? tx('Marcadores', 'Bookmarks') : tx('Navegar por el libro', 'Navigate book')}
                accessibilityRole="button"
                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
              >
                <ListTree size={20} color={theme.text} />
              </Tap>
              <Tap testID="reader-settings" onPress={() => setSheet('settings')} accessibilityLabel={tx('Ajustes de lectura', 'Reading settings')} accessibilityRole="button" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                <Type size={20} color={theme.text} />
              </Tap>
            </View>
          </Animated.View>

          <Animated.View
            entering={FadeIn.duration(160)}
            exiting={FadeOut.duration(160)}
            style={{ position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 20 }}
          >
            {jumpBackPill}
            <View
              style={{
                paddingBottom: Math.max(insets.bottom, 12) + 4,
                paddingTop: 10,
                paddingHorizontal: 14,
                backgroundColor: theme.surface ?? theme.bg,
                borderTopWidth: 1,
                borderTopColor: theme.line,
                gap: 8,
              }}
            >
              <ReaderScrubber {...position} />

              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, gap: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 }}>
                  <Txt v="mono" color={theme.text} style={{ fontSize: 12.5 }}>
                    {Math.floor(pos * 100)}%
                  </Txt>
                  {totalPages > 0 && (
                    <Txt v="mono" color={theme.muted} numberOfLines={1} style={{ fontSize: 11 }}>
                      {tx('p.', 'p.')} {currentPage}/{totalPages}
                    </Txt>
                  )}
                  {!isPdf && content && (
                    <Txt v="mono" color={theme.muted} numberOfLines={1} style={{ fontSize: 11 }}>
                      {formatMinutes(minsLeft)}
                    </Txt>
                  )}
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <GoalChip theme={theme} />
                  <View style={{ alignItems: 'flex-end' }}>
                    <Txt v="mono" color={theme.accent} style={{ fontSize: 11.5 }}>
                      {formatClock(tracker.sessionSec)}
                    </Txt>
                    {targetMin !== null && (
                      <Txt v="caption" color={theme.muted} style={{ fontSize: 10 }}>
                        {targetMin} min
                      </Txt>
                    )}
                    {tracker.idle && (
                      <Txt v="caption" color={theme.muted} style={{ fontSize: 10 }}>
                        {tx('en pausa', 'paused')}
                      </Txt>
                    )}
                  </View>
                </View>
              </View>

              {canFinish && (
                <View style={{ paddingHorizontal: 8, paddingTop: 4 }}>
                  <Cta compact label={tx('Terminar libro', 'Finish book')} onPress={finish} />
                </View>
              )}
            </View>
          </Animated.View>
        </>
      )}

      {!isEink && (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: '#000000', zIndex: 35 }, dimmerStyle]}
        />
      )}

      {!chrome && !covered && !error && !loading && (
        <ElsewherePill theme={theme} progress={pos} bottom={desktop ? 60 : Math.max(insets.bottom, 12) + footerHeight(prefs.footer) + 12} onGo={goElsewhere} />
      )}

      <LiveToast
        theme={theme}
        top={insets.top + (chrome || desktop ? 70 : 12)}
        enabled={!textOnly && !covered && !error && !loading}
        targetEnabled={tracker.isForeground && !covered && !error && !loading}
        targetMin={targetMin}
        sessionSec={tracker.elapsedSec}
      />
      {!desktop && <ReaderSettingsSheet open={sheet === 'settings'} onClose={dismissSheet} fixedLayout={!!isPdf} />}
      {!desktop && contents(false)}
    </View>
  );
}
