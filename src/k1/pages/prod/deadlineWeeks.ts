// Reads value.by_deadline from the home feed. Missing fields hide the figure instead of breaking the Measure page.
export type WeekPoint = { key: string; rate: number }
export type DeadlineWeeks = { weeks: WeekPoint[]; messaged: number | null; holdout: number | null }

type Loose = Record<string, unknown>
const isObject = (value: unknown): value is Loose => typeof value === 'object' && value !== null
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

export function deadlineWeeks(byDeadline: unknown): DeadlineWeeks | null {
  if (!isObject(byDeadline)) return null
  const weeks: WeekPoint[] = []
  for (const raw of Array.isArray(byDeadline.by_week) ? byDeadline.by_week : []) {
    if (!isObject(raw) || typeof raw.week_start !== 'string') continue
    const rate = isObject(raw.running) ? num(raw.running.rate) : null
    if (rate !== null) weeks.push({ key: raw.week_start, rate })
  }
  weeks.sort((a, b) => a.key.localeCompare(b.key))
  return {
    weeks,
    messaged: num(byDeadline.rate),
    holdout: isObject(byDeadline.holdout) ? num(byDeadline.holdout.rate) : null,
  }
}
