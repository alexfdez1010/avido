import { KeyRound } from 'lucide-react-native';
import React, { memo } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import type { Achievement, Tier } from '@/game/achievements';
import { usePalette } from '@/hooks/use-palette';
import { palettes, type Palette } from '@/theme/palette';

import { ACHIEVEMENT_ICONS } from './achievement-icons';

/** Closed wavy outline in a 100 × 100 box. The silhouette tells tiers apart without relying on colour. */
function seal(lobes: number, depth: number): string {
  const steps = 144;
  let d = '';
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const r = 49 - depth / 2 + (depth / 2) * Math.cos(lobes * t);
    d += `${i ? 'L' : 'M'}${(50 + r * Math.sin(t)).toFixed(2)} ${(50 - r * Math.cos(t)).toFixed(2)}`;
  }
  return `${d}Z`;
}

const SHAPES: Record<Tier, string> = { 1: seal(1, 0), 2: seal(6, 7), 3: seal(9, 8), 4: seal(18, 5) };

/** Colour that identifies a tier. The rarest one is ink rather than another hue. */
export function tierColor(p: Palette, tier: Tier): string {
  return tier === 1 ? p.muted : tier === 2 ? p.ember : tier === 3 ? p.gold : p.text;
}

/** Gold on the ink seal, in the shade that contrasts with each theme's ink. */
function iconColor(p: Palette, tier: Tier): string {
  if (tier < 4 || p.ink) return p.bg;
  return p.mode === 'dark' ? palettes.light.gold : palettes.dark.gold;
}

export const Medal = memo(function Medal({ a, unlocked, size = 72 }: { a: Achievement; unlocked: boolean; size?: number }) {
  const p = usePalette();
  const Icon = a.hint && !unlocked ? KeyRound : ACHIEVEMENT_ICONS[a.icon];
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} viewBox="0 0 100 100" style={{ position: 'absolute' }}>
        <Path d={SHAPES[a.tier]} fill={unlocked ? tierColor(p, a.tier) : p.raised} />
        {unlocked && a.tier > 1 && <Circle cx={50} cy={50} r={36} fill="none" stroke={iconColor(p, a.tier)} strokeOpacity={0.45} strokeWidth={1.6} />}
      </Svg>
      <Icon size={Math.round(size * 0.4)} color={unlocked ? iconColor(p, a.tier) : p.muted} strokeWidth={2} />
    </View>
  );
});
