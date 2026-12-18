// Reads value.by_deadline.by_week from the home feed. Field names are read leniently so a renamed field
// hides a column instead of breaking the Measure page.
export type WeekPoint = { key: string; booked: number; people: number; rate: number; notice: number | null }
export type DeadlineWeeks = {
  weeks: WeekPoint[]
  holdout: { booked: number; people: number; rate: number } | null
  messaged: { booked: number; people: number; rate: number } | null
}

type Loose = Record<string, unknown>
const isObject = (value: unknown): value is Loose => typeof value === 'object' && value !== null
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const first = (row: Loose, keys: string[]) => keys.map((key) => num(row[key])).find((value) => value !== null) ?? null

function share(row: Loose) {
  const booked = first(row, ['booked']) ?? 0
  const people = first(row, ['people', 'total']) ?? 0
  if (people > 0) return { booked, people, rate: booked / people }
  const rate = first(row, ['rate'])
  return rate === null ? null : { booked, people, rate: rate > 1 ? rate / 100 : rate }
}

export function deadlineWeeks(byDeadline: unknown): DeadlineWeeks | null {
  if (!isObject(byDeadline) || !Array.isArray(byDeadline.by_week)) return null
  const weeks: WeekPoint[] = []
  let holdoutBooked = 0
  let holdoutPeople = 0
  for (const raw of byDeadline.by_week) {
    if (!isObject(raw)) continue
    const key = [raw.week_start, raw.week, raw.deadline_week].find((value): value is string => typeof value === 'string')
    const row = share(raw)
    if (!key || !row || row.people <= 0) continue
    const notice = first(raw, ['notice_days', 'typical_notice_days', 'avg_notice_days', 'median_notice_days'])
    weeks.push({ key, ...row, notice })
    const held = isObject(raw.holdout) ? raw.holdout : isObject(raw.hold_out) ? raw.hold_out : null
    if (held) {
      holdoutBooked += first(held, ['booked']) ?? 0
      holdoutPeople += first(held, ['people', 'total']) ?? 0
    }
  }
  if (!weeks.length) return null
  weeks.sort((a, b) => a.key.localeCompare(b.key))
  const direct = [byDeadline.holdout, byDeadline.hold_out].find(isObject)
  const directShare = direct ? share(direct) : null
  const summed = holdoutPeople > 0 ? { booked: holdoutBooked, people: holdoutPeople, rate: holdoutBooked / holdoutPeople } : null
  const booked = weeks.reduce((total, week) => total + week.booked, 0)
  const people = weeks.reduce((total, week) => total + week.people, 0)
  return { weeks, holdout: directShare ?? summed, messaged: people > 0 ? { booked, people, rate: booked / people } : null }
}
