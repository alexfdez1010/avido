import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';

import { Card, Columns, Cover, Cta, PageHeader, Screen, SectionTitle, StatRow, Tap, Txt } from '@/components/kit';
import { usePalette } from '@/hooks/use-palette';
import { fmtNum, LOCALE, tx } from '@/i18n';
import { formatDuration, formatDurationCompact, monthShort, weekdayShort } from '@/lib/dates';
import { CHARS_PER_WORD, peakHours, previousStats, rangeStats, relativeChange, type Bucket, type StatsRange } from '@/lib/stats';
import { CHARS_PER_PAGE } from '@/lib/types';
import { useDesktop } from '@/platform/desktop';
import { useGame } from '@/store/game';
import { useLibrary } from '@/store/library';
import { fonts } from '@/theme/fonts';

const RANGES: { id: StatsRange; label: string }[] = [
  { id: 'week', label: tx('7 días', '7 days') },
  { id: 'month', label: tx('30 días', '30 days') },
  { id: 'year', label: tx('12 meses', '12 months') },
  { id: 'all', label: tx('Todo', 'All') },
];

const num = (n: number, digits = 0) => n.toLocaleString(LOCALE, { maximumFractionDigits: digits, minimumFractionDigits: digits });
const pagesFmt = (n: number) => (n > 0 && n < 10 ? n.toLocaleString(LOCALE, { maximumFractionDigits: 1, minimumFractionDigits: 0 }) : fmtNum(Math.round(n)));
const hoursFmt = (sec: number) => (sec >= 36000 ? `${Math.round(sec / 3600)} h` : formatDurationCompact(sec));

function Delta({ value }: { value: number | null }) {
  const p = usePalette();
  if (value == null || !isFinite(value)) return null;
  const pct = Math.round(value * 100);
  if (pct === 0) return <Txt v="mono" tone="muted">{tx('igual que antes', 'same as before')}</Txt>;
  return (
    <Txt v="mono" color={p.ink ? p.text : pct > 0 ? p.ember : p.muted}>
      {pct > 0 ? '↑' : '↓'} {Math.abs(pct)}% {tx('frente al periodo anterior', 'vs previous period')}
    </Txt>
  );
}

function RangePicker({ value, onChange }: { value: StatsRange; onChange: (r: StatsRange) => void }) {
  const p = usePalette();
  return (
    <View style={{ flexDirection: 'row', gap: 6, marginTop: 18 }}>
      {RANGES.map((r) => {
        const on = r.id === value;
        return (
          <Tap
            key={r.id}
            onPress={() => onChange(r.id)}
            feedback="select"
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={{ flex: 1, minHeight: 44, paddingHorizontal: 6, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? p.text : p.surface }}
          >
            <Txt v="label" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} color={on ? p.bg : p.muted} style={{ fontSize: 13, fontFamily: on ? fonts.uiBold : fonts.uiMedium }}>
              {r.label}
            </Txt>
          </Tap>
        );
      })}
    </View>
  );
}

function bucketLabel(b: Bucket, monthly: boolean, n: number, i: number, narrow: boolean): string | null {
  if (monthly) {
    const step = narrow && n > 6 ? 2 : n > 12 ? Math.ceil(n / 6) : 1;
    return i % step === 0 ? monthShort(b.start).slice(0, 3) : null;
  }
  if (n <= 7) return weekdayShort(b.start).slice(0, 2);
  if (i === 0 || i === n - 1 || i === Math.floor(n / 2)) return `${b.start.getDate()}`;
  return null;
}

function PagesChart({ buckets, monthly }: { buckets: Bucket[]; monthly: boolean }) {
  const p = usePalette();
  const { width } = useWindowDimensions();
  const narrow = width < 380;
  const [selected, setSelected] = useState<number | null>(null);
  const values = buckets.map((b) => (monthly ? b.pages / b.days : b.pages));
  const max = Math.max(1, ...values);
  const avg = values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
  const n = buckets.length;
  const H = 128;
  const avgBottom = avg > 0 ? Math.min(H - 4, Math.max(3, (avg / max) * (H - 4))) : 0;
  const activeBucket = selected !== null && buckets[selected] ? buckets[selected] : null;
  const activeLabel = activeBucket
    ? monthly
      ? `${monthShort(activeBucket.start)}   ${pagesFmt(values[selected!])} ${tx('pág/día', 'pp/day')}   ${formatDurationCompact(activeBucket.sec)}`
      : `${activeBucket.start.toLocaleDateString(LOCALE, { weekday: 'short', day: 'numeric', month: 'short' })}   ${pagesFmt(activeBucket.pages)} ${tx('pág', 'pp')}   ${formatDurationCompact(activeBucket.sec)}`
    : null;

  return (
    <View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8 }}>
        <Txt v="eyebrow" tone={activeLabel ? 'ember' : 'muted'} numberOfLines={1} style={{ fontSize: 9.5, flex: 1 }}>
          {activeLabel ?? (monthly ? tx('Media mensual de páginas al día', 'Monthly avg pages per day') : tx('Páginas por día', 'Pages per day'))}
        </Txt>
        <Txt v="mono" tone="muted" style={{ fontSize: 10.5 }}>
          {tx('pico', 'peak')} {pagesFmt(max)}
        </Txt>
      </View>
      <View style={{ height: H, position: 'relative' }}>
        {avgBottom > 0 && (
          <View
            pointerEvents="none"
            style={{ position: 'absolute', left: 0, right: 0, bottom: avgBottom, height: 1, backgroundColor: p.line, opacity: p.ink ? 0.6 : 0.8 }}
          />
        )}
        <View style={{ height: H, flexDirection: 'row', alignItems: 'flex-end', gap: n > 40 ? 1 : n > 14 ? 2 : 6 }}>
          {buckets.map((b, i) => {
            const v = values[i];
            const h = v > 0 ? Math.max(3, (v / max) * (H - 4)) : 0;
            const picked = selected === i;
            return (
              <Tap
                key={b.key}
                feedback="select"
                scale={0.98}
                accessibilityRole="button"
                accessibilityState={{ selected: picked }}
                onPress={() => setSelected((cur) => (cur === i ? null : i))}
                style={{ flex: 1, height: H, justifyContent: 'flex-end' }}
              >
                {h > 0 ? (
                  <View
                    style={{
                      height: h,
                      borderTopLeftRadius: n > 40 ? 1 : 3,
                      borderTopRightRadius: n > 40 ? 1 : 3,
                      backgroundColor: picked || b.current ? (p.ink ? p.text : p.ember) : p.ink ? p.muted : p.soft,
                      opacity: picked || b.current || p.ink ? 1 : selected !== null ? 0.35 : 0.55,
                    }}
                  />
                ) : (
                  <View style={{ height: 2, marginBottom: -1, backgroundColor: p.ink ? p.faint : p.raised }} />
                )}
              </Tap>
            );
          })}
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: n > 40 ? 1 : n > 14 ? 2 : 6, marginTop: 6 }}>
        {buckets.map((b, i) => {
          const l = bucketLabel(b, monthly, n, i, narrow);
          const picked = selected === i;
          return (
            <View key={b.key} style={{ flex: 1, alignItems: 'center', overflow: 'visible' }}>
              {l ? (
                <Txt v="mono" numberOfLines={1} tone={picked || b.current ? 'text' : 'muted'} style={{ fontSize: 10, width: 36, textAlign: 'center' }}>
                  {l}
                </Txt>
              ) : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

function MiniBars({
  values,
  labels,
  axisLabels,
  highlight,
  describeBar,
}: {
  values: number[];
  labels?: (string | null)[];
  axisLabels?: string[];
  highlight?: (i: number) => boolean;
  describeBar?: (i: number, value: number) => string;
}) {
  const p = usePalette();
  const [selected, setSelected] = useState<number | null>(null);
  const max = Math.max(1, ...values);
  const H = 60;
  const readout = selected !== null && describeBar && selected < values.length ? describeBar(selected, values[selected]) : null;
  return (
    <View>
      {readout && (
        <Txt v="mono" tone="ember" style={{ fontSize: 11, marginBottom: 8 }}>
          {readout}
        </Txt>
      )}
      <View style={{ height: H, flexDirection: 'row', alignItems: 'flex-end', gap: values.length > 12 ? 2 : 8 }}>
        {values.map((v, i) => {
          const on = selected === i || (selected === null && (highlight?.(i) ?? false));
          const dimmed = selected !== null && selected !== i;
          const bar = (
            <View
              style={{
                height: v > 0 ? Math.max(3, (v / max) * H) : 2,
                borderRadius: 2,
                backgroundColor: v <= 0 ? (p.ink ? p.faint : p.raised) : on ? (p.ink ? p.text : p.ember) : p.ink ? p.muted : p.soft,
                opacity: v <= 0 ? 1 : on || p.ink ? 1 : dimmed ? 0.28 : 0.5,
              }}
            />
          );
          return describeBar ? (
            <Tap
              key={i}
              feedback="select"
              scale={1}
              accessibilityRole="button"
              accessibilityState={{ selected: selected === i }}
              onPress={() => setSelected((cur) => (cur === i ? null : i))}
              style={{ flex: 1, height: H, justifyContent: 'flex-end' }}
            >
              {bar}
            </Tap>
          ) : (
            <View key={i} style={{ flex: 1, height: H, justifyContent: 'flex-end' }}>
              {bar}
            </View>
          );
        })}
      </View>
      {axisLabels ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
          {axisLabels.map((l) => (
            <Txt key={l} v="mono" tone="muted" style={{ fontSize: 10 }}>
              {l}
            </Txt>
          ))}
        </View>
      ) : labels ? (
        <View style={{ flexDirection: 'row', gap: values.length > 12 ? 2 : 8, marginTop: 6 }}>
          {labels.map((l, i) => (
            <View key={i} style={{ flex: 1, alignItems: 'center' }}>
              {l ? (
                <Txt v="mono" tone={selected === i ? 'text' : 'muted'} numberOfLines={1} style={{ fontSize: 10, width: 28, textAlign: 'center' }}>
                  {l}
                </Txt>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Line({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 16, paddingVertical: 12 }}>
      <View style={{ flexShrink: 1 }}>
        <Txt v="label">{label}</Txt>
        {hint ? (
          <Txt v="caption" tone="muted" style={{ marginTop: 2 }}>
            {hint}
          </Txt>
        ) : null}
      </View>
      <Txt v="number" numberOfLines={1} style={{ fontSize: 17, lineHeight: 22 }}>
        {value}
      </Txt>
    </View>
  );
}

const pad2 = (h: number) => `${String(h).padStart(2, '0')}:00`;

export default function Stats() {
  const desktop = useDesktop();
  const p = usePalette();
  const days = useGame((s) => s.days);
  const totalSec = useGame((s) => s.totalSec);
  const books = useLibrary((s) => s.books);
  const [range, setRange] = useState<StatsRange>('week');

  const st = useMemo(() => rangeStats(days, range), [days, range]);
  const prev = useMemo(() => previousStats(days, range), [days, range]);
  const peak = peakHours(st.hours);
  const weekdayMax = Math.max(...st.weekdays);
  const weekdayNames = useMemo(
    () => [0, 1, 2, 3, 4, 5, 6].map((i) => new Date(2024, 0, 1 + i).toLocaleDateString(LOCALE, { weekday: 'long' })),
    []
  );

  const topBooks = useMemo(
    () =>
      Object.values(books)
        .filter((b) => b.readSeconds >= 60)
        .sort((a, b) => b.readSeconds - a.readSeconds)
        .slice(0, 5),
    [books]
  );

  const header = <PageHeader title={tx('Estadísticas', 'Stats')} />;

  if (totalSec < 60) {
    return (
      <Screen>
        <PageHeader title={tx('Estadísticas', 'Stats')} />
        <View style={{ marginTop: 48, gap: 12 }}>
          <Txt v="title" italic>
            {tx('Aún no hay lecturas que contar', 'Nothing to count yet')}
          </Txt>
          <Txt v="body" tone="muted">
            {tx('Lee unos minutos y aquí verás tus páginas por día, tu velocidad y a qué horas lees.', 'Read for a few minutes and your pages per day, speed and reading hours will show up here.')}
          </Txt>
          <View style={{ marginTop: 12, alignSelf: 'flex-start' }}>
            <Cta label={tx('Ir a la biblioteca', 'Open library')} onPress={() => router.navigate('/library')} />
          </View>
        </View>
      </Screen>
    );
  }

  const minPerPage = st.pagesPerHour ? 60 / st.pagesPerHour : null;
  const avgSession = st.sessions > 0 ? st.sec / st.sessions : 0;

  const chart = (
    <>
      <Card style={{ marginTop: 18, padding: 18 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 14 }}>
          <Txt style={{ fontFamily: fonts.displayBlackItalic, fontSize: 68, lineHeight: 76, letterSpacing: -2, paddingRight: 8, maxWidth: '48%', color: p.ink ? p.text : p.ember }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} maxFontSizeMultiplier={1.2}>
            {pagesFmt(st.pagesPerDay)}
          </Txt>
          <View style={{ flex: 1, paddingBottom: 10 }}>
            <Txt v="headline">{tx('páginas al día', 'pages a day')}</Txt>
            <Txt v="caption" tone="muted" style={{ marginTop: 2 }}>
              {num(st.minPerDay)} {tx('min de media', 'min on average')}
            </Txt>
          </View>
        </View>
        <View style={{ marginTop: 2, minHeight: 16 }}>
          <Delta value={relativeChange(st.pagesPerDay, prev?.pagesPerDay ?? null)} />
        </View>

        <View style={{ marginTop: 20 }}>
          <PagesChart key={range} buckets={st.buckets} monthly={st.monthly} />
        </View>
      </Card>
    </>
  );
  const numbers = (
    <>
      <View style={{ marginTop: 22 }}>
        <StatRow
          items={[
            { value: fmtNum(Math.round(st.pages)), label: tx('páginas', 'pages') },
            { value: hoursFmt(st.sec), label: tx('leyendo', 'reading'), weight: 1.25 },
            { value: `${st.activeDays}/${st.days}`, label: tx('días activos', 'active days') },
          ]}
        />
      </View>

      <SectionTitle>{tx('Velocidad', 'Speed')}</SectionTitle>
      {st.pagesPerHour ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10 }}>
            <Txt v="numeral" style={{ fontSize: 44, lineHeight: 48 }}>
              {fmtNum(Math.round(st.pagesPerHour))}
            </Txt>
            <Txt v="label" tone="muted">
              {tx('páginas por hora', 'pages per hour')}
            </Txt>
          </View>
          <View style={{ marginTop: 4, minHeight: 16 }}>
            <Delta value={relativeChange(st.pagesPerHour, prev?.pagesPerHour ?? null)} />
          </View>
          <View style={{ marginTop: 8 }}>
            <Line label={tx('Palabras por minuto', 'Words per minute')} value={fmtNum(Math.round(st.wordsPerMin ?? 0))} />
            <Line label={tx('Minutos por página', 'Minutes per page')} value={minPerPage ? num(minPerPage, 1) : '–'} />
            <Line label={tx('Un libro de 300 páginas', 'A 300-page book')} value={formatDuration((300 / st.pagesPerHour) * 3600)} />
          </View>
        </>
      ) : (
        <Txt v="body" tone="muted">
          {tx('Necesitamos al menos 10 minutos de lectura en este periodo para calcularla.', 'We need at least 10 minutes of reading in this period to work it out.')}
        </Txt>
      )}

      <SectionTitle>{tx('Sesiones', 'Sessions')}</SectionTitle>
      <StatRow
        items={[
          { value: fmtNum(st.sessions), label: tx('sesiones', 'sessions') },
          { value: avgSession ? formatDurationCompact(avgSession) : '–', label: tx('media', 'average') },
          { value: st.longest ? formatDurationCompact(st.longest) : '–', label: tx('la más larga', 'longest') },
        ]}
      />
    </>
  );
  const when = (
    <>
      <SectionTitle>{tx('Cuándo lees', 'When you read')}</SectionTitle>
      {peak ? (
        <>
          <Txt v="title" italic>
            {pad2(peak.from)} – {pad2(peak.to)}
          </Txt>
          <Txt v="caption" tone="muted" style={{ marginTop: 2, marginBottom: 14 }}>
            {tx(`Tu franja favorita (${Math.round(peak.share * 100)}% del tiempo)`, `Your favourite window (${Math.round(peak.share * 100)}% of your time)`)}
          </Txt>
          <MiniBars
            key={`h-${range}`}
            values={st.hours}
            axisLabels={['0h', '6h', '12h', '18h', '24h']}
            highlight={(h) => [0, 1, 2].some((k) => (peak.from + k) % 24 === h)}
            describeBar={(h, sec) => `${pad2(h)} – ${pad2((h + 1) % 24)}   ${sec > 0 ? formatDurationCompact(sec) : tx('sin lectura', 'no reading')}`}
          />
        </>
      ) : (
        <Txt v="body" tone="muted">
          {tx('Las horas de lectura se registran desde esta versión.', 'Reading hours are recorded from this version on.')}
        </Txt>
      )}
      {weekdayMax > 0 && (
        <View style={{ marginTop: 24 }}>
          <Txt v="eyebrow" tone="muted" style={{ fontSize: 9.5, marginBottom: 10 }}>
            {tx('Días de la semana', 'Days of the week')}
          </Txt>
          <MiniBars
            key={`w-${range}`}
            values={st.weekdays}
            labels={[0, 1, 2, 3, 4, 5, 6].map((i) => weekdayShort(new Date(2024, 0, 1 + i)).slice(0, 2))}
            highlight={(i) => st.weekdays[i] === weekdayMax}
            describeBar={(i, sec) => `${weekdayNames[i]}   ${sec > 0 ? formatDurationCompact(sec) : tx('sin lectura', 'no reading')}`}
          />
        </View>
      )}
    </>
  );
  const byBook = (
    <>
      {topBooks.length > 0 && (
        <>
          <SectionTitle>{tx('Por libro', 'By book')}</SectionTitle>
          {topBooks.map((b) => {
            const pages = b.readPages ?? 0;
            const pph = b.readSeconds >= 600 && pages > 0 ? pages / (b.readSeconds / 3600) : null;
            return (
              <Tap key={b.id} onPress={() => router.push(`/reader/${b.id}`)} style={{ minHeight: 62, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <Cover book={b} width={38} radius={4} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt v="label" numberOfLines={1}>
                    {b.title}
                  </Txt>
                  <Txt v="caption" tone="muted" numberOfLines={1} style={{ marginTop: 2 }}>
                    {formatDurationCompact(b.readSeconds)}   {Math.floor(b.progress * 100)}%
                  </Txt>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Txt v="mono" style={{ fontSize: 13 }}>
                    {pph ? fmtNum(Math.round(pph)) : '–'}
                  </Txt>
                  <Txt v="eyebrow" tone="muted" style={{ fontSize: 9 }}>
                    {tx('pág/h', 'pg/h')}
                  </Txt>
                </View>
              </Tap>
            );
          })}
        </>
      )}
    </>
  );

  return (
    <Screen>
      {header}
      <View style={desktop ? { maxWidth: 480 } : undefined}>
        <RangePicker value={range} onChange={setRange} />
      </View>
      {desktop ? (
        <Columns ratio={1.4} main={<>{chart}{when}</>} side={<>{numbers}{byBook}</>} />
      ) : (
        <>
          {chart}
          {numbers}
          {when}
          {byBook}
        </>
      )}

      <Txt v="caption" tone="muted" style={{ marginTop: 32 }}>
        {tx(`1 página equivale a ${fmtNum(CHARS_PER_PAGE)} caracteres (~${Math.round(CHARS_PER_PAGE / CHARS_PER_WORD)} palabras).`, `1 page equals ${fmtNum(CHARS_PER_PAGE)} characters (~${Math.round(CHARS_PER_PAGE / CHARS_PER_WORD)} words).`)}
      </Txt>
    </Screen>
  );
}
