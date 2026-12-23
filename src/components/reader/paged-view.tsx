import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { LinearGradient } from 'expo-linear-gradient';

import { haptic } from '@/components/kit';
import { classifyTapZone, type TapZonePreference } from '@/lib/reader-helpers';
import type { PageTurnStyle } from '@/store/settings';

import type { OnLines, TextLine } from './block-view';

const SEGMENT_CHARS = 20000;
const SHADOW = 28;
const DIM = 0.14;
const noLines: OnLines = () => {};
const ease = Easing.out(Easing.cubic);

export type PagedItem = { key: string; chars: number };

type Box = { top: number; bottom: number };
type Page = { start: number; end: number };
/** `node` is only there on web, where moving a block does not report a new layout. */
type Measure = { node?: HTMLElement; y: number; h: number; laid?: boolean; offset?: number; lines?: TextLine[] };

type Props<T extends PagedItem> = {
  items: T[];
  renderItem: (item: T, index: number, onLines: OnLines) => React.ReactElement | null;
  initialIndex: number;
  startAtEnd?: boolean;
  bg: string;
  topPad: number;
  bottomPad: number;
  chrome: boolean;
  layoutKey: string;
  onPage: (first: number, last: number, atEnd: boolean) => void;
  onEdge: (dir: 1 | -1) => void;
  onToggle: () => void;
  onTurn?: () => void;
  animate: boolean;
  swipeEnabled: boolean;
  tapZones?: TapZonePreference;
  turnStyle?: PageTurnStyle;
  edgeDimmerEnabled?: boolean;
  onDimmerStart?: () => void;
  onDimmerChange?: (deltaRatio: number) => void;
  onDimmerEnd?: () => void;
  pinchGesture?: ReturnType<typeof Gesture.Pinch>;
  turnRef?: React.RefObject<((dir: 1 | -1) => void) | null>;
  canPrev: boolean;
  canNext: boolean;
  /** Pages side by side. */
  columns?: 1 | 2;
  /** Room at each side of the text. */
  sidePad?: number;
  /** Widest that each page gets. */
  pageWidth?: number;
  /** Lets the mouse select text. */
  selectable?: boolean;
};

function segmentsOf(items: PagedItem[]): [number, number][] {
  const out: [number, number][] = [];
  let from = 0;
  let acc = 0;
  items.forEach((it, i) => {
    acc += it.chars;
    if (acc >= SEGMENT_CHARS && i < items.length - 1) {
      out.push([from, i + 1]);
      from = i + 1;
      acc = 0;
    }
  });
  out.push([from, items.length]);
  return out;
}

function paginate(boxes: Box[], height: number): Page[] {
  if (!boxes.length || height <= 0) return [{ start: 0, end: height }];
  const pages: Page[] = [];
  let start = Math.max(0, boxes[0].top);
  const last = boxes[boxes.length - 1].bottom;
  for (let guard = 0; guard < 5000; guard++) {
    const limit = start + height;
    const over = boxes.find((b) => b.bottom > limit + 0.5 && b.bottom > start);
    if (!over) {
      pages.push({ start, end: Math.max(start, last) });
      break;
    }
    const next = over.top > start + 0.5 ? over.top : limit;
    pages.push({ start, end: next });
    start = next;
  }
  return pages;
}

export function PagedView<T extends PagedItem>({
  items,
  renderItem,
  initialIndex,
  startAtEnd,
  bg,
  topPad,
  bottomPad,
  chrome,
  layoutKey,
  onPage,
  onEdge,
  onToggle,
  onTurn,
  animate,
  swipeEnabled,
  tapZones = 'standard',
  turnStyle = 'slide',
  edgeDimmerEnabled = false,
  onDimmerStart,
  onDimmerChange,
  onDimmerEnd,
  pinchGesture,
  canPrev,
  canNext,
  turnRef,
  columns = 1,
  sidePad = 0,
  pageWidth,
  selectable = false,
}: Props<T>) {
  const effectiveStyle: PageTurnStyle = !animate ? 'none' : turnStyle;
  const usesPeek = effectiveStyle !== 'none';

  const segments = useMemo(() => segmentsOf(items), [items]);
  const initialSeg = useMemo(() => {
    if (startAtEnd) return segments.length - 1;
    const s = segments.findIndex(([a, b]) => initialIndex >= a && initialIndex < b);
    return s < 0 ? 0 : s;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segments]);
  const [seg, setSeg] = useState(initialSeg);
  const [from, to] = segments[Math.min(seg, segments.length - 1)];

  const [height, setHeight] = useState(0);
  const [width, setWidth] = useState(1);
  const [pages, setPages] = useState<Page[] | null>(null);
  const [page, setPage] = useState(0);
  const [peekPage, setPeekPage] = useState<number | null>(null);
  const [peekAbove, setPeekAbove] = useState(false);
  const measures = useRef<Map<number, Measure>>(new Map());
  const anchor = useRef<{ index: number; dy: number } | 'end' | null>(startAtEnd ? 'end' : { index: initialIndex, dy: 0 });
  const scrollRef = useRef<ScrollView>(null);
  const peekRef = useRef<ScrollView>(null);
  const scrollRef2 = useRef<ScrollView>(null);
  const peekRef2 = useRef<ScrollView>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pagesRef = useRef<Page[] | null>(null);
  const pageRef = useRef(0);
  const resetPending = useRef(false);
  const queuedDir = useRef<1 | -1 | null>(null);

  const progress = useSharedValue(0);
  const dirSV = useSharedValue(0);
  const bounceSV = useSharedValue(0);
  const styleSV = useSharedValue(effectiveStyle === 'fade' ? 1 : effectiveStyle === 'none' ? 2 : 0);
  const owned = useSharedValue(false);
  const pending = useSharedValue(false);
  const widthSV = useSharedValue(1);
  const heightSV = useSharedValue(1);
  const edgeActive = useSharedValue(false);
  const canPrevSV = useSharedValue(canPrev || seg > 0);
  const canNextSV = useSharedValue(canNext || seg < segments.length - 1);
  const pageSV = useSharedValue(0);
  const pageCountSV = useSharedValue(0);
  const edgeHapticFired = useSharedValue(false);

  useLayoutEffect(() => {
    styleSV.set(effectiveStyle === 'fade' ? 1 : effectiveStyle === 'none' ? 2 : 0);
  }, [effectiveStyle, styleSV]);

  useLayoutEffect(() => {
    canPrevSV.set(canPrev || seg > 0);
    canNextSV.set(canNext || seg < segments.length - 1);
  }, [canNext, canNextSV, canPrev, canPrevSV, seg, segments.length]);

  useLayoutEffect(() => {
    pageSV.set(page);
    pageCountSV.set(pages?.length ?? 0);
  }, [page, pageCountSV, pageSV, pages?.length]);

  const compute = useCallback(() => {
    const m = measures.current;
    for (let i = from; i < to; i++) if (!m.get(i)?.laid) return;
    if (m.get(from)?.node) {
      const top = m.get(from)!.node!.getBoundingClientRect().top;
      for (let i = from; i < to; i++) {
        const it = m.get(i)!;
        const rect = it.node!.getBoundingClientRect();
        it.y = rect.top - top;
        it.h = rect.height;
      }
    }
    const boxes: Box[] = [];
    for (let i = from; i < to; i++) {
      const it = m.get(i)!;
      if (it.lines?.length) {
        const base = it.y + (it.offset ?? 0);
        for (const l of it.lines) boxes.push({ top: base + l.y, bottom: base + l.y + l.height });
      } else if (it.h > 0) boxes.push({ top: it.y, bottom: it.y + it.h });
    }
    boxes.sort((a, b) => a.top - b.top);
    const next = paginate(boxes, height);
    let target = 0;
    const a = anchor.current;
    if (a === 'end') target = next.length - 1;
    else if (a) {
      const mm = m.get(Math.max(from, Math.min(to - 1, a.index)));
      const y = (mm?.y ?? 0) + a.dy;
      next.forEach((p, i) => {
        if (p.start <= y + 1) target = i;
      });
    }
    pagesRef.current = next;
    setPages(next);
    setPage(target - (target % columns));
  }, [columns, from, to, height]);

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(compute, 40);
  }, [compute]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  useEffect(() => {
    schedule();
  }, [height, layoutKey, schedule]);

  const indexAt = useCallback(
    (y: number) => {
      let found = from;
      for (let i = from; i < to; i++) {
        const mm = measures.current.get(i);
        if (mm && mm.y <= y + 0.5) found = i;
      }
      return found;
    },
    [from, to]
  );

  const showPeek = useCallback((n: number) => {
    const ps = pagesRef.current;
    if (ps && n >= 0 && n < ps.length) {
      peekRef.current?.scrollTo({ y: ps[n].start, animated: false });
      if (ps[n + 1]) peekRef2.current?.scrollTo({ y: ps[n + 1].start, animated: false });
      setPeekPage(n);
      return true;
    }
    setPeekPage(null);
    return false;
  }, []);

  const animatedTurnRef = useRef<(dir: 1 | -1) => void>(() => {});

  const reset = useCallback(() => {
    resetPending.current = false;
    progress.set(0);
    dirSV.set(0);
    setPeekAbove(false);
    requestAnimationFrame(() => {
      showPeek(pageRef.current + columns);
      const q = queuedDir.current;
      if (q) {
        queuedDir.current = null;
        animatedTurnRef.current(q);
      }
    });
  }, [columns, dirSV, progress, showPeek]);

  useLayoutEffect(() => {
    pageRef.current = page;
    const p = pages?.[page];
    if (!p) return;
    scrollRef.current?.scrollTo({ y: p.start, animated: false });
    const right = columns > 1 ? pages?.[page + 1] : undefined;
    if (right) scrollRef2.current?.scrollTo({ y: right.start, animated: false });
    const shown = right ?? p;
    if (resetPending.current) requestAnimationFrame(() => requestAnimationFrame(reset));
    else showPeek(page + columns);
    const first = indexAt(p.start);
    const last = indexAt(Math.max(shown.start, shown.end - 1));
    const mm = measures.current.get(first);
    anchor.current = { index: first, dy: p.start - (mm?.y ?? 0) };
    onPage(first, last, seg === segments.length - 1 && page + columns >= pages.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, pages]);

  const turn = useCallback(
    (dir: 1 | -1) => {
      const ps = pagesRef.current;
      if (!ps) return;
      onTurn?.();
      const n = pageRef.current + dir * columns;
      if (n >= 0 && n < ps.length) {
        setPage(n);
        return;
      }
      const ns = seg + dir;
      if (ns < 0 || ns >= segments.length) return onEdge(dir);
      measures.current = new Map();
      pagesRef.current = null;
      setPages(null);
      anchor.current = dir > 0 ? { index: segments[ns][0], dy: 0 } : 'end';
      setSeg(ns);
    },
    [columns, onEdge, onTurn, seg, segments]
  );

  const prepare = useCallback(
    (dir: 1 | -1) => {
      const ps = pagesRef.current;
      const n = pageRef.current + dir * columns;
      const inside = !!ps && n >= 0 && n < ps.length;
      const more = dir > 0 ? seg < segments.length - 1 || canNext : seg > 0 || canPrev;
      if (!ps || (!inside && !more)) {
        dirSV.set(0);
        progress.set(0);
        return false;
      }
      onTurn?.();
      if (dir < 0 || peekPage !== n) showPeek(n);
      setPeekAbove(dir < 0);
      return true;
    },
    [canNext, canPrev, columns, dirSV, onTurn, peekPage, progress, seg, segments.length, showPeek]
  );

  const finish = useCallback(
    (dir: 1 | -1) => {
      resetPending.current = true;
      turn(dir);
      setTimeout(() => resetPending.current && reset(), 700);
    },
    [reset, turn]
  );

  const cancel = useCallback(() => {
    dirSV.set(0);
    setPeekAbove(false);
    showPeek(pageRef.current + columns);
  }, [columns, dirSV, showPeek]);

  const edgeFeedback = useCallback(() => {
    haptic('light');
  }, []);

  const animatedTurn = useCallback(
    (dir: 1 | -1) => {
      if (effectiveStyle === 'none') {
        turn(dir);
        return;
      }
      const activeDir = dirSV.get() as 1 | -1 | 0;
      if (activeDir !== 0) {
        // Interrupt the current animation cleanly and commit immediately instead of dropping rapid taps.
        cancelAnimation(progress);
        queuedDir.current = dir;
        if (!resetPending.current) finish(activeDir);
        return;
      }
      dirSV.set(dir);
      progress.set(0);
      if (!prepare(dir)) return;
      const duration = effectiveStyle === 'fade' ? 140 : 200;
      progress.set(
        withTiming(1, { duration, easing: ease }, (done) => {
          if (done) scheduleOnRN(finish, dir);
        })
      );
    },
    [dirSV, effectiveStyle, finish, prepare, progress, turn]
  );

  useLayoutEffect(() => {
    animatedTurnRef.current = animatedTurn;
  }, [animatedTurn]);

  const handlers = useRef({
    turn,
    animatedTurn,
    prepare,
    finish,
    cancel,
    onToggle,
    chrome,
    width,
    height,
    tapZones,
    edgeFeedback,
    onDimmerStart,
    onDimmerChange,
    onDimmerEnd,
  });
  useLayoutEffect(() => {
    handlers.current = {
      turn,
      animatedTurn,
      prepare,
      finish,
      cancel,
      onToggle,
      chrome,
      width,
      height,
      tapZones,
      edgeFeedback,
      onDimmerStart,
      onDimmerChange,
      onDimmerEnd,
    };
  });
  useLayoutEffect(() => {
    if (!turnRef) return;
    turnRef.current = (dir) => (usesPeek ? handlers.current.animatedTurn(dir) : handlers.current.turn(dir));
    return () => {
      turnRef.current = null;
    };
  }, [turnRef, usesPeek]);

  const gesture = useMemo(() => {
    /* eslint-disable react-hooks/refs -- gesture callbacks run outside render */
    const jsPrepare = (dir: 1 | -1) => handlers.current.prepare(dir);
    const jsFinish = (dir: 1 | -1) => handlers.current.finish(dir);
    const jsCancel = () => handlers.current.cancel();
    const jsEdgeFeedback = () => handlers.current.edgeFeedback();
    const jsDimmerStart = () => handlers.current.onDimmerStart?.();
    const jsDimmerChange = (delta: number) => handlers.current.onDimmerChange?.(delta);
    const jsDimmerEnd = () => handlers.current.onDimmerEnd?.();
    const jsTurn = (dir: 1 | -1) => (usesPeek ? handlers.current.animatedTurn(dir) : handlers.current.turn(dir));

    const tap = Gesture.Tap()
      .maxDuration(260)
      .maxDistance(10)
      .runOnJS(true)
      .onEnd((e) => {
        const h = handlers.current;
        if (h.chrome) return h.onToggle();
        const zone = classifyTapZone(e.x, e.y, h.width, h.height, h.tapZones);
        if (zone === 'prev') jsTurn(-1);
        else if (zone === 'next') jsTurn(1);
        else h.onToggle();
      });

    if (!swipeEnabled) {
      return pinchGesture ? Gesture.Simultaneous(tap, pinchGesture) : tap;
    }

    const swipe = !usesPeek
      ? Gesture.Pan()
          .activeOffsetX([-20, 20])
          .failOffsetY([-28, 28])
          .runOnJS(true)
          .onEnd((e, success) => {
            if (!success || Math.abs(e.translationX) < 36) return;
            jsTurn(e.translationX < 0 ? 1 : -1);
          })
      : Gesture.Pan()
          .activeOffsetX([-14, 14])
          .failOffsetY([-28, 28])
          .onStart(() => {
            owned.set(dirSV.get() === 0);
            pending.set(true);
            edgeHapticFired.set(false);
          })
          .onUpdate((e) => {
            if (!owned.get()) return;
            if (pending.get()) {
              if (Math.abs(e.translationX) < 2) return;
              pending.set(false);
              const dir: 1 | -1 = e.translationX < 0 ? 1 : -1;
              const pCount = pageCountSV.get();
              const canMoveInside = pCount > 0 && (dir > 0 ? pageSV.get() < pCount - 1 : pageSV.get() > 0);
              const canMove = canMoveInside || (dir > 0 ? canNextSV.get() : canPrevSV.get());
              if (!canMove) {
                dirSV.set(0);
                if (!edgeHapticFired.get()) {
                  edgeHapticFired.set(true);
                  scheduleOnRN(jsEdgeFeedback);
                }
                const ratio = Math.min(1, Math.abs(e.translationX) / Math.max(1, widthSV.get()));
                bounceSV.set((dir > 0 ? -1 : 1) * ratio * 0.1 * widthSV.get());
                return;
              }
              dirSV.set(dir);
              progress.set(0);
              scheduleOnRN(jsPrepare, dir);
              return;
            }
            const activeDir = dirSV.get();
            if (activeDir === 0) {
              const dir: 1 | -1 = e.translationX < 0 ? 1 : -1;
              const ratio = Math.min(1, Math.abs(e.translationX) / Math.max(1, widthSV.get()));
              bounceSV.set((dir > 0 ? -1 : 1) * ratio * 0.1 * widthSV.get());
              return;
            }
            const p = (activeDir === 1 ? -e.translationX : e.translationX) / Math.max(1, widthSV.get());
            progress.set(Math.min(1, Math.max(0, p)));
          })
          .onFinalize((e) => {
            if (!owned.get()) return;
            owned.set(false);
            pending.set(false);
            if (bounceSV.get() !== 0) {
              bounceSV.set(withTiming(0, { duration: 180, easing: ease }));
            }
            const dir = dirSV.get() as 1 | -1 | 0;
            if (dir === 0) return;
            const v = dir === 1 ? -e.velocityX : e.velocityX;
            const done = v > 360 || (progress.get() > 0.25 && v > -260);
            const remaining = done ? 1 - progress.get() : progress.get();
            const base = styleSV.get() === 1 ? 140 : 200;
            progress.set(
              withTiming(done ? 1 : 0, { duration: Math.max(90, Math.round(base * Math.max(0.4, remaining))), easing: ease }, (ok) => {
                if (!ok) return;
                if (done) scheduleOnRN(jsFinish, dir);
                else scheduleOnRN(jsCancel);
              })
            );
          });

    const racers: (ReturnType<typeof Gesture.Pan> | ReturnType<typeof Gesture.Tap>)[] = [];
    if (edgeDimmerEnabled) {
      const edgeDim = Gesture.Pan()
        .hitSlop({ left: 0, width: 44 })
        .activeOffsetY([-12, 12])
        .failOffsetX([-20, 20])
        .onStart(() => {
          edgeActive.set(true);
          scheduleOnRN(jsDimmerStart);
        })
        .onUpdate((e) => {
          if (!edgeActive.get()) return;
          const span = Math.max(240, heightSV.get() * 0.6);
          scheduleOnRN(jsDimmerChange, -e.translationY / span);
        })
        .onFinalize(() => {
          if (!edgeActive.get()) return;
          edgeActive.set(false);
          scheduleOnRN(jsDimmerEnd);
        });
      racers.push(edgeDim);
    }
    racers.push(swipe, tap);
    /* eslint-enable react-hooks/refs */
    const raced = Gesture.Race(...racers);
    return pinchGesture ? Gesture.Simultaneous(raced, pinchGesture) : raced;
  }, [bounceSV, canNextSV, canPrevSV, dirSV, edgeActive, edgeDimmerEnabled, edgeHapticFired, heightSV, owned, pageCountSV, pageSV, pending, pinchGesture, progress, styleSV, swipeEnabled, usesPeek, widthSV]);

  const onWindow = useCallback((e: LayoutChangeEvent) => {
    setHeight(Math.floor(e.nativeEvent.layout.height));
  }, []);
  const onFrame = useCallback(
    (e: LayoutChangeEvent) => {
      const w = e.nativeEvent.layout.width;
      const h = e.nativeEvent.layout.height;
      setWidth(w);
      widthSV.set(w);
      heightSV.set(h);
    },
    [heightSV, widthSV]
  );

  const currentStyle = useAnimatedStyle(() => {
    const mode = styleSV.get();
    if (mode === 1) {
      return {
        opacity: dirSV.get() === 1 ? 1 - progress.get() : 1,
        transform: [{ translateX: bounceSV.get() }],
      };
    }
    return {
      opacity: 1,
      transform: [{ translateX: bounceSV.get() + (dirSV.get() === 1 ? -progress.get() * widthSV.get() : 0) }],
    };
  });
  const peekStyle = useAnimatedStyle(() => {
    const mode = styleSV.get();
    if (mode === 1) {
      return {
        opacity: dirSV.get() === -1 ? progress.get() : dirSV.get() === 1 ? 1 : 0,
        transform: [{ translateX: 0 }],
      };
    }
    return {
      opacity: 1,
      transform: [{ translateX: dirSV.get() === -1 ? -(1 - progress.get()) * widthSV.get() : 0 }],
    };
  });
  const currentDim = useAnimatedStyle(() => ({
    opacity: styleSV.get() === 0 && dirSV.get() === -1 ? (1 - progress.get()) * DIM : 0,
  }));
  const peekDim = useAnimatedStyle(() => ({
    opacity: styleSV.get() === 0 && dirSV.get() === 1 ? (1 - progress.get()) * DIM : 0,
  }));
  const currentShadow = useAnimatedStyle(() => ({
    opacity: styleSV.get() === 0 && dirSV.get() === 1 ? Math.min(1, progress.get() * 6) * (1 - progress.get() * 0.6) : 0,
  }));
  const peekShadow = useAnimatedStyle(() => ({
    opacity: styleSV.get() === 0 && dirSV.get() === -1 ? Math.min(1, (1 - progress.get()) * 6) * (0.4 + progress.get() * 0.6) : 0,
  }));

  const onItemLayout = useCallback(
    (idx: number, y: number, h: number, node?: HTMLElement) => {
      const prev = measures.current.get(idx);
      measures.current.set(idx, { ...prev, y, h, node, laid: true });
      schedule();
    },
    [schedule]
  );
  const onItemLines = useCallback(
    (idx: number, offset: number, lines: TextLine[]) => {
      const prev = measures.current.get(idx) ?? { y: 0, h: 0 };
      measures.current.set(idx, { ...prev, offset, lines });
      schedule();
    },
    [schedule]
  );

  const children: React.ReactElement[] = [];
  const copies: React.ReactElement[] = [];
  for (let i = from; i < to; i++) {
    children.push(<Measured key={items[i].key} index={i} item={items[i]} renderItem={renderItem} onItemLayout={onItemLayout} onItemLines={onItemLines} />);
    if (usesPeek || columns > 1)
      copies.push(
        <View key={items[i].key} collapsable={false}>
          {renderItem(items[i], i, noLines)}
        </View>
      );
  }

  const layer = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0, paddingTop: topPad, paddingBottom: bottomPad, backgroundColor: bg };
  const shadow = (style: object) => (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, bottom: 0, left: '100%', width: SHADOW }, style]}>
      <LinearGradient colors={['rgba(0,0,0,0.32)', 'rgba(0,0,0,0.08)', 'rgba(0,0,0,0)']} locations={[0, 0.35, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ flex: 1 }} />
    </Animated.View>
  );
  const dim = (style: object) => <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }, style]} />;

  // What does not belong to the page is covered, because lines are never cut to fit.
  const cover = (n: number | null) => {
    const p = n === null ? undefined : pages?.[n];
    const end = p ? Math.max(0, p.end - p.start) : 0;
    return end < height ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: end, bottom: 0, backgroundColor: bg }} /> : null;
  };
  const sheet = { seg, tail: height + 2 };
  const spread = { flex: 1, flexDirection: 'row' as const, width: '100%' as const, alignSelf: 'center' as const, paddingHorizontal: sidePad, ...(pageWidth ? { maxWidth: pageWidth * columns + sidePad * 2 } : null) };

  const peekLayer = usesPeek ? (
    <Animated.View key="peek" pointerEvents="none" aria-hidden style={[layer, { zIndex: peekAbove ? 2 : 0 }, peekStyle]}>
      <View style={spread}>
        <Pane {...sheet} scroller={peekRef} visible={peekPage !== null && !!pages?.[peekPage]} cover={cover(peekPage)}>
          {copies}
        </Pane>
        {columns > 1 && (
          <Pane {...sheet} scroller={peekRef2} visible={peekPage !== null && !!pages?.[peekPage + 1]} cover={cover(peekPage === null ? null : peekPage + 1)}>
            {copies}
          </Pane>
        )}
      </View>
      {dim(peekDim)}
      {shadow(peekShadow)}
    </Animated.View>
  ) : null;

  return (
    <GestureDetector gesture={gesture} userSelect={selectable ? 'text' : 'none'}>
      <View testID="reader-pages" style={{ flex: 1, overflow: 'hidden', backgroundColor: bg }} onLayout={onFrame}>
        {peekLayer}
        <Animated.View style={[layer, { zIndex: 1 }, currentStyle]}>
          <View style={spread}>
            <Pane {...sheet} scroller={scrollRef} visible={!!pages} cover={cover(page)} onLayout={onWindow}>
              {children}
            </Pane>
            {columns > 1 && (
              <Pane {...sheet} scroller={scrollRef2} visible={!!pages?.[page + 1]} cover={cover(page + 1)}>
                {copies}
              </Pane>
            )}
          </View>
          {dim(currentDim)}
          {shadow(currentShadow)}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

/** One page: the whole segment, scrolled to where the page starts. */
function Pane({ scroller, seg, tail, visible, cover, onLayout, children }: { scroller: React.RefObject<ScrollView | null>; seg: number; tail: number; visible: boolean; cover: React.ReactNode; onLayout?: (e: LayoutChangeEvent) => void; children: React.ReactNode }) {
  return (
    <View style={{ flex: 1, minWidth: 0, overflow: 'hidden' }} onLayout={onLayout}>
      <ScrollView key={seg} ref={scroller} scrollEnabled={false} showsVerticalScrollIndicator={false} style={{ opacity: visible ? 1 : 0 }}>
        {children}
        <View style={{ height: tail }} />
      </ScrollView>
      {visible ? cover : null}
    </View>
  );
}

function Measured<T extends PagedItem>({
  index,
  item,
  renderItem,
  onItemLayout,
  onItemLines,
}: {
  index: number;
  item: T;
  renderItem: Props<T>['renderItem'];
  onItemLayout: (idx: number, y: number, h: number, node?: HTMLElement) => void;
  onItemLines: (idx: number, offset: number, lines: TextLine[]) => void;
}) {
  const onLines = useCallback<OnLines>((offset, lines) => onItemLines(index, offset, lines), [index, onItemLines]);
  return (
    <View collapsable={false} onLayout={(e) => onItemLayout(index, e.nativeEvent.layout.y, e.nativeEvent.layout.height, Platform.OS === 'web' ? (e.nativeEvent as unknown as { target: HTMLElement }).target : undefined)}>
      {renderItem(item, index, onLines)}
    </View>
  );
}
