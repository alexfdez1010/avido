import { router } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import React, { useMemo, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';

import { Bar, Card, Columns, Cover, PageHeader, Ring, Screen, SectionTitle, StatRow, Tap, Txt } from '@/components/kit';
import { ACHIEVEMENT_ICONS } from '@/components/trophies/achievement-icons';
import { AchievementSheet } from '@/components/trophies/achievement-sheet';
import { Heatmap } from '@/components/trophies/heatmap';
import { NextRow } from '@/components/trophies/next-row';
import { ACHIEVEMENTS, achievementsIn, COLLECTIONS, nextAchievements, type Achievement } from '@/game/achievements';
import { levelProgress, levelTitle } from '@/game/levels';
import { useAchievementContext } from '@/hooks/use-achievements';
import { usePalette } from '@/hooks/use-palette';
import { LOCALE, plural, tx } from '@/i18n';
import { useDesktop } from '@/platform/desktop';
import { WIDE } from '@/platform/layout';
import { computeStreak, useGame } from '@/store/game';
import { useLibrary } from '@/store/library';
import { useSettings } from '@/store/settings';
import { fonts } from '@/theme/fonts';

function CollectionCard({ id, name, icon, wide }: (typeof COLLECTIONS)[number] & { wide: boolean }) {
  const p = usePalette();
  const unlocked = useGame((s) => s.unlocked);
  const list = achievementsIn(id);
  const done = list.filter((a) => unlocked[a.id]).length;
  const Icon = ACHIEVEMENT_ICONS[icon];
  return (
    <Tap
      testID={`collection-${id}`}
      onPress={() => router.push(`/achievements/${id}`)}
      scale={0.98}
      accessibilityRole="button"
      accessibilityLabel={tx(`${name}, ${done} de ${list.length}`, `${name}, ${done} of ${list.length}`)}
      style={{ flexBasis: wide ? '17%' : '47%', flexGrow: 1, minHeight: 128, padding: 16, borderRadius: 16, backgroundColor: p.surface, borderWidth: p.ink ? 1.5 : 0, borderColor: p.text }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Icon size={24} color={done ? p.gold : p.muted} strokeWidth={2} />
        <Txt v="mono" tone="muted">
          {done}/{list.length}
        </Txt>
      </View>
      <View style={{ flex: 1, minHeight: 14 }} />
      <Txt v="headline" numberOfLines={2} style={{ fontSize: 15.5, lineHeight: 20 }}>
        {name}
      </Txt>
      <View style={{ marginTop: 10 }}>
        <Bar value={done / list.length} color={p.gold} height={4} />
      </View>
    </Tap>
  );
}

export default function Trophies() {
  const p = usePalette();
  const desktop = useDesktop();
  const wide = useWindowDimensions().width >= WIDE;
  const xp = useGame((s) => s.xp);
  const unlocked = useGame((s) => s.unlocked);
  const finished = useGame((s) => s.finished);
  const days = useGame((s) => s.days);
  const totalSec = useGame((s) => s.totalSec);
  const totalPages = useGame((s) => s.totalPages);
  const bestStreak = useGame((s) => s.bestStreak);
  const books = useLibrary((s) => s.books);
  const yearlyGoal = useSettings((s) => s.yearlyGoal);
  const ctx = useAchievementContext();
  const lp = levelProgress(xp);
  const streak = computeStreak(days);
  const [sel, setSel] = useState<Achievement | null>(null);

  const year = new Date().getFullYear();
  const thisYear = finished.filter((f) => new Date(f.at).getFullYear() === year);
  const dayOfYear = Math.floor((Date.now() - new Date(year, 0, 1).getTime()) / 86400000) + 1;
  const yearDays = Math.round((new Date(year + 1, 0, 1).getTime() - new Date(year, 0, 1).getTime()) / 86400000);
  const expected = (yearlyGoal * dayOfYear) / yearDays;
  const ahead = thisYear.length - expected;
  const pace = Math.max(1, Math.floor((yearDays - dayOfYear) / Math.max(1, yearlyGoal - thisYear.length)));
  const nUnlocked = ACHIEVEMENTS.filter((a) => unlocked[a.id]).length;
  const next = useMemo(() => nextAchievements(ctx, unlocked, 3), [ctx, unlocked]);

  const booksLeft = Math.max(0, yearlyGoal - thisYear.length);
  const daysLeft = Math.max(0, yearDays - dayOfYear);
  const pagesLabel = totalPages >= 1000
    ? `${(totalPages / 1000).toLocaleString(LOCALE, { maximumFractionDigits: 1 })}k`
    : `${Math.floor(totalPages)}`;

  const level = (
    <>
      <View style={{ marginTop: 24 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 14 }}>
          <Txt
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.65}
            maxFontSizeMultiplier={1.15}
            style={{ fontFamily: fonts.displayBlackItalic, fontSize: 88, lineHeight: 100, paddingRight: 10, maxWidth: '44%', color: p.gold, letterSpacing: -2.6 }}
          >
            {lp.level}
          </Txt>
          <View style={{ flex: 1, paddingBottom: 16 }}>
            <Txt v="title" italic numberOfLines={2}>
              {levelTitle(lp.level)}
            </Txt>
          </View>
        </View>
        <View style={{ marginTop: 12, gap: 8 }}>
          <Bar value={lp.ratio} color={p.gold} height={6} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <Txt v="mono" tone="soft">
              {Math.floor(xp).toLocaleString(LOCALE)} XP
            </Txt>
            <Txt v="mono" tone="muted">
              {Math.round(lp.toNext).toLocaleString(LOCALE)} {tx('para Nv', 'to Lv')} {lp.level + 1}
            </Txt>
          </View>
        </View>
      </View>

      {next.length > 0 && (
        <>
          <SectionTitle>{tx('Próximos logros', 'Up next')}</SectionTitle>
          <Card style={{ paddingVertical: 8 }}>
            {next.map((a) => (
              <NextRow key={a.id} a={a} ctx={ctx} onPress={() => setSel(a)} />
            ))}
          </Card>
        </>
      )}
    </>
  );
  const collections = (
    <>
      <SectionTitle
        right={
          <Tap testID="achievements-all" onPress={() => router.push('/achievements/all')} accessibilityRole="button" style={{ minHeight: 48, justifyContent: 'center', paddingLeft: 8 }}>
            <Txt v="label" tone="ember">
              {tx(`Ver los ${ACHIEVEMENTS.length}`, `See all ${ACHIEVEMENTS.length}`)}
            </Txt>
          </Tap>
        }
      >
        {tx(`${nUnlocked} ${plural(nUnlocked, ['logro', 'logros'], ['', ''])}`, `${nUnlocked} ${plural(nUnlocked, ['', ''], ['achievement', 'achievements'])}`)}
      </SectionTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {COLLECTIONS.map((c) => (
          <CollectionCard key={c.id} {...c} wide={wide} />
        ))}
      </View>
    </>
  );
  const habit = (
    <>
      <SectionTitle>{`${tx('Reto', 'Challenge')} ${year}`}</SectionTitle>
      <Tap onPress={() => router.push('/profile')} scale={0.99} accessibilityRole="button" accessibilityLabel={tx('Ajustar reto anual en Perfil', 'Adjust yearly challenge in Profile')}>
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <Ring size={98} stroke={8} value={thisYear.length / yearlyGoal}>
            <Txt v="numeral" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.15} style={{ fontSize: 28, lineHeight: 32, maxWidth: 64 }}>
              {thisYear.length}
            </Txt>
            <Txt v="mono" tone="muted" numberOfLines={1} maxFontSizeMultiplier={1.15}>
              / {yearlyGoal}
            </Txt>
          </Ring>
          <View style={{ flex: 1, gap: 4 }}>
            <Txt v="headline" style={{ fontSize: 18, lineHeight: 23 }}>
              {booksLeft === 0
                ? tx('Reto superado', 'Challenge beaten')
                : tx(`${plural(booksLeft, ['Falta', 'Faltan'], ['', ''])} ${booksLeft} ${plural(booksLeft, ['libro', 'libros'], ['', ''])}`, `${booksLeft} ${plural(booksLeft, ['', ''], ['book', 'books'])} to go`)}
            </Txt>
            {booksLeft > 0 && (
              <Txt v="caption" tone="muted">
                {ahead >= 0
                  ? tx('Vas al día', 'On pace')
                  : pace >= 2 && booksLeft > 1
                    ? tx(`A ritmo de uno cada ${pace} días`, `At a pace of one every ${pace} days`)
                    : tx(`${plural(daysLeft, ['Queda', 'Quedan'], ['', ''])} ${daysLeft} ${plural(daysLeft, ['día', 'días'], ['', ''])} de ${year}`, `${daysLeft} ${plural(daysLeft, ['', ''], ['day', 'days'])} left in ${year}`)}
              </Txt>
            )}
          </View>
          <ChevronRight size={18} color={p.muted} />
        </Card>
      </Tap>

      <SectionTitle>{tx('Constancia', 'Consistency')}</SectionTitle>
      <Card>
        <View style={{ marginBottom: 20 }}>
          <StatRow
            items={[
              { label: tx('Racha', 'Streak'), value: `${streak}` },
              { label: tx('Mejor', 'Best'), value: `${Math.max(bestStreak, streak)}` },
              { label: tx('Horas', 'Hours'), value: `${Math.floor(totalSec / 3600)}` },
              { label: tx('Páginas', 'Pages'), value: pagesLabel },
            ]}
          />
        </View>
        <Heatmap weeks={wide ? 26 : 17} />
      </Card>
    </>
  );

  return (
    <Screen>
      <PageHeader title={tx('Logros', 'Trophies')} />
      {desktop ? (
        <>
          <Columns main={level} side={habit} />
          {collections}
        </>
      ) : (
        <>
          {level}
          {collections}
          {habit}
        </>
      )}

      {finished.length > 0 && (
        <>
          <SectionTitle>{tx('Terminados', 'Finished')}</SectionTitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            {[...finished].reverse().map((f) => {
              const b = books[f.id];
              return b ? (
                <Tap key={f.id} onPress={() => router.push(`/reader/${b.id}`)} accessibilityRole="button" accessibilityLabel={b.title} style={{ width: 76 }}>
                  <Cover book={b} width={76} radius={5} />
                  <Txt v="mono" tone="muted" style={{ fontSize: 10, marginTop: 4 }}>
                    {new Date(f.at).toLocaleDateString(LOCALE, {
                      day: 'numeric',
                      month: 'short',
                    })}
                  </Txt>
                </Tap>
              ) : null;
            })}
          </View>
        </>
      )}

      <AchievementSheet achievement={sel} unlockedAt={sel ? unlocked[sel.id] : undefined} ctx={ctx} onClose={() => setSel(null)} />
    </Screen>
  );
}
