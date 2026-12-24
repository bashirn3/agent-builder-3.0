import { loadReport } from '../lib/sanity.js'
import { renderError, renderPage } from '../lib/page.js'

export const maxDuration = 30

export async function GET() {
  const headers = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }
  try {
    const token = process.env.SUPABASE_ACCESS_TOKEN
    if (!token) return new Response(renderError(), { status: 500, headers })
    const report = await loadReport(token)
    return new Response(renderPage(report), { headers })
  } catch {
    return new Response(renderError(), { status: 500, headers })
  }
}
