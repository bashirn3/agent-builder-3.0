import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { isSample, ProdError, prodApi, reminderSwitchedOff, type Controls, type Settings, type SettingsPatch, type Step, type Timing } from '../../data/prodApi'
import { copy, useCopy } from '../../i18n'
import { Spinner, Switch } from '../../ui/controls'
import { DayRange } from '../../ui/DayRange'
import { Dialog } from '../../ui/overlay'
import { CardsSkeleton, ErrorState, fmtDay, fmtNum, ProdHead, prodMessage, useProdData } from './shared'

type Notify = (toast: { title: string; body: string; tone?: 'success' | 'error' }) => void
type Plan = Pick<Settings, 'window' | 'timing' | 'daily_cap' | 'sending_hours'>
type Confirm = { kind: 'bot' | 'outreach' }

const TIMING: Array<keyof Timing> = ['reminder_1_days_before', 'reminder_2_days_before', 'reminder_3_days_after', 'gap_after_opener_days', 'gap_between_days']
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7]
const TIMES = Array.from({ length: 49 }, (_, step) => `${String(Math.floor(step / 2)).padStart(2, '0')}:${step % 2 ? '30' : '00'}`)
// The backend takes any HH:MM, so a saved time off the half-hour grid stays selectable.
const timeOptions = (times: string[], current: string) => times.includes(current) ? times : [...times, current].sort()

const planOf = (controls: Controls): Plan => ({
  window: controls.window,
  timing: controls.timing,
  daily_cap: controls.daily_cap,
  sending_hours: controls.sending_hours,
})

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function failure(error: unknown) {
  return error instanceof ProdError ? prodMessage(error) : copy().prod.errors.generic('request_failed')
}

export function ControlPage({ notify }: { notify: Notify }) {
  const t = useCopy()
  const p = t.prod.control
  const { data, setData, error, loading, refreshing, reload } = useProdData((signal, mode) => prodApi.controls(signal, mode !== 'load'), [], true)
  const [plan, setPlan] = useState<Plan | null>(null)
  const [saving, setSaving] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [inWindow, setInWindow] = useState<number | null>(null)
  const [stationQuery, setStationQuery] = useState('')

  // The page refreshes every minute, so a new answer only replaces Planning when nothing there is being edited.
  const savedPlan = useRef<Plan | null>(null)
  useEffect(() => {
    if (!data) return
    const next = planOf(data)
    setPlan((current) => (!current || !savedPlan.current || same(current, savedPlan.current) ? next : current))
    savedPlan.current = next
  }, [data])

  const editable = Boolean(data?.can_edit)
  const sendingReady = data?.sending_ready === true
  const busy = saving !== null
  const range = plan?.window

  useEffect(() => {
    if (!range) return
    const controller = new AbortController()
    setInWindow(null)
    const timer = setTimeout(() => {
      prodApi.leads({ min_days: range.min_days, max_days: range.max_days, limit: 1 }, controller.signal)
        .then((list) => setInWindow(list.total ?? Object.values(list.bands).reduce((sum, count) => sum + count, 0)))
        .catch(() => { if (!controller.signal.aborted) setInWindow(null) })
    }, 250)
    return () => { clearTimeout(timer); controller.abort() }
  }, [range?.min_days, range?.max_days])

  const patch = useMemo<SettingsPatch>(() => {
    if (!data || !plan) return {}
    const saved = planOf(data)
    return Object.fromEntries((Object.keys(plan) as Array<keyof Plan>).filter((key) => !same(plan[key], saved[key])).map((key) => [key, plan[key]]))
  }, [data, plan])
  const dirty = Object.keys(patch).length > 0

  const save = async (change: SettingsPatch, key: string, success: { title: string; body: string }) => {
    setSaving(key)
    try {
      const next = await prodApi.saveControls(change)
      if (key === 'plan') setPlan(planOf(next))
      setData(next)
      notify(success)
    } catch (error) {
      notify({ tone: 'error', title: p.notSaved, body: failure(error) })
    } finally {
      setSaving(null)
    }
  }

  const toggleMaster = (field: 'outreach_on' | 'bot_on', on: boolean) => {
    if (field === 'outreach_on' && on && !sendingReady) return
    if (!on) {
      setConfirm({ kind: field === 'bot_on' ? 'bot' : 'outreach' })
      return
    }
    void save({ [field]: true }, field, { title: p.saved, body: field === 'bot_on' ? p.botOnDone : p.outreachOnDone })
  }

  const toggleStation = (id: number, field: 'first_messages_on' | 'reminders_on', on: boolean) => {
    if (!data) return
    const stations = data.stations.map((station) => station.id === id ? { ...station, [field]: on } : station)
    void save({ stations }, `station-${id}-${field}`, { title: p.saved, body: p.atOnce })
  }

  const onConfirm = () => {
    if (!confirm) return
    const current = confirm
    setConfirm(null)
    const field = current.kind === 'bot' ? 'bot_on' : 'outreach_on'
    void save({ [field]: false }, field, { title: p.saved, body: current.kind === 'bot' ? p.botOffDone : p.outreachOffDone })
  }

  const setTiming = (key: keyof Timing, value: string) => {
    const number = Math.max(0, Math.min(60, Math.round(Number(value) || 0)))
    setPlan((current) => current && { ...current, timing: { ...current.timing, [key]: number } })
  }

  const toggleDay = (day: number) => setPlan((current) => {
    if (!current) return current
    const days = current.sending_hours.days.includes(day) ? current.sending_hours.days.filter((value) => value !== day) : [...current.sending_hours.days, day].sort()
    return { ...current, sending_hours: { ...current.sending_hours, days } }
  })

  const hoursValid = plan ? plan.sending_hours.from < plan.sending_hours.to && plan.sending_hours.days.length > 0 : true
  const capValid = plan ? plan.daily_cap >= 0 && plan.daily_cap <= 1000 : true
  const remindersOff = plan ? reminderSwitchedOff(plan.timing) : new Set<Step>()

  const confirmCopy = confirm?.kind === 'bot'
    ? { title: p.botOffTitle, body: p.botOffBody, action: p.turnOff }
    : confirm?.kind === 'outreach'
      ? { title: p.outreachOffTitle, body: p.outreachOffBody, action: p.turnOff }
      : null

  return (
    <div className="k1-page k1-prod k1-prod--settings">
      <ProdHead title={t.nav.control} description={t.prod.describe.control} sample={isSample('controls')} preview={t.prod.previewControl} onRefresh={reload} refreshing={refreshing} />
      {loading ? <CardsSkeleton cards={3} /> : error && !data ? <ErrorState error={error} onRetry={reload} /> : data && plan && (
        <>
          {!editable && <p className="k1-prod-note" role="note">{p.readOnly}</p>}

          <Section title={p.sending} description={p.sendingHint}>
            <SwitchRow label={p.outreach} hint={p.outreachHint} checked={data.outreach_on} disabled={!editable || busy || (!sendingReady && !data.outreach_on)} pending={saving === 'outreach_on'} onChange={(on) => toggleMaster('outreach_on', on)} />
            {!sendingReady && <p className="k1-prod-note k1-set__notice" role="note">{p.notConnected}</p>}
            <SwitchRow label={p.bot} hint={p.botHint} checked={data.bot_on} disabled={!editable || busy} pending={saving === 'bot_on'} onChange={(on) => toggleMaster('bot_on', on)} />
          </Section>

          <Section title={p.stations} description={p.stationsHint} aside={<span className="k1-hint">{fmtNum(data.stations.length)}</span>}>
            {data.stations.length > 8 && (
              <div className="k1-set__filter">
                <input
                  className="k1-input"
                  value={stationQuery}
                  placeholder={p.searchStations}
                  aria-label={p.searchStations}
                  onChange={(event) => setStationQuery(event.target.value)}
                />
              </div>
            )}
            <div className={data.stations.length > 8 ? 'k1-set__stations' : undefined}>
              {data.stations
                .filter((station) => {
                  const needle = stationQuery.trim().toLowerCase()
                  return !needle || station.name.toLowerCase().includes(needle) || String(station.id).includes(needle)
                })
                .map((station) => (
                  <div key={station.id} className="k1-set__row k1-set__row--station">
                    <span className="k1-set__label">
                      <strong>
                        {station.name}
                        {station.new && <span className="k1-tag k1-set__new" title={station.since ? fmtDay(station.since, true) : undefined}>{p.stationNew}</span>}
                      </strong>
                      <small>{station.id}</small>
                    </span>
                    <span className="k1-set__switches">
                      <label>{p.firstMessages}<Switch checked={station.first_messages_on} disabled={!editable || busy} label={p.firstMessagesAt(station.name)} onChange={(on) => toggleStation(station.id, 'first_messages_on', on)} /></label>
                      <label>{p.reminders}<Switch checked={station.reminders_on} disabled={!editable || busy} label={p.remindersAt(station.name)} onChange={(on) => toggleStation(station.id, 'reminders_on', on)} /></label>
                    </span>
                  </div>
                ))}
            </div>
          </Section>

          <Section
            title={p.planning}
            description={p.planningHint}
            aside={<span className="k1-tag">{p.nextRun}</span>}
            footer={(
              <>
                <p className="k1-hint">{p.nextRunHint}</p>
                <button type="button" className="k1-btn k1-btn--outline" disabled={!dirty || busy} onClick={() => setPlan(planOf(data))}>{p.discard}</button>
                <button
                  type="button"
                  className="k1-btn k1-btn--primary"
                  disabled={!editable || !dirty || busy || !hoursValid || !capValid}
                  aria-busy={saving === 'plan'}
                  onClick={() => void save(patch, 'plan', { title: p.saved, body: p.nextRunHint })}
                >
                  {saving === 'plan' && <Spinner />}{p.save}
                </button>
              </>
            )}
          >
            <fieldset className="k1-set__fields" disabled={!editable || busy}>
              <div className="k1-set__row k1-set__row--stack">
                <div className="k1-prod-window__head">
                  <span className="k1-set__label"><strong>{p.window}</strong></span>
                  <span className="k1-prod-window__value">
                    {t.prod.days(plan.window.min_days, plan.window.max_days)}
                    <span className="k1-prod-window__count">{inWindow === null ? <Spinner size={12} /> : p.leadsInWindow(fmtNum(inWindow))}</span>
                  </span>
                </div>
                <DayRange
                  min={plan.window.min_days}
                  max={plan.window.max_days}
                  disabled={!editable || busy}
                  onChange={(next) => setPlan((current) => current && { ...current, window: { min_days: next.min, max_days: next.max } })}
                  label={{ from: t.prod.fromDays, to: t.prod.toDays }}
                />
                <p className="k1-hint">{p.windowHint}</p>
              </div>

              {TIMING.map((key) => {
                const step: Step | null = key === 'reminder_1_days_before' ? 'reminder_1' : key === 'reminder_3_days_after' ? 'reminder_3' : null
                if (step && remindersOff.has(step)) {
                  return (
                    <div key={key} className="k1-set__row">
                      <span className="k1-set__label"><strong>{t.prod.steps[step]}</strong></span>
                      <span className="k1-prod-number k1-prod-number--read"><strong>{p.off}</strong></span>
                    </div>
                  )
                }
                return (
                  <label key={key} className="k1-set__row">
                    <span className="k1-set__label"><strong>{p.timing[key]}</strong></span>
                    <span className="k1-prod-number">
                      <input className="k1-input" type="number" min={0} max={60} inputMode="numeric" value={plan.timing[key]} onChange={(event) => setTiming(key, event.target.value)} />
                      <span>{p.dayUnit}</span>
                    </span>
                  </label>
                )
              })}
              <label className="k1-set__row">
                <span className="k1-set__label"><strong>{p.dailyCap}</strong></span>
                <span className="k1-prod-number">
                  <input className="k1-input" type="number" min={0} max={1000} inputMode="numeric" value={plan.daily_cap} aria-invalid={!capValid} onChange={(event) => setPlan((current) => current && { ...current, daily_cap: Math.max(0, Math.round(Number(event.target.value) || 0)) })} />
                  <span>{p.perDay}</span>
                </span>
              </label>

              {data.daily_total_cap !== undefined && (
                <div className="k1-set__row">
                  <span className="k1-set__label">
                    <strong>{p.totalCap}</strong>
                    <small>{p.totalCapHint}</small>
                  </span>
                  <span className="k1-prod-number k1-prod-number--read"><strong>{fmtNum(data.daily_total_cap)}</strong><span>{p.perDay}</span></span>
                </div>
              )}

              <div className="k1-set__row k1-set__row--stack">
                <span className="k1-set__label"><strong>{p.hours}</strong></span>
                <div className="k1-prod-days" role="group" aria-label={p.hours}>
                  {WEEKDAYS.map((day) => (
                    <button key={day} type="button" className={`k1-prod-day${plan.sending_hours.days.includes(day) ? ' is-active' : ''}`} aria-pressed={plan.sending_hours.days.includes(day)} onClick={() => toggleDay(day)}>
                      {t.prod.weekdays[day - 1]}
                    </button>
                  ))}
                </div>
                <div className="k1-prod-hours__range">
                  <select className="k1-input" aria-label={p.from} value={plan.sending_hours.from} onChange={(event) => setPlan((current) => current && { ...current, sending_hours: { ...current.sending_hours, from: event.target.value } })}>
                    {timeOptions(TIMES.slice(0, 48), plan.sending_hours.from).map((time) => <option key={time} value={time}>{time}</option>)}
                  </select>
                  <span>–</span>
                  <select className="k1-input" aria-label={p.to} value={plan.sending_hours.to} onChange={(event) => setPlan((current) => current && { ...current, sending_hours: { ...current.sending_hours, to: event.target.value } })}>
                    {timeOptions(TIMES.slice(1), plan.sending_hours.to).map((time) => <option key={time} value={time}>{time}</option>)}
                  </select>
                  <span className="k1-hint">{p.finnishTime}</span>
                </div>
                {!hoursValid && <p className="k1-field__error">{p.hoursInvalid}</p>}
              </div>
            </fieldset>
          </Section>

        </>
      )}

      <Dialog open={Boolean(confirmCopy)} title={confirmCopy?.title ?? ''} onClose={() => setConfirm(null)} width={460}>
        <p className="k1-dialog__text">{confirmCopy?.body}</p>
        <footer className="k1-dialog__foot">
          <button type="button" className="k1-btn k1-btn--outline" onClick={() => setConfirm(null)}>{t.common.cancel}</button>
          <button type="button" className="k1-btn k1-btn--danger" onClick={onConfirm}>{confirmCopy?.action}</button>
        </footer>
      </Dialog>
    </div>
  )
}

function Section({ title, description, aside, footer, children }: { title: string; description?: string; aside?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  return (
    <section className="k1-set">
      <header className="k1-set__head">
        <div>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        {aside}
      </header>
      <div className="k1-set__body">{children}</div>
      {footer && <footer className="k1-set__foot">{footer}</footer>}
    </section>
  )
}

function SwitchRow({ label, hint, checked, disabled, pending, onChange }: { label: string; hint: string; checked: boolean; disabled: boolean; pending: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="k1-set__row">
      <span className="k1-set__label">
        <strong>{label}{pending && <Spinner size={12} />}</strong>
        <small>{hint}</small>
      </span>
      <Switch checked={checked} disabled={disabled} label={label} onChange={onChange} />
    </div>
  )
}
