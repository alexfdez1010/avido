import { router } from 'expo-router';
import React, { useEffect, useMemo } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { Miga } from '@/components/mascot/miga';
import { Cta, haptic, Txt } from '@/components/kit';
import { Medal } from '@/components/trophies/medal';
import { ACHIEVEMENTS_BY_ID } from '@/game/achievements';
import type { Celebration } from '@/game/types';
import { usePalette } from '@/hooks/use-palette';
import { seededRandom } from '@/lib/hash';
import { useGame } from '@/store/game';
import { fonts } from '@/theme/fonts';
import { fmtNum, tx } from '@/i18n';

function Particle({ i, color, seed }: { i: number; color: string; seed: number }) {
  const rand = useMemo(() => seededRandom(seed * 131 + i * 17), [seed, i]);
  const angle = rand() * Math.PI * 2;
  const dist = 90 + rand() * 170;
  const size = 4 + rand() * 7;
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(120 + rand() * 120, withTiming(1, { duration: 1100 + rand() * 700, easing: Easing.out(Easing.cubic) }));
  }, [t, rand]);
  const style = useAnimatedStyle(() => ({
    opacity: 1 - t.value,
    transform: [{ translateX: Math.cos(angle) * dist * t.value }, { translateY: Math.sin(angle) * dist * t.value + 60 * t.value * t.value }, { rotate: `${t.value * 360}deg` }],
  }));
  return <Animated.View style={[{ position: 'absolute', width: size, height: size * (i % 3 === 0 ? 2.4 : 1), borderRadius: i % 2 ? size : 1, backgroundColor: color }, style]} />;
}

function Glow({ color }: { color: string }) {
  const s = useSharedValue(0.9);
  useEffect(() => {
    s.value = withRepeat(withSequence(withTiming(1.08, { duration: 1400 }), withTiming(0.9, { duration: 1400 })), -1);
  }, [s]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return <Animated.View style={[{ position: 'absolute', width: 170, height: 170, borderRadius: 85, backgroundColor: color, opacity: 0.14 }, style]} />;
}

const KIND_LABEL: Record<Celebration['kind'], string> = {
  level: tx('Subes de nivel', 'Level up'),
  achievement: tx('Logro desbloqueado', 'Achievement unlocked'),
  goal: tx('Racha', 'Streak'),
  finish: tx('Libro terminado', 'Book finished'),
  quest: tx('Misión', 'Quest'),
  freeze: tx('Protector de racha', 'Streak freeze'),
  streak: tx('Racha', 'Streak'),
};

function Card({ c, onDone }: { c: Celebration; onDone: () => void }) {
  const p = usePalette();
  const { width: W, height: H } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const still = reduceMotion || p.ink;
  const accent = c.kind === 'achievement' || c.kind === 'level' ? p.gold : c.kind === 'freeze' ? p.frost : c.kind === 'quest' ? p.mint : p.ember;
  const seed = c.id.length * 7 + c.title.length;
  const colors = [p.ember, p.gold, p.mint, p.violet, p.text];
  const pop = useSharedValue(still ? 1 : 0.9);
  useEffect(() => {
    haptic(c.kind === 'quest' ? 'medium' : 'success');
    pop.value = still ? 1 : withSpring(1, { damping: 20, stiffness: 220 });
  }, [c, pop, still]);
  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  const won = (c.achievements ?? []).map((id) => ACHIEVEMENTS_BY_ID[id]).filter(Boolean);
  const bigSize = (c.big?.length ?? 1) > 3 ? 44 : (c.big?.length ?? 1) > 2 ? 64 : 92;

  return (
    <Animated.View entering={still ? undefined : FadeIn.duration(200)} exiting={still ? undefined : FadeOut.duration(180)} style={[StyleSheet.absoluteFill, { backgroundColor: p.scrim, alignItems: 'center', justifyContent: 'center', zIndex: 1000 }]}>
      <View style={{ position: 'absolute', top: H * 0.3, left: W / 2, width: 0, height: 0, alignItems: 'center', justifyContent: 'center' }}>
        {!still && Array.from({ length: 34 }).map((_, i) => (
          <Particle key={`${c.id}-${i}`} i={i} seed={seed} color={colors[i % colors.length]} />
        ))}
      </View>
      <Animated.View
        entering={still ? undefined : FadeIn.duration(180)}
        style={{ width: Math.min(W - 48, 420), maxHeight: H * 0.85, backgroundColor: p.surface, borderRadius: 32, borderWidth: p.ink ? 1.5 : 0, borderColor: p.text, paddingHorizontal: 26, paddingTop: 30, paddingBottom: 22, overflow: 'hidden' }}
      >
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ alignItems: 'center' }}>
          {won.length < 2 && (
            <Txt v="eyebrow" color={accent}>
              {KIND_LABEL[c.kind]}
            </Txt>
          )}
          <View style={{ minHeight: 152, paddingVertical: 8, alignItems: 'center', justifyContent: 'center', marginVertical: 6 }}>
            {!still && won.length < 2 && <Glow color={accent} />}
            <Animated.View style={[{ alignItems: 'center' }, popStyle]}>
              {c.kind === 'goal' || c.kind === 'streak' ? (
                <View style={{ alignItems: 'center' }}>
                  <Miga size={116} mood="happy" still={still} />
                  <Txt style={{ fontFamily: fonts.displayBlack, fontSize: 40, lineHeight: 44, color: p.text, marginTop: -4 }}>{c.big}</Txt>
                </View>
              ) : won.length > 0 ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10 }}>
                  {won.slice(0, 6).map((a) => (
                    <Medal key={a.id} a={a} unlocked size={won.length === 1 ? 128 : 76} />
                  ))}
                </View>
              ) : (
                <Txt style={{ fontFamily: fonts.displayBlackItalic, fontSize: bigSize, lineHeight: bigSize * 1.15, paddingHorizontal: 10, color: accent }}>{c.big ?? '★'}</Txt>
              )}
            </Animated.View>
          </View>
          <Txt v="display" center maxFontSizeMultiplier={1.2}>
            {c.title}
          </Txt>
          {!!c.subtitle && (
            <Txt v="body" tone="soft" center style={{ marginTop: 8, maxWidth: 280 }}>
              {c.subtitle}
            </Txt>
          )}
          {!!c.xp && (
            <View style={{ marginTop: 18, backgroundColor: p.goldSoft, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999 }}>
              <Txt v="mono" color={p.gold} style={{ fontSize: 14 }}>
                +{fmtNum(Math.round(c.xp))} XP
              </Txt>
            </View>
          )}
          <View style={{ alignSelf: 'stretch', marginTop: 24, gap: 10 }}>
            <Cta label={tx('¡Vamos!', "Let's go!")} onPress={onDone} />
            {won.length > 1 && (
              <Cta
                kind="quiet"
                label={tx('Ver mis logros', 'See my achievements')}
                onPress={() => {
                  onDone();
                  router.push('/achievements/all');
                }}
              />
            )}
          </View>
        </ScrollView>
      </Animated.View>
    </Animated.View>
  );
}

export function CelebrationHost() {
  const current = useGame((s) => s.queue[0]);
  const dismiss = useGame((s) => s.dismiss);
  const hold = useGame((s) => s.hold);
  if (!current || hold) return null;
  return <Card key={current.id} c={current} onDone={dismiss} />;
}
