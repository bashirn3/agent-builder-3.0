import { prodApi } from '../../data/prodApi'
import { fetchMeasure, type Band, type MeasureReport, type Pair, type PastBand } from '../../data/measureApi'
import { locale, useCopy, type Copy } from '../../i18n'
import { CheckCheck, MessageCircle, Users } from '../../ui/icons'
import { AreaChart, RankTable, StatCard, type RankRow } from './charts'
import { deadlineWeeks, type DeadlineWeeks, type Share } from './deadlineWeeks'
import { Card, CardsSkeleton, ErrorState, fmtDay, fmtNum, InfoTip, RefreshButton, useProdData } from './shared'

const UPCOMING: Band[] = ['0-7', '7-14', '14-21', '21-30']
const PAST: PastBand[] = ['1-7', '8-14', '15-21', '22-30', '31-40']
const dash = (band: string) => band.replace('-', '–')
const pct = (value: number) => `${value.toFixed(1)}%`
const whole = (value: number) => `${value.toLocaleString(locale(), { maximumFractionDigits: 0 })} %`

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

function ByWeek({ data, t }: { data: DeadlineWeeks; t: Copy['measure'] }) {
  const { weeks, holdout, messaged } = data
  const note = (share: Share | null) => share ? `${whole(share.rate * 100)} · ${t.byWeekTotals(share.booked, share.people)}` : undefined
  const series = [{ key: 'messaged', label: t.byWeekMessaged, color: '#2563eb', values: weeks.map((week) => week.rate * 100), note: note(messaged) }]
  if (holdout) series.push({ key: 'holdout', label: t.byWeekHoldout, color: '#94a3b8', values: weeks.map(() => holdout.rate * 100), note: note(holdout) })
  const noticeOf = (days: number | null) => days === null ? '' : t.noticeAbout(Math.max(1, Math.round(days)))
  return (
    <Card title={t.byWeekTitle} aside={<span className="k1-measure__chart-head"><span className="k1-hint">{t.byWeekRange}</span><InfoTip label={t.moreInfo} text={t.byWeekInfo} /></span>}>
      <AreaChart
        label={t.byWeekTitle}
        domain={[0, 100]}
        x={weeks.map((week) => ({ key: week.key, label: fmtDay(week.key), sub: noticeOf(week.notice) || undefined, flag: week.passed ? undefined : t.weekInProgress }))}
        straight
        series={series}
        format={whole}
        footer={(index) => <small>{t.byWeekFooter(weeks[index].booked, weeks[index].people, weeks[index].passed ? '' : t.weekInProgress)}</small>}
      />
    </Card>
  )
}

function View({ report, weeks, weeksLoading, t }: { report: MeasureReport; weeks: DeadlineWeeks | null; weeksLoading: boolean; t: Copy['measure'] }) {
  return (
    <>
      {!report.ok_sync && <p className="k1-prod-note" role="note">{t.syncWarning}</p>}
      {weeksLoading ? <CardsSkeleton /> : weeks && <ByWeek data={weeks} t={t} />}

      <div className="k1-stat-cards k1-stat-cards--three k1-measure__cards">
        <StatCard icon={<MessageCircle size={14} />} label={t.bookings} value={fmtNum(report.booked)} hint={t.bookingsHint(report.bookedChat)} info={<InfoTip label={t.moreInfo} text={t.bookingsInfo} />} />
        <StatCard icon={<Users size={14} />} label={t.cleanedNatural} tag={t.projection} value={pct(report.cleaned)} hint={t.cleanedNaturalHint} info={<InfoTip label={t.moreInfo} text={t.cleanedNaturalInfo} />} />
        <StatCard icon={<CheckCheck size={14} />} label={t.outreachGroup} tag={t.projection} value={pct(report.us)} hint={t.outreachGroupHint} info={<InfoTip label={t.moreInfo} text={t.outreachGroupInfo} />} />
      </div>

      {report.series && report.series.length > 0 && (
        <Card title={t.trendTitle} aside={<span className="k1-measure__chart-head"><span className="k1-hint">{t.trendRange}</span><InfoTip label={t.moreInfo} text={t.trendNote} /></span>}>
          <AreaChart
            label={t.trendTitle}
            domain={[30, 80]}
            x={report.series.map((point) => ({ key: point.day, label: fmtDay(point.day) }))}
            series={[
              { key: 'us', label: t.outreachGroup, color: '#2563eb', values: report.series.map((point) => point.us) },
              { key: 'cleaned', label: t.cleanedNatural, color: '#94a3b8', values: report.series.map((point) => point.cleaned) },
            ]}
            format={pct}
            footer={(index) => <small>{t.trendBookings(fmtNum(report.series![index].booked))}</small>}
          />
        </Card>
      )}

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
          <p className="k1-prod-head__sub">{m.describe}</p>
        </div>
        <div className="k1-prod-head__end">
          <RefreshButton onClick={() => { reload(); home.reload() }} busy={refreshing || home.refreshing} />
        </div>
      </header>
      {loading ? <CardsSkeleton /> : error && !data ? <ErrorState error={error} onRetry={reload} /> : data && <View report={data} weeks={home.data} weeksLoading={home.loading} t={m} />}
    </div>
  )
}
