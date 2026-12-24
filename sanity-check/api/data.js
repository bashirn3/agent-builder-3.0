import { loadReport } from '../lib/sanity.js'

export const maxDuration = 30

// The same figures as the sanity page, as JSON for the K1 dashboard's Measure tab. Aggregates only: no phones, plates or names.
const headers = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'public, s-maxage=30, stale-while-revalidate=120',
  'access-control-allow-origin': 'https://a-katsastus.wasup.co',
  vary: 'Origin',
}

export async function GET() {
  try {
    const token = process.env.SUPABASE_ACCESS_TOKEN
    if (!token) return new Response(JSON.stringify({ ok: false, error: 'not_configured' }), { status: 500, headers })
    const report = await loadReport(token)
    return new Response(JSON.stringify({ ...report, ok_sync: report.ok, ok: true, updated_at: new Date().toISOString() }), { headers })
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'data_unavailable' }), { status: 502, headers })
  }
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: { ...headers, 'access-control-allow-methods': 'GET', 'access-control-max-age': '86400' } })
}
