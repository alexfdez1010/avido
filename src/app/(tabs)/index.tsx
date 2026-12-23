import { router, useFocusEffect } from 'expo-router';
import { Check, Compass, FolderOpen, Play, Snowflake } from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import { Platform, ScrollView, useWindowDimensions, View } from 'react-native';

import { Bar, Card, Columns, Cover, Cta, Flame, GUTTER, Ring, Screen, SectionTitle, Tap, Txt } from '@/components/kit';
import { QuestsCard, useQuestSummary } from '@/components/home/quests-card';
import { WeekStrip } from '@/components/home/week-strip';
import { Miga } from '@/components/mascot/miga';
import { NextRow } from '@/components/trophies/next-row';
import { formatMinutes } from '@/components/reader/reader-footer';
import { nextAchievements } from '@/game/achievements';
import { levelProgress, streakMultiplier } from '@/game/levels';
import { useAchievementContext } from '@/hooks/use-achievements';
import { usePalette } from '@/hooks/use-palette';
import { fmtNum, plural, tx } from '@/i18n';
import { dailyGoalForDate } from '@/lib/daily-goals';
import { dayKey, greeting } from '@/lib/dates';
import { DISCOVER_ENABLED } from '@/lib/distribution';
import { pickFolder, scanLibrary } from '@/lib/library';
import { DEFAULT_SESSION_TARGET, SESSION_TARGETS, type SessionTarget } from '@/lib/reading-plan';
import { personalCharsPerMin } from '@/lib/stats';
import { CHARS_PER_PAGE, FINISH_THRESHOLD, type Book } from '@/lib/types';
import { useDesktop } from '@/platform/desktop';
import { WIDE } from '@/platform/layout';
import { pickBookFiles } from '@/platform/pick-books';
import { useGame, useStreak } from '@/store/game';
import { useLibrary } from '@/store/library';
import { useSettings } from '@/store/settings';
import { fonts } from '@/theme/fonts';

function Header() {
  const p = usePalette();
  const name = useSettings((s) => s.name);
  const streak = useStreak();
  const xp = useGame((s) => s.xp);
  const { level } = levelProgress(xp);
  const todayMet = useGame((s) => !!s.days[dayKey()]?.goalMet);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingBottom: 14, minHeight: 44 }}>
      <Txt
        v="title"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.78}
        style={{ flex: 1, fontSize: 26, lineHeight: 32, letterSpacing: -0.6, fontFamily: fonts.displayBlack }}
      >
        {greeting()}
        {name ? (
          <Txt v="title" italic tone="ember" style={{ fontSize: 26, lineHeight: 32, fontFamily: fonts.displayBlackItalic }}>
            {`, ${name}`}
          </Txt>
        ) : null}
      </Txt>
      <Tap
        onPress={() => router.push('/trophies')}
        accessibilityRole="button"
        accessibilityLabel={tx(`Racha ${streak}, nivel ${level}`, `Streak ${streak}, level ${level}`)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 11, minHeight: 36, borderRadius: 999, backgroundColor: p.surface }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
          <Flame size={15} dim={!todayMet && streak === 0} />
          <Txt v="mono" tone={todayMet ? 'gold' : 'text'} style={{ fontSize: 12.5 }}>
            {streak}
          </Txt>
        </View>
        <Txt v="mono" tone="muted" style={{ fontSize: 11.5 }}>
          {tx('Nv', 'Lv')} {level}
        </Txt>
      </Tap>
    </View>
  );
}

function DayCard() {
  const p = usePalette();
  const goal = useSettings((s) => dailyGoalForDate(s));
  const log = useGame((s) => s.days[dayKey()]);
  const freezes = useGame((s) => s.freezes);
  const streak = useStreak();
  const sec = log?.sec ?? 0;
  const met = !!log?.goalMet;
  const [active, setActive] = useState(false);
  useFocusEffect(useCallback(() => { setActive(true); return () => setActive(false); }, []));
  const mult = streakMultiplier(streak);
  const left = Math.max(0, Math.ceil(goal - sec / 60));
  return (
    <Card style={{ padding: 14, gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Ring size={74} stroke={7} value={sec / (goal * 60)} color={met ? p.mint : p.ember}>
          <Miga size={58} mood={met ? 'happy' : 'reading'} active={active} interactive />
        </Ring>
        <View style={{ flex: 1, gap: 2 }}>
          {met && (
            <Txt v="eyebrow" color={p.mint} style={{ fontSize: 9.5 }}>
              {tx('Meta cumplida', 'Goal reached')}
            </Txt>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 6 }}>
            <Txt v="numeral" maxFontSizeMultiplier={1.2} style={{ fontSize: 32, lineHeight: 36 }}>
              {Math.floor(sec / 60)}
            </Txt>
            <Txt v="label" tone="muted">
              / {goal} min
            </Txt>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
            <Txt v="caption" tone="soft">
              {met ? tx('Hoy ya cuenta para la racha', 'Today counts for your streak') : tx(`Te faltan ${left} min`, `${left} min to go`)}
            </Txt>
            {mult > 1 && (
              <View style={{ backgroundColor: p.goldSoft, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 }}>
                <Txt v="mono" color={p.gold} style={{ fontSize: 10 }}>
                  XP ×{mult.toFixed(2)}
                </Txt>
              </View>
            )}
            {freezes > 0 && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: p.frostSoft, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 }}>
                <Snowflake size={10} color={p.frost} />
                <Txt v="mono" color={p.frost} style={{ fontSize: 10 }}>
                  {freezes}
                </Txt>
              </View>
            )}
          </View>
        </View>
      </View>
      <WeekStrip />
    </Card>
  );
}

function NowReading({ book, charsPerMin }: { book: Book; charsPerMin: number }) {
  const p = usePalette();
  const wide = useWindowDimensions().width >= WIDE;
  const [target, setTarget] = useState<SessionTarget>(DEFAULT_SESSION_TARGET);
  useFocusEffect(useCallback(() => { setTarget(DEFAULT_SESSION_TARGET); }, []));
  const totalChars = book.totalChars ?? (book.pdfPages ? book.pdfPages * CHARS_PER_PAGE : 0);
  const leftChars = totalChars * (1 - book.progress);
  const pages = totalChars > 0 ? Math.round(leftChars / CHARS_PER_PAGE) : 0;
  const minsLeft = leftChars > 0 && charsPerMin > 0 ? leftChars / charsPerMin : 0;
  const open = () => router.push(`/reader/${book.id}`);
  return (
    <Card style={{ padding: 16, gap: 14 }}>
      <Tap onPress={open} accessibilityRole="button" accessibilityLabel={tx(`Abrir ${book.title}`, `Open ${book.title}`)} scale={0.99} style={{ flexDirection: 'row', gap: 16 }}>
        <Cover book={book} width={wide ? 132 : 100} />
        <View style={{ flex: 1, paddingTop: 2 }}>
          <Txt v="title" numberOfLines={3} style={{ fontSize: 21, lineHeight: 25 }}>
            {book.title}
          </Txt>
          {!!book.author && (
            <Txt v="body" tone="muted" numberOfLines={1} style={{ marginTop: 4, fontSize: 14, fontFamily: fonts.displayRegularItalic }}>
              {book.author}
            </Txt>
          )}
          <View style={{ flex: 1, minHeight: 12 }} />
          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 6 }}>
              <Txt v="numeral" maxFontSizeMultiplier={1.2} style={{ fontSize: 22, lineHeight: 26 }} tone="ember">
                {Math.floor(book.progress * 100)}%
              </Txt>
              {minsLeft >= 1 ? (
                <Txt v="mono" tone="muted" style={{ fontSize: 11.5 }}>
                  ~{formatMinutes(minsLeft)} {tx('restantes', 'left')}
                </Txt>
              ) : pages > 0 ? (
                <Txt v="mono" tone="muted" style={{ fontSize: 11.5 }}>
                  {tx(`quedan ${fmtNum(pages)} ${plural(pages, ['pág', 'pág'], ['p', 'pp'])}`, `${fmtNum(pages)} pp left`)}
                </Txt>
              ) : null}
            </View>
            <Bar value={book.progress} height={5} />
          </View>
        </View>
      </Tap>

      <View testID="reading-plan" style={{ gap: 10 }}>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={tx('Aviso de lectura', 'Reading reminder')}
          style={{ flexDirection: 'row', padding: 4, gap: 4, borderRadius: 14, backgroundColor: p.raised }}
        >
          {[null, ...SESSION_TARGETS].map((minutes) => {
            const on = target === minutes;
            return (
              <Tap
                key={minutes ?? 'none'}
                testID={`reading-step-${minutes ?? 'none'}`}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={minutes === null ? tx('Sin tiempo', 'No timer') : tx(`${minutes} minutos`, `${minutes} minutes`)}
                onPress={() => setTarget(minutes)}
                style={{
                  flex: 1,
                  minHeight: 42,
                  paddingHorizontal: 4,
                  justifyContent: 'center',
                  alignItems: 'center',
                  borderRadius: 10,
                  backgroundColor: on ? p.surface : 'transparent',
                }}
              >
                <Txt v="label" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} color={on ? p.ember : p.muted} style={{ fontSize: 13, fontFamily: on ? fonts.uiBold : fonts.uiMedium }}>
                  {minutes === null ? tx('Sin tiempo', 'No timer') : `${minutes} min`}
                </Txt>
              </Tap>
            );
          })}
        </View>

        <Tap
          testID="reading-start"
          accessibilityRole="button"
          accessibilityLabel={target === null ? tx('Seguir leyendo', 'Continue reading') : tx(`Leer ${target} minutos`, `Read for ${target} minutes`)}
          onPress={() => router.push({ pathname: '/reader/[id]', params: { id: book.id, ...(target === null ? {} : { targetMin: String(target) }) } })}
          style={{ backgroundColor: p.ember, borderRadius: 14, minHeight: 52, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }}
        >
          <Play size={16} color={p.onEmber} fill={p.onEmber} />
          <Txt v="headline" color={p.onEmber}>{target === null ? tx('Seguir leyendo', 'Continue reading') : tx(`Leer ${target} min`, `Read for ${target} min`)}</Txt>
        </Tap>

        {book.progress >= FINISH_THRESHOLD && (
          <Cta kind="quiet" compact label={tx('Terminar', 'Finish')} icon={<Check size={16} color={p.text} />} onPress={() => useGame.getState().finishBook(book.id)} />
        )}
      </View>
    </Card>
  );
}

async function addBooks() {
  if (await pickBookFiles()) await scanLibrary();
}

function EmptyLibrary() {
  const p = usePalette();
  return (
    <Card style={{ padding: 22, gap: 12 }}>
      <FolderOpen size={26} color={p.ember} />
      <Txt v="title">{tx('Conecta tu carpeta de libros', 'Connect your books folder')}</Txt>
      <Txt v="body" tone="muted">
        {tx('EPUB, PDF, TXT y Markdown', 'EPUB, PDF, TXT and Markdown')}
      </Txt>
      <View style={{ marginTop: 6, gap: 10 }}>
        <Cta label={tx('Elegir carpeta', 'Choose folder')} onPress={pickFolder} />
        {DISCOVER_ENABLED && <Cta kind="ghost" compact icon={<Compass size={16} color={p.text} />} label={tx('Descubrir clásicos', 'Discover classics')} onPress={() => router.push('/discover')} />}
      </View>
    </Card>
  );
}

function NextAchievement() {
  const ctx = useAchievementContext();
  const unlocked = useGame((s) => s.unlocked);
  const next = useMemo(() => nextAchievements(ctx, unlocked, 1)[0], [ctx, unlocked]);
  if (!next) return null;
  return (
    <Card style={{ marginTop: 14, paddingVertical: 6 }}>
      <NextRow a={next} ctx={ctx} onPress={() => router.push(`/achievements/${next.collection}`)} />
    </Card>
  );
}

export default function Today() {
  const p = usePalette();
  const desktop = useDesktop();
  const shelfCover = useWindowDimensions().width >= WIDE ? 132 : 104;
  const booksMap = useLibrary((s) => s.books);
  const folder = useLibrary((s) => s.folderUri);
  const days = useGame((s) => s.days);
  const { done, quests } = useQuestSummary();
  const charsPerMin = useMemo(() => personalCharsPerMin(days), [days]);
  const { current, shelf, suggestion } = useMemo(() => {
    const all = Object.values(booksMap).filter((b) => !b.missing);
    const reading = all.filter((b) => b.lastOpenedAt && !b.finishedAt).sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0));
    const fresh = all.filter((b) => !b.lastOpenedAt && !b.finishedAt).sort((a, b) => b.addedAt - a.addedAt || a.title.localeCompare(b.title));
    return { current: reading[0], shelf: reading.slice(1, 10), suggestion: fresh[0] };
  }, [booksMap]);
  const hero = current ?? suggestion;

  const now = hero && current ? (
    <NowReading key={hero.id} book={hero} charsPerMin={charsPerMin} />
  ) : (
    <>
      <SectionTitle first>{hero ? tx('Para empezar', 'Up next') : tx('Tu biblioteca', 'Your library')}</SectionTitle>
      {hero ? <NowReading key={hero.id} book={hero} charsPerMin={charsPerMin} /> : !folder ? <EmptyLibrary /> : (
        <Card>
          <Txt v="title">{Platform.OS === 'web' ? tx('Aún no hay libros', 'No books yet') : tx('Tu carpeta está vacía', 'Your folder is empty')}</Txt>
          <View style={{ height: 16 }} />
          {Platform.OS === 'web' ? <Cta compact label={tx('Añadir libros', 'Add books')} onPress={addBooks} /> : <Cta compact kind="quiet" label={tx('Cambiar carpeta', 'Change folder')} onPress={pickFolder} />}
        </Card>
      )}
    </>
  );
  const today = (
    <>
      <View style={{ marginTop: desktop ? (current ? 0 : 22) : 14 }}>
        <DayCard />
      </View>
      <SectionTitle
        right={
          <Txt v="mono" color={p.gold} style={{ fontSize: 11 }}>
            {done}/{quests.length}
          </Txt>
        }
      >
        {tx('Misiones', 'Quests')}
      </SectionTitle>
      <QuestsCard />
      <NextAchievement />
    </>
  );
  const covers = shelf.map((b) => (
    <Tap key={b.id} onPress={() => router.push(`/reader/${b.id}`)} style={{ width: shelfCover, gap: 8 }}>
      <Cover book={b} width={shelfCover} />
      <Bar value={b.progress} height={3} />
      <Txt v="label" numberOfLines={2} style={{ fontSize: 13, lineHeight: 17 }}>
        {b.title}
      </Txt>
    </Tap>
  ));
  const alsoReading = shelf.length > 0 && (
    <>
      <SectionTitle
        right={
          <Tap onPress={() => router.push('/library')} style={{ minHeight: 48, justifyContent: 'center', paddingLeft: 8 }}>
            <Txt v="label" tone="ember">
              {tx('Ver todo', 'See all')}
            </Txt>
          </Tap>
        }
      >
        {tx('También leyendo', 'Also reading')}
      </SectionTitle>
      {desktop ? (
        // A mouse wheel does not scroll sideways.
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, rowGap: 24 }}>{covers}</View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -GUTTER }} contentContainerStyle={{ paddingHorizontal: GUTTER, gap: 16 }}>
          {covers}
        </ScrollView>
      )}
    </>
  );

  return (
    <Screen>
      <Header />
      {desktop ? (
        <Columns ratio={1.4} main={<>{now}{alsoReading}</>} side={today} />
      ) : (
        <>
          {now}
          {today}
          {alsoReading}
        </>
      )}
    </Screen>
  );
}
