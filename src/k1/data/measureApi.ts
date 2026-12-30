import { ProdError } from './prodApi'

// The Measure tab reads the same report as the K1 sanity check site, so both always show the same figures.
// The report holds aggregates only: no phones, plates or names.
const MEASURE_URL = import.meta.env.VITE_K1_MEASURE_URL || 'https://k1-sanity-check.vercel.app/api/data'

export type Pair = [number, number]
export type Band = '0-7' | '7-14' | '14-21' | '21-30'
export type PastBand = '1-7' | '8-14' | '15-21' | '22-30' | '31-40'

export type OutreachDay = { day: string; delivered: number; reminded: number }

export type MeasureReport = {
  asof: string
  updated_at: string
  ok_sync: boolean
  us: number
  cleaned: number
  already: number
  booked: number
  bookedChat: number
  series?: Array<{ day: string; us: number; cleaned: number; booked: number }>
  outreach_days?: OutreachDay[]
  table: Record<Band, { a: Pair; h: Pair }>
  past: Record<PastBand, { a: Pair; h: Pair }>
}

// The home feed can leave out messages sent today, so each day takes the higher of the two counts.
export function fillOutreach<T extends { day: string; delivered?: number; reminded?: number }>(days: T[], outreach: OutreachDay[]): T[] {
  const byDay = new Map(outreach.map((item) => [item.day, item]))
  return days.map((day) => {
    const found = byDay.get(day.day.slice(0, 10))
    if (!found) return day
    return { ...day, delivered: Math.max(day.delivered ?? 0, found.delivered), reminded: Math.max(day.reminded ?? 0, found.reminded) }
  })
}

const MEASURE_TTL_MS = 60_000
let measureCache: { value: MeasureReport; at: number } | null = null
let measureInflight: Promise<MeasureReport> | null = null

export async function fetchMeasure(signal?: AbortSignal, fresh = false): Promise<MeasureReport> {
  if (!fresh) {
    if (measureCache && Date.now() - measureCache.at < MEASURE_TTL_MS) return measureCache.value
    if (measureInflight) return measureInflight
  }
  const promise = (async () => {
    let response: Response
    try {
      response = await fetch(MEASURE_URL, { signal: fresh ? signal : undefined })
    } catch (error) {
      if (signal?.aborted) throw error
      throw new ProdError('network_failed')
    }
    const data = await response.json().catch(() => null) as (MeasureReport & { ok?: boolean; error?: string }) | null
    if (!response.ok || !data || data.ok === false || !data.table) throw new ProdError(data?.error ?? 'data_unavailable', response.status)
    measureCache = { value: data, at: Date.now() }
    return data
  })().finally(() => {
    if (measureInflight === promise) measureInflight = null
  })
  measureInflight = promise
  return promise
}
