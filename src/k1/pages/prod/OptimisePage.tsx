import { useState } from 'react'
import { isSample, prodApi, reminderSwitchedOff, type ButtonColumn, type Performance, type Range, type Step, type Timing } from '../../data/prodApi'
import { useCopy } from '../../i18n'
import { CalendarDays, Check, Copy, MessagesSquare, Optimise } from '../../ui/icons'
import { BarChart, PieChart, RankTable, StatCard } from './charts'
import { Card, CardsSkeleton, EmptyState, ErrorState, fmtDay, fmtNum, fmtRate, fmtUplift, ProdHead, stepLabel, useProdData } from './shared'

const RANGES: Range[] = ['week', 'month', 'all']
const MIN_SENDS = 10
const UPLIFT_SHOWN_ABOVE = 0.05
const MATRIX_COLUMNS = ['eligible', 'delivered', 'replied', 'booked_in_chat', 'left_list', 'converted', 'stops', 'handoffs'] as const

type Notify = (toast: { title: string; body: string; tone?: 'success' | 'error' }) => void

const FIELD_GUIDE = [
  'K1 Katsastus WhatsApp outreach: raw performance data from the Optimise page.',
  'Customers whose vehicle inspection deadline is near get a WhatsApp first message and up to 3 reminders, and can book in the chat.',
  'Times and weekdays are Europe/Helsinki. weekday 1 = Monday. week_start is the Monday of the week.',
  'funnel.left_list = customers who dropped off K1\'s daily list (booked or inspected elsewhere); funnel.stops = customers who asked us to stop messaging them in the period.',
  'Rates are fractions from 0 to 1. funnel.sent and funnel.delivered count messages. funnel.people_messaged and funnel.people_reached count customers. funnel.rate = converted / people_reached, where converted means booked.',
  'holdout = customers deliberately not messaged (10%); holdout_converted = how many of them booked anyway. uplift = rate minus the hold-out booking rate.',
  'send_hours gives reply_rate and booking_rate for messages sent in that weekday and hour. It lists every cell, including those with few sends; the page only shows cells with 10 or more sends.',
  'by_message.step: opener is the first message. reminder_2 is the day 7 reminder. reminder_1 is the day 14 reminder and reminder_3 is the past due reminder; both are left out of the table while switched off.',
  'bookings_per_week.by_step counts each booking under the last message the customer got before booking.',
  'button_compare compares messages that ended with the WhatsApp reply button against messages that ended with the booking link (link from 3 Dec 13:00 Helsinki for the first message, from 4 Dec for reminders). Hold-out leads are left out. Replies, bookings and leaving the list count under the button on the last message before them. left_list and left_rate cover only people whose message is at least 7 days old (matured_through is the newest send day included); matured_people = 0 means not yet. Clicks on K1\'s site are not visible.',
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
  const { data, error, loading, refreshing, reload } = useProdData(async (signal) => {
    const [performance, controls] = await Promise.all([
      prodApi.performance(range, signal),
      prodApi.controls(signal).catch(() => null),
    ])
    return { performance, timing: controls?.timing ?? null }
  }, [range])

  const copyAll = () => {
    if (!data) return
    void navigator.clipboard?.writeText(rawExport(data.performance, range, p.ranges[range]))
      .then(() => notify({ title: p.copied, body: p.copiedBody(p.ranges[range]) }))
      .catch(() => notify({ tone: 'error', title: t.common.copyFailed, body: t.common.clipboardBlocked }))
  }

  return (
    <div className="k1-page k1-prod">
      <ProdHead title={t.nav.optimise} description={t.prod.describe.optimise} sample={isSample('performance')} onRefresh={reload} refreshing={refreshing}>
        <button type="button" className="k1-btn k1-btn--outline k1-prod-copy" onClick={copyAll} disabled={!data}>
          <Copy size={14} strokeWidth={1.75} />{p.copyAll}
        </button>
        <div className="k1-segmented" role="group" aria-label={p.range}>
          {RANGES.map((value) => (
            <button key={value} type="button" className={range === value ? 'is-active' : undefined} aria-pressed={range === value} onClick={() => setRange(value)}>{p.ranges[value]}</button>
          ))}
        </div>
      </ProdHead>
      {loading ? <CardsSkeleton /> : error && !data ? <ErrorState error={error} onRetry={reload} /> : data && (
        data.performance.funnel.sent === 0 ? <EmptyState title={p.empty} body={p.emptyBody} /> : <Report data={data.performance} timing={data.timing} />
      )}
    </div>
  )
}

function Report({ data, timing }: { data: Performance; timing: Timing | null }) {
  const t = useCopy()
  const p = t.prod.optimise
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
  const showUplift = f.uplift != null && f.uplift >= UPLIFT_SHOWN_ABOVE
  const bestRate = Math.max(0.0001, ...data.by_station.map((row) => row.rate ?? 0))
  return (
    <>
      <div className={showUplift ? 'k1-stat-cards' : 'k1-stat-cards k1-stat-cards--three'}>
        <StatCard icon={<Check size={14} />} label={t.prod.funnel.reached} value={fmtNum(peopleReached)} />
        <StatCard icon={<MessagesSquare size={14} />} label={t.prod.funnel.replied} value={fmtNum(f.replied)} />
        <StatCard icon={<CalendarDays size={14} />} label={p.rate} value={fmtRate(f.rate)} />
        {showUplift && <StatCard icon={<Optimise size={14} />} label={p.uplift} value={fmtUplift(f.uplift)} hint={p.upliftHint(fmtNum(f.holdout_converted), fmtNum(f.holdout))} />}
      </div>

      <BookedAfter data={data} off={off} />

      {data.button_compare && <ButtonCompareCard data={data.button_compare} />}

      <div className="k1-prod-grid k1-prod-grid--two">
        <Card title={p.funnel}>
          <RankTable
            head={[p.stage, p.customers]}
            rows={funnel}
          />
        </Card>
        <Card title={p.byStation}>
          <RankTable
            head={[p.station, p.rate]}
            rows={data.by_station.map((row) => ({
              key: row.station,
              label: row.station,
              detail: p.ofDelivered(fmtNum(row.converted), fmtNum(row.delivered)),
              value: fmtRate(row.rate),
              share: (row.rate ?? 0) / bestRate,
            }))}
          />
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
        <div className="k1-prod-scroll">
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

function ButtonCompareCard({ data }: { data: NonNullable<Performance['button_compare']> }) {
  const p = useCopy().prod.optimise.buttons
  const columns: Array<{ key: 'reply' | 'link'; label: string; col: ButtonColumn }> = [
    { key: 'reply', label: p.reply, col: data.reply },
    { key: 'link', label: p.link, col: data.link },
  ]
  const sevenDay = (col: ButtonColumn, value: string) => col.matured_people === 0
    ? <span className="k1-hint">{p.notYet}</span>
    : (
      <>
        {value}
        {col.matured_people < col.people && <small className="k1-hint k1-prod-basis">{p.basis(fmtNum(col.matured_people), fmtNum(col.people))}</small>}
      </>
    )
  return (
    <Card title={p.title} className="k1-prod-compare-card">
      <div className="k1-prod-scroll">
        <table className="k1-table k1-prod-compare">
          <thead>
            <tr>
              <th scope="col">{p.button}</th>
              {columns.map(({ key, label }) => <th key={key} scope="col" className="k1-table__num">{label}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr className="is-static"><td>{p.sent}</td>{columns.map(({ key, col }) => <td key={key} className="k1-table__num">{fmtNum(col.messages)}</td>)}</tr>
            <tr className="is-static"><td>{p.people}</td>{columns.map(({ key, col }) => <td key={key} className="k1-table__num">{fmtNum(col.people)}</td>)}</tr>
            <tr className="is-static"><td>{p.replied}</td>{columns.map(({ key, col }) => <td key={key} className="k1-table__num">{fmtNum(col.replied)}</td>)}</tr>
            <tr className="is-static"><td>{p.booked}</td>{columns.map(({ key, col }) => <td key={key} className="k1-table__num">{fmtNum(col.booked)}</td>)}</tr>
            <tr className="is-static"><td>{p.left}</td>{columns.map(({ key, col }) => <td key={key} className="k1-table__num">{sevenDay(col, fmtNum(col.left_list))}</td>)}</tr>
            <tr className="is-static"><td>{p.leftRate}</td>{columns.map(({ key, col }) => <td key={key} className="k1-table__num">{sevenDay(col, fmtRate(col.left_rate))}</td>)}</tr>
          </tbody>
        </table>
      </div>
      <p className="k1-hint k1-prod-compare-note">{p.linkStarted}</p>
      <p className="k1-hint k1-prod-compare-note">{p.noClicks} {p.utm}</p>
      <p className="k1-hint k1-prod-compare-note">{p.both}</p>
    </Card>
  )
}

type HourCell = Performance['send_hours'][number]

function SendHours({ data }: { data: Performance }) {
  const p = useCopy().prod.optimise
  const cells = data.send_hours.filter((cell) => cell.sends >= MIN_SENDS)
  const hasBookings = cells.some((cell) => cell.booking_rate !== undefined)
  return (
    <div className="k1-prod-grid k1-prod-grid--two">
      <HourHeat title={p.sendHours} cells={cells} rate={(cell) => cell.reply_rate} hint={p.cellHint} />
      <HourHeat title={p.bookingHours} cells={hasBookings ? cells : []} rate={(cell) => cell.booking_rate ?? null} hint={p.bookingCellHint} />
    </div>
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
