import { clerkEnabled } from '../auth/session'
import { readSessionToken } from './builderApi'
import { PROD_API } from './prodApi'

// Hook Lab scores first messages with fixed rules (no model) and rewrites them in cycles.
// The browser only talks to the K1 workflow, which checks the Clerk session and holds the Hook Lab key.

export type HookProfile = 'recruitment' | 'reactivation' | 'generic'
export type HookChannel = 'whatsapp' | 'sms' | 'linkedin' | 'email' | 'other'
export type HookContext = { sender?: string; company?: string; role?: string; channel?: HookChannel; language?: string; facts?: string[] }

export const CRITERIA = ['accuracy', 'naturalness', 'reply', 'personalisation', 'cta', 'concision', 'privacy'] as const
export type Criterion = (typeof CRITERIA)[number]
export type Scores = Record<Criterion, number>

export type HookAnalysis = {
  text: string
  profile: HookProfile
  language: string
  words: number
  questions: number
  scores: Scores
  total: number
  hard_fails: string[]
  discarded: boolean
  notes: string[]
  family: string
}

export type IterateResult = {
  source: HookAnalysis
  iterations: number
  valid: number
  rejected: number
  top: HookAnalysis[]
  candidates?: HookAnalysis[]
}

export type CycleRecord = { cycle: number; parents: string[]; tried: number; valid: number; rejected: number; top: HookAnalysis[] }
export type JobStatus = 'queued' | 'running' | 'done' | 'error'

export type CycleJob = {
  id: string
  createdAt: string
  updatedAt: string
  status: JobStatus
  error?: string
  situation: string
  profile: HookProfile
  text: string
  context?: HookContext
  improvements: number
  keep: number
  cycles: number
  currentCycle: number
  source: HookAnalysis
  elites: HookAnalysis[]
  history: CycleRecord[]
  hooks: HookAnalysis[]
}

export type JobSummary = {
  id: string
  status: JobStatus
  situation: string
  profile: HookProfile
  createdAt: string
  updatedAt: string
  currentCycle: number
  cycles: number
  improvements: number
  keep: number
  bestTotal: number | null
  preview: string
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

type Base = { text: string; profile: HookProfile; context: HookContext }
type Call =
  | ({ action: 'analyze' } & Base)
  | ({ action: 'iterate'; iterations?: number; top?: number } & Base)
  | ({ action: 'create_job'; situation: string; improvements: number; keep: number; cycles: number } & Base)
  | { action: 'list_jobs'; profile?: HookProfile; situation?: string }
  | { action: 'get_job'; id: string }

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

export const analyzeHook = (input: Base, signal?: AbortSignal) => call<HookAnalysis>({ action: 'analyze', ...input }, signal)
export const iterateHook = (input: Base & { iterations?: number; top?: number }, signal?: AbortSignal) => call<IterateResult>({ action: 'iterate', ...input }, signal)
export const createJob = (input: Base & { situation: string; improvements: number; keep: number; cycles: number }, signal?: AbortSignal) => call<CycleJob>({ action: 'create_job', ...input }, signal)
export const listJobs = (signal?: AbortSignal) => call<{ jobs: JobSummary[] }>({ action: 'list_jobs' }, signal).then((result) => result.jobs ?? [])
export const getJob = (id: string, signal?: AbortSignal) => call<CycleJob>({ action: 'get_job', id }, signal)

// ---------- Preview (no sign-in configured): a small stand-in so the page can be tried offline ----------

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const PREVIEW_JOBS: CycleJob[] = []

function previewAnalysis(text: string, profile: HookProfile): HookAnalysis {
  const words = text.trim().split(/\s+/).filter(Boolean).length
  const questions = (text.match(/\?/g) ?? []).length
  const concision = words <= 18 ? 5 : words <= 28 ? 3 : 1
  const cta = questions ? 10 : 4
  const scores: Scores = { accuracy: 25, naturalness: Math.max(8, 20 - Math.floor(words / 8)), reply: questions ? 17 : 9, personalisation: /\b(Hei|Hi)\b/.test(text) ? 12 : 6, cta, concision, privacy: 5 }
  const total = Object.values(scores).reduce((sum, value) => sum + value, 0)
  const hard = profile === 'recruitment' && /https?:\/\//.test(text) ? ['links are blocked in recruitment openers'] : []
  return { text, profile, language: /[äö]|\bhei\b/i.test(text) ? 'fi' : 'en', words, questions, scores, total, hard_fails: hard, discarded: hard.length > 0, notes: [], family: 'COMPANY_LED' }
}

function previewVariants(text: string, profile: HookProfile, count: number) {
  const sentences = text.split(/(?<=[.?!])\s+/).filter(Boolean)
  const pool = new Set<string>([text])
  if (sentences.length > 2) pool.add(sentences.slice(0, 1).concat(sentences.slice(-1)).join(' '))
  if (sentences.length > 1) pool.add(sentences.slice(-2).join(' '))
  if (sentences.length > 1) pool.add(sentences.slice(0, -1).join(' ') + ' Voitko vastata lyhyesti?')
  pool.add(sentences[sentences.length - 1] ?? text)
  return [...pool].map((line) => previewAnalysis(line, profile)).sort((a, b) => b.total - a.total).slice(0, Math.max(count, 1))
}

async function preview(body: Call): Promise<unknown> {
  await sleep(350)
  if (body.action === 'analyze') return previewAnalysis(body.text, body.profile)
  if (body.action === 'iterate') {
    const top = previewVariants(body.text, body.profile, body.top ?? 3)
    return { source: previewAnalysis(body.text, body.profile), iterations: body.iterations ?? 30, valid: top.length, rejected: 0, top }
  }
  if (body.action === 'create_job') {
    const source = previewAnalysis(body.text, body.profile)
    let parents = [body.text]
    const history: CycleRecord[] = []
    for (let cycle = 1; cycle <= body.cycles; cycle++) {
      const pool = new Map<string, HookAnalysis>()
      parents.forEach((parent) => previewVariants(parent, body.profile, 6).forEach((item) => pool.set(item.text, item)))
      const top = [...pool.values()].sort((a, b) => b.total - a.total).slice(0, body.keep)
      history.push({ cycle, parents, tried: pool.size, valid: pool.size, rejected: 0, top })
      parents = top.map((item) => item.text)
    }
    const hooks = [...new Map(history.flatMap((item) => item.top).map((item) => [item.text, item])).values()].sort((a, b) => b.total - a.total)
    const now = new Date().toISOString()
    const job: CycleJob = { id: `preview${PREVIEW_JOBS.length + 1}`, createdAt: now, updatedAt: now, status: 'done', situation: body.situation, profile: body.profile, text: body.text, context: body.context, improvements: body.improvements, keep: body.keep, cycles: body.cycles, currentCycle: body.cycles, source, elites: history[history.length - 1]?.top ?? [], history, hooks }
    PREVIEW_JOBS.unshift(job)
    return job
  }
  if (body.action === 'list_jobs') {
    return { jobs: PREVIEW_JOBS.map((job): JobSummary => ({ id: job.id, status: job.status, situation: job.situation, profile: job.profile, createdAt: job.createdAt, updatedAt: job.updatedAt, currentCycle: job.currentCycle, cycles: job.cycles, improvements: job.improvements, keep: job.keep, bestTotal: job.hooks[0]?.total ?? null, preview: job.hooks[0]?.text ?? job.text })) }
  }
  const found = PREVIEW_JOBS.find((job) => job.id === body.id)
  if (!found) throw new HookError('not_found', 404)
  return found
}
