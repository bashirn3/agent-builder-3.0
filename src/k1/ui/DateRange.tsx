import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from './icons'
import { Popover } from './overlay'
import { Select } from './controls'
import { locale, useCopy } from '../i18n'

const pad = (value: number) => String(value).padStart(2, '0')
export const isoDay = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
const fromIso = (value: string) => {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}
const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)

type Preset = '7' | '14' | '30' | 'custom'

function Month({ year, month, from, to, hover, today, onPick, onHover, future, maxDays }: {
  year: number
  month: number
  from: string | null
  to: string | null
  hover: string | null
  today: string
  onPick: (day: string) => void
  onHover: (day: string | null) => void
  future?: boolean
  maxDays?: number
}) {
  const t = useCopy()
  const first = new Date(year, month, 1)
  const days = new Date(year, month + 1, 0).getDate()
  const cells: Array<string | null> = [...Array(first.getDay()).fill(null), ...Array.from({ length: days }, (_, index) => isoDay(new Date(year, month, index + 1)))]
  const cap = maxDays && from && !to ? isoDay(addDays(fromIso(from), maxDays - 1)) : null
  const reach = hover && cap && hover > cap ? cap : hover
  const end = to ?? (from && reach && reach > from ? reach : null)
  return (
    <div className="k1-cal__month">
      <div className="k1-cal__grid" role="grid" aria-label={first.toLocaleDateString(locale(), { month: 'long', year: 'numeric' })}>
        {t.common.weekdays.map((day) => <span key={day} className="k1-cal__dow" aria-hidden="true">{day}</span>)}
        {cells.map((day, index) => {
          if (!day) return <span key={`blank-${index}`} />
          const limit = maxDays && from && !to ? isoDay(addDays(fromIso(from), maxDays - 1)) : null
          const floor = maxDays && from && !to ? isoDay(addDays(fromIso(from), -(maxDays - 1))) : null
          const blocked = future ? Boolean(limit && floor && (day > limit || day < floor)) : day > today
          const edge = day === from || day === end
          const inRange = Boolean(from && end && day > from && day < end)
          return (
            <button
              key={day}
              type="button"
              className={`k1-cal__day${edge ? ' is-edge' : ''}${inRange ? ' is-range' : ''}${blocked && limit ? ' is-beyond' : ''}`}
              disabled={blocked}
              aria-pressed={edge}
              aria-label={fromIso(day).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
              onClick={() => onPick(day)}
              onPointerEnter={() => { if (!blocked) onHover(day) }}
              onFocus={() => { if (!blocked) onHover(day) }}
            >
              {Number(day.slice(8))}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function DateRangeField({ id, from, to, onChange, today = isoDay(new Date()), leading, ariaLabel, future = false, maxDays, format, className }: {
  id?: string
  future?: boolean
  maxDays?: number
  leading?: ReactNode
  ariaLabel?: string
  from: string | null
  to: string | null
  onChange: (range: { from: string | null; to: string | null }) => void
  today?: string
  format?: (day: string) => string
  className?: string
}) {
  const t = useCopy()
  const [open, setOpen] = useState(false)
  const [preset, setPreset] = useState<Preset | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const anchor = useRef<HTMLButtonElement>(null)
  const shownEnd = !future && to && to <= today ? to : today
  const base = future ? addDays(fromIso(from ?? today), 31) : fromIso(shownEnd)
  const [view, setView] = useState({ year: base.getFullYear(), month: base.getMonth() })
  const left = new Date(view.year, view.month - 1, 1)
  const right = new Date(view.year, view.month, 1)

  const pick = (day: string) => {
    setPreset('custom')
    if (!from || (from && to)) onChange({ from: day, to: null })
    else {
      onChange(day < from ? { from: day, to: from } : { from, to: day })
      setOpen(false)
    }
  }

  const applyPreset = (value: Preset) => {
    setPreset(value)
    if (value === 'custom') return
    const days = Number(value)
    setOpen(false)
    if (future) {
      const start = fromIso(today)
      onChange({ from: today, to: isoDay(addDays(start, days - 1)) })
      const end = addDays(start, days - 1)
      setView({ year: end.getFullYear(), month: end.getMonth() })
      return
    }
    const end = fromIso(today)
    onChange({ from: isoDay(addDays(end, -(days - 1))), to: today })
    setView({ year: end.getFullYear(), month: end.getMonth() })
  }

  const shift = (delta: number) => setView(({ year, month }) => {
    const next = new Date(year, month + delta, 1)
    return { year: next.getFullYear(), month: next.getMonth() }
  })

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    if (!target.classList.contains('k1-cal__day')) return
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    const delta = moves[event.key]
    if (!delta) return
    event.preventDefault()
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('.k1-cal__day')]
    const index = buttons.indexOf(target as HTMLButtonElement)
    buttons[index + delta]?.focus()
  }

  const shown = (day: string) => format ? format(day) : day
  const label = from ? `${shown(from)} – ${to ? shown(to) : '…'}` : null
  return (
    <>
      <button ref={anchor} id={id} type="button" className={className ?? 'k1-select'} aria-haspopup="dialog" aria-expanded={open} aria-label={ariaLabel} onClick={() => setOpen((next) => !next)}>
        {leading}
        <span className={label ? 'k1-select__value' : 'k1-select__placeholder'}>{label ?? t.common.selectDateRange}</span>
      </button>
      <Popover open={open} anchorRef={anchor} onClose={() => { setOpen(false); setHover(null) }} className="k1-cal" role="dialog" label={t.common.chooseDateRange}>
        <div className="k1-cal__preset">
          <Select<Preset>
            label={t.common.dateRangePreset}
            value={preset}
            placeholder={t.common.selectDateRange}
            options={[
              { value: '7', label: future ? t.common.next(7) : t.common.last(7) },
              { value: '14', label: future ? t.common.next(14) : t.common.last(14) },
              { value: '30', label: future ? t.common.next(30) : t.common.last(30) },
              { value: 'custom', label: t.common.customRange },
            ]}
            onChange={applyPreset}
          />
        </div>
        <div className="k1-cal__months" onKeyDown={onKey} onPointerLeave={() => setHover(null)}>
          <div className="k1-cal__nav">
            <button type="button" className="k1-icon-btn k1-icon-btn--boxed k1-icon-btn--xs" aria-label={t.common.previousMonth} onClick={() => shift(-1)}><ChevronLeft size={14} strokeWidth={1.75} /></button>
            <span>{left.toLocaleDateString(locale(), { month: 'long', year: 'numeric' })}</span>
            <span>{right.toLocaleDateString(locale(), { month: 'long', year: 'numeric' })}</span>
            <button type="button" className="k1-icon-btn k1-icon-btn--boxed k1-icon-btn--xs" aria-label={t.common.nextMonth} disabled={!future && isoDay(right) >= today.slice(0, 8) + '01'} onClick={() => shift(1)}><ChevronRight size={14} strokeWidth={1.75} /></button>
          </div>
          <Month year={left.getFullYear()} month={left.getMonth()} from={from} to={to} hover={hover} today={today} onPick={pick} onHover={setHover} future={future} maxDays={maxDays} />
          <Month year={right.getFullYear()} month={right.getMonth()} from={from} to={to} hover={hover} today={today} onPick={pick} onHover={setHover} future={future} maxDays={maxDays} />
        </div>
        {maxDays && <p className="k1-cal__note">{t.common.maxDays(maxDays)}</p>}
      </Popover>
    </>
  )
}
