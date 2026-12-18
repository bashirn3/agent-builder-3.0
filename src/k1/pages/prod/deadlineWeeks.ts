// Reads value.by_deadline from the home feed. Field names are read leniently so a renamed field
// hides the chart instead of breaking the Measure page.
export type Share = { booked: number; people: number; rate: number }
export type WeekPoint = Share & { key: string; notice: number | null; passed: boolean }
export type DeadlineWeeks = { weeks: WeekPoint[]; holdout: Share | null; messaged: Share | null }

type Loose = Record<string, unknown>
const isObject = (value: unknown): value is Loose => typeof value === 'object' && value !== null
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

function share(value: unknown): Share | null {
  if (!isObject(value)) return null
  const booked = num(value.booked) ?? 0
  const people = num(value.people)
  if (people !== null && people > 0) return { booked, people, rate: booked / people }
  return null
}

export function deadlineWeeks(byDeadline: unknown): DeadlineWeeks | null {
  if (!isObject(byDeadline) || !Array.isArray(byDeadline.by_week)) return null
  const weeks: WeekPoint[] = []
  for (const raw of byDeadline.by_week) {
    if (!isObject(raw)) continue
    const key = [raw.week_start, raw.week, raw.deadline_week].find((value): value is string => typeof value === 'string')
    const row = share(raw) ?? share(raw.on_time)
    if (!key || !row) continue
    const notice = [raw.median_notice_days, raw.notice_days].map(num).find((value) => value !== null) ?? null
    weeks.push({ key, ...row, notice, passed: raw.deadline_passed !== false })
  }
  if (!weeks.length) return null
  weeks.sort((a, b) => a.key.localeCompare(b.key))
  const holdout = isObject(byDeadline.holdout) ? share(byDeadline.holdout.on_time) : null
  return { weeks, holdout, messaged: share(byDeadline.on_time) }
}
