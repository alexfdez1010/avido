import React, { useLayoutEffect, useRef } from 'react';
import { Text as RNText, type TextProps } from 'react-native';

type Line = { y: number; height: number };

const unclipped = { overflow: 'visible' } as const;

/** Lines of a block of text, relative to its top. */
export function linesOf(node: HTMLElement): Line[] {
  const height = node.offsetHeight;
  const lineHeight = parseFloat(getComputedStyle(node).lineHeight);
  const count = height / lineHeight;
  // Almost every paragraph is a stack of equal lines, so there is nothing to look up.
  if (lineHeight > 0 && Math.abs(count - Math.round(count)) < 0.02) {
    return Array.from({ length: Math.round(count) }, (_, i) => ({ y: i * lineHeight, height: lineHeight }));
  }
  // Mixed fonts can stretch a line. Ask the browser where each one is.
  const range = document.createRange();
  range.selectNodeContents(node);
  const top = node.getBoundingClientRect().top;
  const rects = [...range.getClientRects()].filter((r) => r.width > 0).map((r) => ({ top: r.top - top, bottom: r.bottom - top })).sort((a, b) => a.top - b.top);
  const rows: { top: number; bottom: number }[] = [];
  for (const rect of rects) {
    const row = rows[rows.length - 1];
    if (row && (rect.top + rect.bottom) / 2 < row.bottom) row.bottom = Math.max(row.bottom, rect.bottom);
    else rows.push({ ...rect });
  }
  return rows.map((row, i) => {
    const start = i === 0 ? 0 : (rows[i - 1].bottom + row.top) / 2;
    const end = i === rows.length - 1 ? height : (row.bottom + rows[i + 1].top) / 2;
    return { y: start, height: end - start };
  });
}

/** react-native-web has no `onTextLayout`, and the paged reader breaks pages between lines. */
export function MeasuredText({ style, onTextLayout, ...rest }: TextProps) {
  const ref = useRef<React.ComponentRef<typeof RNText>>(null);
  const report = useRef(onTextLayout);
  useLayoutEffect(() => {
    report.current = onTextLayout;
  });
  const measured = !!onTextLayout;
  useLayoutEffect(() => {
    const node = ref.current as unknown as HTMLElement | null;
    if (!node || !measured) return;
    const measure = () => report.current?.({ nativeEvent: { lines: linesOf(node) } } as unknown as Parameters<NonNullable<TextProps['onTextLayout']>>[0]);
    // Also runs once at the start, and again when the width, the font or the size change.
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [measured]);
  return <RNText {...rest} ref={ref} style={[unclipped, style]} />;
}
