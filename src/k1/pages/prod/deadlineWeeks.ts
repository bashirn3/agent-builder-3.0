// Reads value.by_deadline from the home feed, leaving out people first messaged after their due date (on_time; the late_* fields).
// Missing fields hide the figure instead of breaking the Measure page.
export type WeekPoint = { key: string; rate: number }
export type DeadlineWeeks = { weeks: WeekPoint[]; messaged: number | null; holdout: number | null }

type Loose = Record<string, unknown>
const isObject = (value: unknown): value is Loose => typeof value === 'object' && value !== null
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

export function deadlineWeeks(byDeadline: unknown): DeadlineWeeks | null {
  if (!isObject(byDeadline)) return null
  const messaged = isObject(byDeadline.on_time) ? num(byDeadline.on_time.rate) : null
  const rows = (Array.isArray(byDeadline.by_week) ? byDeadline.by_week : [])
    .flatMap((raw) => isObject(raw) && typeof raw.week_start === 'string' ? [{ key: raw.week_start, booked: num(raw.booked) ?? 0, people: num(raw.people) ?? 0 }] : [])
    .sort((a, b) => a.key.localeCompare(b.key))
  const weeks: WeekPoint[] = []
  let booked = 0
  let people = 0
  for (const row of rows) {
    booked += row.booked
    people += row.people
    if (people > 0) weeks.push({ key: row.key, rate: booked / people })
  }
  // The line ends on the same figure as the Messaged card.
  if (messaged !== null && weeks.length) weeks[weeks.length - 1].rate = messaged
  return {
    weeks,
    messaged,
    holdout: isObject(byDeadline.holdout) ? num(byDeadline.holdout.rate) : null,
  }
}
