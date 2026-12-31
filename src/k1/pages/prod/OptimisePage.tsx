import { useState } from 'react'
import { isSample, prodApi, reminderSwitchedOff, type HomeData, type Performance, type Range, type Step, type Timing } from '../../data/prodApi'
import { useCopy } from '../../i18n'
import { CalendarDays, Check, Copy, MessagesSquare } from '../../ui/icons'
import { BarChart, PieChart, RankTable, StatCard } from './charts'
import { Card, CardsSkeleton, EmptyState, ErrorState, fmtDay, fmtNum, fmtRate, ProdHead, stepLabel, useProdData } from './shared'

const RANGES: Range[] = ['week', 'month', 'all']
const MIN_SENDS = 10
const MATRIX_COLUMNS = ['eligible', 'delivered', 'replied', 'booked_in_chat', 'left_list', 'converted', 'stops', 'handoffs'] as const

type Notify = (toast: { title: string; body: string; tone?: 'success' | 'error' }) => void

const FIELD_GUIDE = [
  'K1 Katsastus WhatsApp outreach: raw performance data from the Optimise page.',
  'Customers whose vehicle inspection deadline is near get a WhatsApp first message and up to 3 reminders, and can book in the chat.',
  'Times and weekdays are Europe/Helsinki. weekday 1 = Monday. week_start is the Monday of the week.',
  'funnel.left_list = customers who dropped off K1\'s daily list (booked or inspected elsewhere); funnel.stops = customers who asked us to stop messaging them in the period.',
  'Rates are fractions from 0 to 1. funnel.sent and funnel.delivered count messages. funnel.people_messaged and funnel.people_reached count customers. funnel.rate = converted / people_reached, where converted means booked.',
  'holdout = customers deliberately not messaged (10%); holdout_converted = how many of them booked anyway. uplift = rate minus the hold-out booking rate.',
  'send_hours gives reply_rate and booking_rate for messages sent in that weekday and hour. It lists every cell, including those with few sends; the page only shows cells with 10 or more sends. send_hours_by.opener and send_hours_by.reminders give the same cells for first messages only and for reminders only (reminder_1, reminder_2, reminder_3).',
  'by_message.step: opener is the first message. reminder_2 is the day 7 reminder. reminder_1 is the day 14 reminder and reminder_3 is the past due reminder; both are left out of the table while switched off.',
  'bookings_per_week.by_step counts each booking under the last message the customer got before booking.',
  'A null rate or uplift means there is not enough data yet.',
]

function reasonKey(label: string) {
  const key = label.trim().toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ')
  if (key === 'not owner' || key === 'not their vehicle') return 'not their vehicle'
  if (key === 'vehicle sold' || key === 'sold the vehicle') return 'sold the vehicle'
  if (key === 'no longer their vehicle' || key === 'no longer owns' || key === 'no longer owns it') return 'no longer owns it'
  if (key === 'vehicle off the road' || key === 'off the road') return 'off the road'
  if (key === 'booked elsewhere') return 'booked elsewhere'
  if (key === 'data removal request' || key === 'asked to delete their data') return 'asked to delete their data'
  return key
}

function reasonSlices(reasons: Performance['reasons'], groups: Record<string, string>, names: Record<string, string>) {
  const totals = new Map<string, number>()
  for (const reason of reasons) {
    const key = reasonKey(reason.label)
    const label = groups[key] ?? names[key] ?? reason.label
    totals.set(label, (totals.get(label) ?? 0) + reason.count)
  }
  return [...totals.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([label, value]) => ({ key: label, label, value }))
}

function rawExport(data: Performance, range: Range, rangeLabel: string) {
  return JSON.stringify({
    about: FIELD_GUIDE,
    range: { key: range, label: rangeLabel },
    sample_data: isSample('performance'),
    copied_at: new Date().toISOString(),
    data,
  }, null, 2)
}

export function OptimisePage({ notify }: { notify: Notify }) {
  const t = useCopy()
  const p = t.prod.optimise
  const [range, setRange] = useState<Range>('month')
  const perf = useProdData((signal, mode) => prodApi.performance(range, signal, mode !== 'load'), [range])
  const controls = useProdData((signal, mode) => prodApi.controls(signal, mode !== 'load').catch(() => null), [])
  const byDeadline = useProdData((_signal, mode) => prodApi.homeByDeadline(mode !== 'load').catch(() => null), [])

  const reload = () => {
    perf.reload()
    controls.reload()
    byDeadline.reload()
  }

  const copyAll = () => {
    if (!perf.data) return
    void navigator.clipboard?.writeText(rawExport(perf.data, range, p.ranges[range]))
      .then(() => notify({ title: p.copied, body: p.copiedBody(p.ranges[range]) }))
      .catch(() => notify({ tone: 'error', title: t.common.copyFailed, body: t.common.clipboardBlocked }))
  }

  return (
    <div className="k1-page k1-prod">
      <ProdHead title={t.nav.optimise} description={t.prod.describe.optimise} sample={isSample('performance')} onRefresh={reload} refreshing={perf.refreshing}>
        <button type="button" className="k1-btn k1-btn--outline k1-prod-copy" onClick={copyAll} disabled={!perf.data}>
          <Copy size={14} strokeWidth={1.75} />{p.copyAll}
        </button>
        <div className="k1-segmented" role="group" aria-label={p.range}>
          {RANGES.map((value) => (
            <button key={value} type="button" className={range === value ? 'is-active' : undefined} aria-pressed={range === value} onClick={() => setRange(value)}>{p.ranges[value]}</button>
          ))}
        </div>
      </ProdHead>
      {perf.loading ? <CardsSkeleton /> : perf.error && !perf.data ? <ErrorState error={perf.error} onRetry={reload} /> : perf.data && (
        perf.data.funnel.sent === 0 ? <EmptyState title={p.empty} body={p.emptyBody} /> : <Report data={perf.data} timing={controls.data?.timing ?? null} byDeadline={byDeadline.data ?? null} />
      )}
    </div>
  )
}

function Report({ data, timing, byDeadline }: { data: Performance; timing: Timing | null; byDeadline: HomeData['value']['by_deadline'] | null }) {
  const t = useCopy()
  const p = t.prod.optimise
  const [stationQuery, setStationQuery] = useState('')
  const inWindow = byDeadline?.on_time ?? byDeadline
  const bookingRate = inWindow ? inWindow.rate : data.funnel.rate
  const bookingHint = inWindow ? t.prod.home.byDeadlineCount(fmtNum(inWindow.booked), fmtNum(inWindow.people)) : undefined
  const f = data.funnel
  const off = timing ? reminderSwitchedOff(timing) : new Set<Step>()
  const peopleSent = f.people_messaged ?? f.sent
  const peopleReached = f.people_reached ?? f.delivered
  const reachedPct = peopleSent > 0 ? Math.round((peopleReached / peopleSent) * 100) : 0
  const funnel = [
    { key: 'reached', label: t.prod.funnel.reachedOnWhatsapp, value: t.prod.funnel.reachedValue(fmtNum(peopleReached), fmtNum(peopleSent), reachedPct), share: peopleReached / Math.max(1, peopleSent) },
    { key: 'replied', label: t.prod.funnel.replied, value: fmtNum(f.replied), share: f.replied / Math.max(1, peopleSent) },
    { key: 'booked', label: t.prod.funnel.bookedInChat, value: fmtNum(f.booked_in_chat), share: f.booked_in_chat / Math.max(1, peopleSent) },
    { key: 'left', label: t.prod.funnel.leftList, value: fmtNum(f.left_list), share: f.left_list / Math.max(1, peopleSent) },
  ]
  const stationNeedle = stationQuery.trim().toLowerCase()
  const stations = [...data.by_station]
    .sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1) || b.delivered - a.delivered || a.station.localeCompare(b.station))
    .filter((row) => !stationNeedle || row.station.toLowerCase().includes(stationNeedle))
  const bestRate = Math.max(0.0001, ...data.by_station.map((row) => row.rate ?? 0))
  return (
    <>
      <div className="k1-stat-cards k1-stat-cards--three">
        <StatCard icon={<Check size={14} />} label={t.prod.funnel.reached} value={fmtNum(peopleReached)} />
        <StatCard icon={<MessagesSquare size={14} />} label={t.prod.funnel.replied} value={fmtNum(f.replied)} />
        <StatCard icon={<CalendarDays size={14} />} label={t.prod.home.bookingRate} value={fmtRate(bookingRate)} hint={bookingHint} />
      </div>

      <BookedAfter data={data} off={off} />

      <div className="k1-prod-grid k1-prod-grid--two">
        <Card title={p.funnel}>
          <RankTable
            head={[p.stage, p.customers]}
            rows={funnel}
          />
        </Card>
        <Card
          title={p.byStation}
          aside={
            <input
              className="k1-input k1-rank-filter"
              value={stationQuery}
              placeholder={t.prod.control.searchStations}
              aria-label={t.prod.control.searchStations}
              onChange={(event) => setStationQuery(event.target.value)}
            />
          }
        >
          <div className="k1-rank-scroll">
            <RankTable
              head={[p.station, p.rate]}
              rows={stations.map((row) => ({
                key: row.station,
                label: row.station,
                detail: p.ofDelivered(fmtNum(row.converted), fmtNum(row.delivered)),
                value: fmtRate(row.rate),
                share: (row.rate ?? 0) / bestRate,
              }))}
            />
          </div>
        </Card>
      </div>

      <div className="k1-prod-grid k1-prod-grid--two">
        <Card title={p.byMessage}>
          <div className="k1-prod-scroll">
            <table className="k1-table">
              <thead>
                <tr><th scope="col">{p.message}</th><th scope="col" className="k1-table__num">{t.prod.funnel.sent}</th><th scope="col" className="k1-table__num">{t.prod.funnel.replied}</th><th scope="col" className="k1-table__num">{p.converted}</th></tr>
              </thead>
              <tbody>
                {data.by_message.filter((row) => !off.has(row.step)).map((row) => (
                  <tr key={row.step} className="is-static">
                    <td>{stepLabel(row.step)}</td>
                    <td className="k1-table__num">{fmtNum(row.sent)}</td>
                    <td className="k1-table__num">{fmtNum(row.replied)}</td>
                    <td className="k1-table__num">{fmtNum(row.converted)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title={p.reasons}>
          {data.reasons.length
            ? <PieChart label={p.reasons} slices={reasonSlices(data.reasons, t.prod.reasonGroups, t.prod.reasonNames)} />
            : <p className="k1-hint">{p.noReasons}</p>}
        </Card>
      </div>

      <SendHours data={data} />

      <Card title={p.matrix}>
        <div className="k1-prod-scroll k1-prod-scroll--tall">
          <table className="k1-table k1-prod-matrix">
            <thead>
              <tr>
                <th scope="col">{p.week}</th>
                <th scope="col">{p.station}</th>
                {MATRIX_COLUMNS.map((key) => (
                  <th key={key} scope="col" className="k1-table__num">{p.matrixColumns[key]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.matrix.map((row) => (
                <tr key={`${row.week_start}-${row.station}`} className="is-static">
                  <td>{fmtDay(row.week_start)}</td>
                  <td>{row.station}</td>
                  {MATRIX_COLUMNS.map((key) => (
                    <td key={key} className="k1-table__num">{fmtNum(row[key])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}

const STEP_COLORS: Record<Step, string> = { opener: '#1d4ed8', reminder_1: '#3b82f6', reminder_2: '#60a5fa', reminder_3: '#93c5fd' }
const STEPS: Step[] = ['opener', 'reminder_1', 'reminder_2', 'reminder_3']

function BookedAfter({ data, off }: { data: Performance; off: Set<Step> }) {
  const p = useCopy().prod.optimise
  const weeks = data.bookings_per_week
  const x = weeks.map((week) => ({ key: week.week_start, label: fmtDay(week.week_start) }))
  const byStep = weeks.some((week) => week.by_step)
  const raw = byStep
    ? STEPS.filter((step) => !off.has(step)).map((step) => ({ key: step, label: stepLabel(step), color: STEP_COLORS[step], values: weeks.map((week) => week.by_step?.[step] ?? 0) }))
    : [
      { key: 'before', label: p.beforeDeadline, color: STEP_COLORS.opener, values: weeks.map((week) => week.before_deadline) },
      { key: 'after', label: p.afterDeadline, color: STEP_COLORS.reminder_3, values: weeks.map((week) => week.after_deadline) },
    ]
  const total = raw.reduce((sum, item) => sum + item.values.reduce((a, b) => a + b, 0), 0)
  const series = raw.map((item) => ({ ...item, note: total ? `${Math.round((item.values.reduce((a, b) => a + b, 0) / total) * 100)}\u00a0%` : undefined }))
  return (
    <Card title={byStep ? p.bookedAfter : p.bookingsPerWeek} aside={<span className="k1-hint">{p.bookedAfterHint}</span>}>
      <BarChart label={byStep ? p.bookedAfter : p.bookingsPerWeek} x={x} series={series} share />
    </Card>
  )
}

type HourCell = Performance['send_hours'][number]

const SPLITS = ['all', 'opener', 'reminders'] as const
type Split = (typeof SPLITS)[number]

function SendHours({ data }: { data: Performance }) {
  const p = useCopy().prod.optimise
  const [split, setSplit] = useState<Split>('all')
  const by = data.send_hours_by
  const source = split === 'all' || !by ? data.send_hours : by[split]
  const cells = source.filter((cell) => cell.sends >= MIN_SENDS)
  const hasBookings = cells.some((cell) => cell.booking_rate !== undefined)
  return (
    <>
      {by && (
        <div className="k1-segmented k1-prod-split" role="group" aria-label={p.sendSplit}>
          {SPLITS.map((value) => (
            <button key={value} type="button" className={split === value ? 'is-active' : undefined} aria-pressed={split === value} onClick={() => setSplit(value)}>{p.sendSplits[value]}</button>
          ))}
        </div>
      )}
      <div className="k1-prod-grid k1-prod-grid--two">
        <HourHeat title={p.sendHours} cells={cells} rate={(cell) => cell.reply_rate} hint={p.cellHint} />
        <HourHeat title={p.bookingHours} cells={hasBookings ? cells : []} rate={(cell) => cell.booking_rate ?? null} hint={p.bookingCellHint} />
      </div>
    </>
  )
}

function HourHeat({ title, cells, rate, hint }: { title: string; cells: HourCell[]; rate: (cell: HourCell) => number | null; hint: (sends: string, rate: string) => string }) {
  const t = useCopy()
  const p = t.prod.optimise
  const hours = [...new Set(cells.map((cell) => cell.hour))].sort((a, b) => a - b)
  const days = [...new Set(cells.map((cell) => cell.weekday))].sort((a, b) => a - b)
  const top = Math.max(0.01, ...cells.map((cell) => rate(cell) ?? 0))
  const find = (weekday: number, hour: number) => cells.find((cell) => cell.weekday === weekday && cell.hour === hour)
  return (
    <Card title={title} aside={<span className="k1-hint">{p.sendHoursHint(MIN_SENDS)}</span>}>
      {cells.length ? (
        <div className="k1-prod-scroll">
          <table className="k1-heat">
            <thead>
              <tr><th scope="col" />{hours.map((hour) => <th key={hour} scope="col">{String(hour).padStart(2, '0')}</th>)}</tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day}>
                  <th scope="row">{t.prod.weekdays[day - 1]}</th>
                  {hours.map((hour) => {
                    const cell = find(day, hour)
                    const value = cell ? rate(cell) : null
                    const strength = value != null ? value / top : 0
                    return (
                      <td key={hour} title={cell ? hint(fmtNum(cell.sends), fmtRate(value)) : undefined}>
                        {cell ? <span style={{ background: `rgba(37, 99, 235, ${0.08 + strength * 0.72})`, color: strength > 0.6 ? '#fff' : undefined }}>{fmtPercent(value)}</span> : <span className="is-empty" />}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="k1-hint">{p.noSendHours(MIN_SENDS)}</p>}
    </Card>
  )
}

function fmtPercent(rate: number | null) {
  return rate === null || !Number.isFinite(rate) ? '—' : `${Math.round(rate * 100)}\u00a0%`
}
