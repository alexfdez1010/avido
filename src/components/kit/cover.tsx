import { Image } from 'expo-image';
import React, { memo } from 'react';
import { View } from 'react-native';

import type { Book } from '@/lib/types';
import { fonts } from '@/theme/fonts';

import { Txt } from './txt';

function hsl(h: number, s: number, l: number) {
  return `hsl(${Math.round(h)}, ${s}%, ${l}%)`;
}

export const Cover = memo(function Cover({ book, width, radius = 6 }: { book: Pick<Book, 'id' | 'title' | 'author' | 'coverUri' | 'hue' | 'format'>; width: number; radius?: number }) {
  const height = Math.round(width * 1.5);
  const small = width < 90;
  return (
    <View
      style={{
        width,
        height,
        borderRadius: radius,
        borderCurve: 'continuous',
        overflow: 'hidden',
        backgroundColor: hsl(book.hue, 32, 20),
        boxShadow: '0px 6px 10px rgba(0, 0, 0, 0.28)',
      }}
    >
      {book.coverUri ? (
        <Image source={{ uri: book.coverUri }} style={{ width, height }} contentFit="cover" transition={180} />
      ) : (
        <View style={{ padding: small ? 7 : 12, paddingTop: small ? 9 : 16, paddingBottom: book.format !== 'epub' ? 24 : small ? 8 : 12, flex: 1 }}>
          <Txt
            numberOfLines={small ? 3 : 4}
            maxFontSizeMultiplier={1.1}
            style={{ fontFamily: fonts.displayItalic, fontSize: small ? 11 : Math.max(13, width / 8), lineHeight: small ? 13 : Math.max(15, width / 6.6), color: hsl(book.hue, 30, 92) }}
          >
            {book.title}
          </Txt>
          {!!book.author && !small && (
            <Txt numberOfLines={1} maxFontSizeMultiplier={1.1} v="eyebrow" style={{ marginTop: 6, color: hsl(book.hue, 25, 76), fontSize: 8.5, letterSpacing: 1.2 }}>
              {book.author}
            </Txt>
          )}
        </View>
      )}
      <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: 'rgba(0,0,0,0.22)' }} />
      {book.format !== 'epub' && (
        <View style={{ position: 'absolute', right: 6, bottom: 6, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1 }}>
          <Txt v="eyebrow" style={{ color: '#fff', fontSize: 8, letterSpacing: 1 }}>
            {book.format}
          </Txt>
        </View>
      )}
    </View>
  );
});
