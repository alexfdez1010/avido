import { Image } from 'expo-image';
import React, { memo } from 'react';
import { View } from 'react-native';

import type { Book } from '@/lib/types';
import { useFileUrl } from '@/platform/file-url';
import { fonts } from '@/theme/fonts';

import { Txt } from './txt';

function hsl(h: number, s: number, l: number) {
  return `hsl(${Math.round(h)}, ${s}%, ${l}%)`;
}

export const Cover = memo(function Cover({ book, width, radius = 6 }: { book: Pick<Book, 'id' | 'title' | 'author' | 'coverUri' | 'hue' | 'format'>; width: number; radius?: number }) {
  const coverUrl = useFileUrl(book.coverUri);
  const height = Math.round(width * 1.5);
  const tiny = width < 68;
  const small = width < 96;
  const padLeft = tiny ? 7 : small ? 9 : 14;
  const padRight = tiny ? 6 : small ? 8 : 13;
  const baseSize = tiny ? 8.5 : small ? 11.5 : Math.min(24, Math.max(14, width / 7.8));
  // Shrink until the longest word fits on a line, so it never breaks in the middle.
  const longestWord = Math.max(1, ...book.title.split(/[\s-]+/).map((w) => w.length));
  const titleSize = Math.max(7, Math.min(baseSize, (width - padLeft - padRight) / (longestWord * 0.62)));
  const showAuthor = !!book.author && !small;
  const showBadge = book.format !== 'epub' && width >= 44;
  return (
    <View
      style={{
        width,
        height,
        borderRadius: radius,
        borderCurve: 'continuous',
        overflow: 'hidden',
        backgroundColor: hsl(book.hue, 32, 20),
        boxShadow: '0px 6px 10px rgba(0, 0, 0, 0.24)',
      }}
    >
      {book.coverUri ? (
        <Image source={{ uri: coverUrl }} style={{ width, height }} contentFit="cover" transition={180} />
      ) : (
        <View
          style={{
            flex: 1,
            paddingLeft: padLeft,
            paddingRight: padRight,
            paddingTop: tiny ? 8 : small ? 10 : 18,
            paddingBottom: showBadge ? (tiny ? 24 : 28) : (small ? 8 : 14),
            justifyContent: 'space-between',
          }}
        >
          {/* A thumbnail this narrow cannot fit a readable title, and its row already shows it. */}
          {width >= 48 && (
            <Txt
              numberOfLines={tiny ? 2 : small ? 3 : 4}
              textBreakStrategy="simple"
              maxFontSizeMultiplier={1.1}
              style={{
                fontFamily: fonts.displayItalic,
                fontSize: titleSize,
                lineHeight: Math.round(titleSize * 1.22),
                color: hsl(book.hue, 30, 93),
              }}
            >
              {book.title}
            </Txt>
          )}
          {showAuthor && (
            <Txt
              numberOfLines={2}
              maxFontSizeMultiplier={1.1}
              v="eyebrow"
              style={{
                color: hsl(book.hue, 24, 78),
                fontSize: width >= 150 ? 9.5 : 7.5,
                lineHeight: width >= 150 ? 13 : 10,
                letterSpacing: width >= 150 ? 1.1 : 0.7,
                paddingRight: showBadge ? (width >= 150 ? 28 : 24) : 0,
              }}
            >
              {book.author}
            </Txt>
          )}
        </View>
      )}
      <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: 'rgba(0,0,0,0.22)' }} />
      {showBadge && (
        <View style={{ position: 'absolute', right: tiny ? 4 : 6, bottom: tiny ? 4 : 6, backgroundColor: 'rgba(0,0,0,0.52)', borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1 }}>
          <Txt v="eyebrow" style={{ color: '#FFFFFF', fontSize: tiny ? 7.5 : 8, lineHeight: tiny ? 10 : 11, letterSpacing: 0.9 }}>
            {book.format}
          </Txt>
        </View>
      )}
    </View>
  );
});
