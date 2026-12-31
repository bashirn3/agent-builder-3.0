import { useState } from 'react'
import { fetchMeasure, fillOutreach } from '../../data/measureApi'
import { isSample, prodApi, type Range } from '../../data/prodApi'
import { locale, useCopy } from '../../i18n'
import { href } from '../../routes'
import { CalendarDays, Check, MessageCircle, MessagesSquare, Users } from '../../ui/icons'
import { AreaChart, StatCard } from './charts'
import { Card, CardsSkeleton, ErrorState, fmtDay, fmtNum, fmtRate, InfoTip, ProdHead, useProdData } from './shared'

const RANGES: Range[] = ['week', 'month', 'all']

function fmtSplit(count: number | undefined, contacts: number) {
  if (count === undefined || !contacts) return '—'
  return `${(Math.round((count / contacts) * 1000) / 10).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`
}

function helsinkiToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Helsinki', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

export function HomePage() {
  const t = useCopy()
  const p = t.prod.home
  const today = helsinkiToday()
  const [range, setRange] = useState<Range>('week')
  const { data, error, loading, refreshing, reload } = useProdData((signal, mode) => prodApi.home({ range }, signal, mode !== 'load'), [range], true)
  const outreach = useProdData(
    (signal, mode) => isSample('home') ? Promise.resolve([]) : fetchMeasure(signal, mode !== 'load').then((report) => report.outreach_days ?? []).catch(() => []),
    [], true,
  )
  const week = data?.this_week
  const days = fillOutreach((week?.bookings_per_day ?? []).filter((day) => day.day.slice(0, 10) <= today), outreach.data ?? [])
  const deliveredTotal = Math.max(week?.delivered ?? 0, days.reduce((sum, day) => sum + (day.delivered ?? 0), 0))
  const byDay = days.length > 0
  const points = byDay
    ? days.map((day) => ({ key: day.day, booked: day.booked, delivered: day.delivered, reminded: day.reminded ?? 0 }))
    : (week?.bookings_per_week.slice(-8) ?? []).map((item) => ({ key: item.week_start, booked: item.booked, delivered: item.delivered, reminded: item.reminded ?? 0 }))
  const hasDelivered = points.some((point) => point.delivered !== undefined)

  return (
    <div className="k1-page k1-prod">
      <ProdHead title={t.nav.homePage} description={t.prod.describe.home} sample={isSample('home')} onRefresh={() => { reload(); outreach.reload() }} refreshing={refreshing}>
        <div className="k1-segmented" role="group" aria-label={p.range}>
          {RANGES.map((value) => (
            <button key={value} type="button" className={range === value ? 'is-active' : undefined} aria-pressed={range === value} onClick={() => setRange(value)}>{p.ranges[value]}</button>
          ))}
        </div>
      </ProdHead>
      {loading ? <CardsSkeleton /> : error && !data ? <ErrorState error={error} onRetry={reload} /> : data && (
        <>
          <div className="k1-stat-cards k1-stat-cards--five">
            <StatCard icon={<Check size={14} />} label={t.prod.funnel.delivered} value={fmtNum(deliveredTotal)} />
            <StatCard icon={<Users size={14} />} label={t.prod.funnel.reached} value={fmtNum(data.this_week.reached ?? 0)} />
            <StatCard icon={<MessagesSquare size={14} />} label={t.prod.funnel.replied} value={fmtNum(data.this_week.replied)} />
            <StatCard icon={<CalendarDays size={14} />} label={t.prod.funnel.booked} value={fmtNum(data.this_week.booked_customers ?? data.this_week.booked)} />
            <StatCard icon={<MessageCircle size={14} />} label={t.prod.funnel.bookedThroughChat} value={fmtNum(data.this_week.booked_in_chat ?? data.this_week.booked)} />
          </div>

          <Card title={p.bookings} aside={<span className="k1-hint">{p.ranges[range]}</span>}>
            <AreaChart
              label={byDay ? p.bookingsPerDay : p.bookingsPerWeek}
              scale="log"
              x={points.map((point) => ({ key: point.key, label: fmtDay(point.key) }))}
              series={[
                ...(hasDelivered ? [
                  { key: 'delivered', label: t.prod.funnel.delivered, color: '#93c5fd', values: points.map((point) => point.delivered ?? 0) },
                  { key: 'reminded', label: p.reminded, color: '#3b82f6', values: points.map((point) => point.reminded) },
                ] : []),
                { key: 'booked', label: t.prod.funnel.booked, color: '#1d4ed8', values: points.map((point) => point.booked) },
              ]}
            />
          </Card>

          <div className="k1-prod-grid k1-prod-grid--two">
            <Card title={p.bookingRate} aside={<InfoTip text={p.bookingRateTip} label={p.bookingRate} />}>
              {(() => {
                const byDeadline = data.value.by_deadline?.on_time ?? data.value.by_deadline
                const rate = byDeadline ? byDeadline.rate : data.value.rate
                return (
                  <>
                    <div className="k1-prod-figure">
                      <strong>{fmtRate(rate)}</strong>
                      <span>
                        {byDeadline
                          ? p.byDeadlineCount(fmtNum(byDeadline.booked), fmtNum(byDeadline.people))
                          : p.deadlineSplit(fmtSplit(data.value.before_deadline, data.value.delivered_contacts), fmtSplit(data.value.after_deadline, data.value.delivered_contacts))}
                      </span>
                    </div>
                    <span className="k1-rank__bar" aria-hidden="true"><span style={{ width: `${Math.min(1, rate ?? 0) * 100}%` }} /></span>
                    {!byDeadline && <p className="k1-hint">{p.rateHint(fmtNum(data.value.converted), fmtNum(data.value.delivered_contacts))}</p>}
                  </>
                )
              })()}
            </Card>

            <Card title={p.leadsLeft} aside={<a className="k1-link" href={href({ page: 'liveLeads' })}>{p.seeLeads}</a>}>
              <div className="k1-prod-figure">
                <strong>{fmtNum(data.leads_left.in_window)}</strong>
                <span>{p.inWindow(data.leads_left.window.min_days, data.leads_left.window.max_days)}</span>
              </div>
              <p className="k1-hint">{p.windowHint}</p>
            </Card>
          </div>
        </>
      )}
    </div>
  )
}
