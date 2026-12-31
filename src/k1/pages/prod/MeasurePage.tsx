import { prodApi } from '../../data/prodApi'
import { fetchMeasure, type Band, type MeasureReport, type Pair, type PastBand } from '../../data/measureApi'
import { locale, useCopy, type Copy } from '../../i18n'
import { CheckCheck, MessageCircle, Users } from '../../ui/icons'
import { AreaChart, RankTable, StatCard, type RankRow } from './charts'
import { deadlineWeeks, type DeadlineWeeks } from './deadlineWeeks'
import { Card, CardsSkeleton, ErrorState, fmtDay, InfoTip, RefreshButton, useProdData } from './shared'

const UPCOMING: Band[] = ['0-7', '7-14', '14-21', '21-30']
const PAST: PastBand[] = ['1-7', '8-14', '15-21', '22-30', '31-40']
const dash = (band: string) => band.replace('-', '–')
const pct = (value: number) => `${value.toFixed(1)}%`
const tenth = (value: number) => Math.round(value * 10) / 10
const measuredPct = (value: number) => `${tenth(value)}%`
const whole = (value: number) => `${Math.round(value)}%`
const points = (value: number) => `${value < 0 ? '−' : '+'}${Math.abs(value)}pp`

// "6:51am UK, Friday 4 December 2026" in English, "19.30 FI, maanantaina 7. joulukuuta 2026" in Finnish.
function stamp(iso: string, zone: string, label: string) {
  const date = new Date(iso)
  if (locale() === 'fi-FI') {
    const day = new Intl.DateTimeFormat('fi-FI', { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date)
    const clock = new Intl.DateTimeFormat('fi-FI', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(date)
    return `${clock} ${label}, ${day}`
  }
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(date).map((part) => [part.type, part.value]))
  const clock = `${parts.hour}${parts.minute === '00' ? '' : `:${parts.minute}`}${String(parts.dayPeriod).replace(/\s/g, '').toLowerCase()}`
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date).replace(',', '')
  return `${clock} ${label}, ${day}`
}

function rankRows(bands: string[], data: Record<string, { a: Pair; h: Pair }>, side: 'a' | 'h', label: (band: string) => string, t: Copy['measure']): RankRow[] {
  return bands.map((band) => {
    const [num, den] = data[band][side]
    return {
      key: band,
      label: label(band),
      value: den ? t.of(num, den, ((num / den) * 100).toFixed(1)) : t.none,
      share: den ? num / den : 0,
    }
  })
}

function RatePair({ title, daysLabel, bands, data, label, t }: {
  title: string
  daysLabel: string
  bands: string[]
  data: Record<string, { a: Pair; h: Pair }>
  label: (band: string) => string
  t: Copy['measure']
}) {
  return (
    <Card title={title}>
      <div className="k1-measure__pair">
        <RankTable head={[daysLabel, t.assigned]} rows={rankRows(bands, data, 'a', label, t)} />
        <RankTable head={[daysLabel, t.holdout]} rows={rankRows(bands, data, 'h', label, t)} tone="grey" />
      </div>
    </Card>
  )
}

const BLUE = '#1d4ed8'
const GREY = '#94a3b8'

function Chart({ report, data, t }: { report: MeasureReport; data: DeadlineWeeks; t: Copy['measure'] }) {
  const { weeks, holdout } = data
  const measured = weeks.map((week) => week.rate * 100)
  const held = holdout === null ? null : holdout * 100
  const top = Math.ceil((Math.max(...measured, report.us, report.cleaned, held ?? 0) * 1.25) / 10) * 10
  return (
    <Card title={t.chartTitle}>
      <AreaChart
        label={t.chartTitle}
        room
        domain={[0, top]}
        x={[...weeks.map((week) => ({ key: week.key, label: fmtDay(week.key) })), { key: 'projected', label: t.projected }]}
        series={[
          { key: 'messaged', label: t.messaged, color: BLUE, values: measured },
          ...(held === null ? [] : [{ key: 'holdout', label: t.holdout, color: GREY, values: weeks.map(() => held), thin: true }]),
        ]}
        format={(value) => (value === held ? whole(value) : measuredPct(value))}
        projections={[
          { key: 'messaged', label: t.messaged, to: report.us, text: pct(report.us) },
          ...(held === null ? [] : [{ key: 'holdout', label: t.holdout, to: report.cleaned, text: pct(report.cleaned) }]),
        ]}
        tag={(index) => (index < weeks.length ? t.realTag : t.projectedTag)}
        callouts={[
          { index: weeks.length, value: report.us, color: BLUE, text: pct(report.us), side: 'right' },
          ...(held === null ? [] : [{ index: weeks.length, value: report.cleaned, color: GREY, text: pct(report.cleaned), side: 'right' as const }]),
        ]}
      />
    </Card>
  )
}

function View({ report, weeks, weeksLoading, t }: { report: MeasureReport; weeks: DeadlineWeeks | null; weeksLoading: boolean; t: Copy['measure'] }) {
  const measuredMessaged = weeks?.messaged == null ? null : tenth(weeks.messaged * 100)
  const measuredHoldout = weeks?.holdout == null ? null : Math.round(weeks.holdout * 100)
  const measured = (value: string | null) => value === null ? '\u00a0' : t.measured(value)
  const soFar = (value: string | null) => value === null ? '\u00a0' : t.measuredSoFar(value)
  return (
    <>
      {!report.ok_sync && <p className="k1-prod-note" role="note">{t.syncWarning}</p>}
      <div className="k1-stat-cards k1-stat-cards--three k1-measure__cards">
        <StatCard icon={<MessageCircle size={14} />} label={t.messaged} info={<InfoTip label={t.moreInfo} text={t.messagedInfo} />} value={pct(report.us)} hint={soFar(measuredMessaged === null ? null : measuredPct(measuredMessaged))} />
        <StatCard icon={<Users size={14} />} label={t.holdout} info={<InfoTip label={t.moreInfo} text={t.holdoutInfo} />} value={pct(report.cleaned)} hint={soFar(measuredHoldout === null ? null : measuredPct(measuredHoldout))} />
        <StatCard
          icon={<CheckCheck size={14} />}
          label={t.uplift}
          info={<InfoTip label={t.moreInfo} text={t.upliftInfo} />}
          value={points(Math.round(report.us - report.cleaned))}
          hint={measured(measuredMessaged === null || measuredHoldout === null ? null : points(tenth(measuredMessaged - measuredHoldout)))}
        />
      </div>

      {weeksLoading ? <CardsSkeleton /> : weeks && weeks.weeks.length > 0 && <Chart report={report} data={weeks} t={t} />}

      <RatePair title={t.upcoming} daysLabel={t.daysToInspection} bands={UPCOMING} data={report.table} label={(band) => t.days(dash(band))} t={t} />
      <RatePair title={t.pastDue} daysLabel={t.daysPast} bands={PAST} data={report.past} label={dash} t={t} />

      <p className="k1-hint">{t.asOfSync(stamp(report.asof, 'Europe/Helsinki', 'FI'))}</p>
    </>
  )
}

export function MeasurePage() {
  const t = useCopy()
  const m = t.measure
  const { data, error, loading, refreshing, reload } = useProdData((signal, mode) => fetchMeasure(signal, mode !== 'load'), [], true)
  const home = useProdData((_signal, mode) => prodApi.home(undefined, undefined, mode !== 'load').then((feed) => deadlineWeeks(feed.value.by_deadline)).catch(() => null), [], true)
  return (
    <div className="k1-page k1-prod">
      <header className="k1-prod-head">
        <div className="k1-prod-head__text">
          <div className="k1-prod-head__title"><h1 className="k1-page-title">{m.title}</h1></div>
        </div>
        <div className="k1-prod-head__end">
          <RefreshButton onClick={() => { reload(); home.reload() }} busy={refreshing || home.refreshing} />
        </div>
      </header>
      {loading ? <CardsSkeleton /> : error && !data ? <ErrorState error={error} onRetry={reload} /> : data && <View report={data} weeks={home.data} weeksLoading={home.loading} t={m} />}
    </div>
  )
}
