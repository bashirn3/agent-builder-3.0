import { clerkEnabled } from '../auth/session'
import { readSessionToken } from './builderApi'
import { PROD_API } from './prodApi'
import type { Lang } from './language'

// Hook Lab scores a first message with fixed rules (no model). It judges K1 openers here; it never writes them.
// The browser only talks to the K1 workflow, which checks the Clerk session and holds the Hook Lab key.

export const CRITERIA = ['accuracy', 'naturalness', 'reply', 'personalisation', 'cta', 'concision', 'privacy'] as const
export type Criterion = (typeof CRITERIA)[number]
export type Scores = Record<Criterion, number>

// Hook Lab does not publish the maximum of each criterion; these are the ones its scores add up to 100 with.
export const CRITERION_MAX: Scores = { accuracy: 25, naturalness: 20, reply: 20, personalisation: 15, cta: 10, concision: 5, privacy: 5 }

export type HookAnalysis = {
  text: string
  language: string
  words: number
  questions: number
  scores: Scores
  total: number
  hard_fails: string[]
  discarded: boolean
  notes: string[]
}

export class HookError extends Error {
  code: string
  status: number
  constructor(code: string, status = 0) {
    super(code)
    this.code = code
    this.status = status
  }
}

type Call = { action: 'analyze'; language: Lang; text: string } | { action: 'analyze_many'; language: Lang; texts: string[] }

async function call<T>(body: Call, signal?: AbortSignal): Promise<T> {
  if (!clerkEnabled) return preview(body) as Promise<T>
  const url = `${PROD_API}/k1-tools/hooklab`
  // A 401 can mean the one-minute session token expired while waiting, so ask for a new one and try once more.
  for (let attempt = 0; ; attempt++) {
    const token = await readSessionToken(attempt > 0).catch(() => null)
    if (!token) throw new HookError('signin_required', 401)
    let response: Response
    try {
      response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-k1-session': `Bearer ${token}` }, body: JSON.stringify(body), signal })
    } catch (error) {
      if (signal?.aborted) throw error
      throw new HookError('network_failed')
    }
    if (response.status === 401 && attempt === 0) continue
    const data = await response.json().catch(() => null) as ({ ok?: boolean; error?: unknown } & T) | null
    if (!response.ok || !data || data.ok === false) {
      const code = typeof data?.error === 'string' && /^[a-z0-9_.:-]{1,80}$/i.test(data.error) ? data.error : `request_failed:${response.status}`
      throw new HookError(code, response.status)
    }
    return data
  }
}

const CHUNK = 30

// One score per text, in the same order. Texts go in chunks so one request stays well under the proxy's limit.
export async function scoreOpeners(language: Lang, texts: string[], signal?: AbortSignal): Promise<HookAnalysis[]> {
  const out: HookAnalysis[] = []
  for (let index = 0; index < texts.length; index += CHUNK) {
    const chunk = texts.slice(index, index + CHUNK)
    const result = await call<{ results: (HookAnalysis | null)[] }>({ action: 'analyze_many', language, texts: chunk }, signal)
    chunk.forEach((text, position) => {
      const found = result.results?.[position]
      if (!found) throw new HookError('hooklab_incomplete')
      out.push({ ...found, text })
    })
  }
  return out
}

// ---------- Preview (no sign-in configured): a small stand-in so the page can be tried offline ----------

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function previewAnalysis(text: string, language: Lang): HookAnalysis {
  const words = text.trim().split(/\s+/).filter(Boolean).length
  const questions = (text.match(/\?/g) ?? []).length
  const scores: Scores = {
    accuracy: 25,
    naturalness: Math.max(8, 20 - Math.floor(words / 8)),
    reply: questions ? 17 : 9,
    personalisation: /\b(Hei|Hej|Hi)\b/.test(text) ? 12 : 6,
    cta: questions ? 10 : 4,
    concision: words <= 18 ? 5 : words <= 28 ? 3 : 1,
    privacy: 5,
  }
  const hard = language === 'en' && /according to our records/i.test(text) ? ['exposes internal systems'] : []
  const total = hard.length ? 0 : Object.values(scores).reduce((sum, value) => sum + value, 0)
  return { text, language, words, questions, scores, total, hard_fails: hard, discarded: hard.length > 0, notes: [] }
}

async function preview(body: Call): Promise<unknown> {
  await sleep(250)
  if (body.action === 'analyze') return previewAnalysis(body.text, body.language)
  return { results: body.texts.map((text) => previewAnalysis(text, body.language)) }
}
