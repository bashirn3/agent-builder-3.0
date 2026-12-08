import { fetchMeasure, type Band, type MeasureReport, type Pair, type PastBand } from '../../data/measureApi'
import { locale, useCopy, type Copy } from '../../i18n'
import { Check, MessageCircle, MessagesSquare, Users } from '../../ui/icons'
import { StatCard } from './charts'
import { Card, CardsSkeleton, ErrorState, fmtNum, RefreshButton, useProdData } from './shared'

const UPCOMING: Band[] = ['0-7', '7-14', '14-21', '21-30']
const PAST: PastBand[] = ['1-7', '8-14', '15-21', '22-30', '31-40']
const dash = (band: string) => band.replace('-', '–')
const pct = (value: number) => `${value.toFixed(1)}%`

// "6:51am UK, Friday 4 December 2026" in English, "ma 7. joulukuuta 2026 klo 19.30 FI" in Finnish.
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

function RateCell({ pair, kind, t }: { pair: Pair; kind: 'assigned' | 'holdout'; t: Copy['measure'] }) {
  const [num, den] = pair
  if (!den) return <td className="k1-table__num">{t.none}</td>
  const rate = (num / den) * 100
  return (
    <td className="k1-table__num k1-measure__cell">
      <span>{t.of(num, den, rate.toFixed(1))}</span>
      <span className="k1-measure__bar" aria-hidden="true"><i className={`k1-measure__fill k1-measure__fill--${kind}`} style={{ width: `${Math.min(100, rate)}%` }} /></span>
    </td>
  )
}

function RateTable({ label, first, second, rows, t }: {
  label: string
  first: string
  second: string
  rows: Array<{ key: string; label: string; a: Pair; h: Pair }>
  t: Copy['measure']
}) {
  return (
    <div className="k1-prod-scroll">
      <table className="k1-table k1-measure__table" aria-label={label}>
        <thead>
          <tr><th scope="col">{label}</th><th scope="col">{first}</th><th scope="col">{second}</th></tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.label}</th>
              <RateCell pair={row.a} kind="assigned" t={t} />
              <RateCell pair={row.h} kind="holdout" t={t} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function View({ report, t }: { report: MeasureReport; t: Copy['measure'] }) {
  const upcoming = UPCOMING.map((band) => ({ key: band, label: t.days(dash(band)), ...report.table[band] }))
  const past = PAST.map((band) => ({ key: band, label: dash(band), ...report.past[band] }))
  const bookedLeft = report.bookings.filter((row) => row.left).length
  return (
    <>
      <p className="k1-hint k1-measure__sync">{t.asOfSync(stamp(report.asof, 'Europe/Helsinki', 'FI'))}</p>
      {!report.ok_sync && <p className="k1-prod-note" role="note">{t.syncWarning}</p>}
      <div className="k1-stat-cards k1-measure__cards">
        <StatCard icon={<Users size={14} />} label={t.cleanedNatural} value={pct(report.cleaned)} />
        <StatCard icon={<Check size={14} />} label={t.assignedGroup} value={pct(report.us)} />
        <StatCard icon={<MessagesSquare size={14} />} label={t.leftMessaged} value={fmtNum(report.already)} hint={t.leftMessagedHint} />
        <StatCard icon={<MessageCircle size={14} />} label={t.chatBookings} value={fmtNum(report.bookings.length)} hint={bookedLeft ? t.alsoLeft(bookedLeft) : undefined} />
      </div>

      <Card title={t.upcoming} aside={<MeasureKey t={t} />}>
        <RateTable label={t.daysToInspection} first={t.assigned} second={t.holdout} rows={upcoming} t={t} />
      </Card>

      <Card title={t.pastDue} aside={<MeasureKey t={t} />}>
        <RateTable label={t.daysPast} first={t.assigned} second={t.holdout} rows={past} t={t} />
      </Card>

      <Card title={t.chatBookings}>
        {report.bookings.length ? (
          <div className="k1-prod-scroll">
            <table className="k1-table k1-measure__table" aria-label={t.chatBookings}>
              <thead>
                <tr><th scope="col">{t.when}</th><th scope="col">{t.band}</th><th scope="col">{t.group}</th><th scope="col">{t.status}</th></tr>
              </thead>
              <tbody>
                {report.bookings.map((row) => (
                  <tr key={row.at}>
                    <th scope="row">{stamp(row.at, 'Europe/London', 'UK')}</th>
                    <td>{row.band ? t.days(dash(row.band)) : '—'}</td>
                    <td>{t.assigned}</td>
                    <td><span className={`k1-tag${row.left ? '' : ' k1-tag--ok'}`}>{row.left ? t.leftList : t.stillBooking}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="k1-hint">{t.noBookings}</p>}
      </Card>

      <p className="k1-hint">{t.updated(stamp(report.updated_at, 'Europe/London', 'UK'))}</p>
    </>
  )
}

function MeasureKey({ t }: { t: Copy['measure'] }) {
  return (
    <span className="k1-measure__key">
      <span><i className="k1-measure__fill k1-measure__fill--assigned" />{t.assigned}</span>
      <span><i className="k1-measure__fill k1-measure__fill--holdout" />{t.holdout}</span>
    </span>
  )
}

export function MeasurePage() {
  const t = useCopy()
  const m = t.measure
  const { data, error, loading, refreshing, reload } = useProdData((signal) => fetchMeasure(signal), [], true)
  return (
    <div className="k1-page k1-prod">
      <header className="k1-prod-head">
        <div className="k1-prod-head__text">
          <div className="k1-prod-head__title"><h1 className="k1-page-title">{m.title}</h1></div>
          <p className="k1-prod-head__sub">{m.describe}</p>
        </div>
        <div className="k1-prod-head__end">
          <RefreshButton onClick={reload} busy={refreshing} />
        </div>
      </header>
      {loading ? <CardsSkeleton /> : error && !data ? <ErrorState error={error} onRetry={reload} /> : data && <View report={data} t={m} />}
    </div>
  )
}
