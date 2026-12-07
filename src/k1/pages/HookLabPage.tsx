import { useCallback, useEffect, useId, useRef, useState } from 'react'
import {
  analyzeHook,
  createJob,
  CRITERIA,
  getJob,
  HookError,
  iterateHook,
  listJobs,
  type CycleJob,
  type HookAnalysis,
  type HookContext,
  type HookProfile,
  type IterateResult,
  type JobSummary,
} from '../data/hooklabApi'
import { locale, useCopy } from '../i18n'
import { Select, Spinner } from '../ui/controls'
import { Copy, Check, RefreshCw } from '../ui/icons'

const PROFILES: HookProfile[] = ['recruitment', 'reactivation', 'generic']

// The scoring card is out of 100; these are the most each part can add.
const CRITERION_MAX: Record<(typeof CRITERIA)[number], number> = { accuracy: 25, naturalness: 20, reply: 20, personalisation: 15, cta: 10, concision: 5, privacy: 5 }

const SAMPLES: Record<'recruitment' | 'customer', { profile: HookProfile; text: string; context: HookContext }> = {
  recruitment: {
    profile: 'recruitment',
    text: 'Hei, tässä Rantix. Kahva Oy hakee työnjohtajaa. Voitko sanoa lyhyesti viimeisimmän työmaan ja oman roolin?',
    context: { sender: 'Rantix', company: 'Kahva Oy', role: 'työnjohtaja' },
  },
  customer: {
    profile: 'reactivation',
    text: 'Hi William, Tyres4U here. You had a couple of tyres from us a while back. How have they been getting on?',
    context: { sender: 'Tyres4U' },
  },
}

type View =
  | { kind: 'score'; result: HookAnalysis }
  | { kind: 'improve'; result: IterateResult }
  | { kind: 'job'; job: CycleJob }

type Busy = 'score' | 'improve' | 'job' | null

function clamp(value: string, min: number, max: number, fallback: number) {
  const number = Math.round(Number(value))
  return Number.isFinite(number) && value.trim() !== '' ? Math.min(max, Math.max(min, number)) : fallback
}

export function HookLabPage() {
  const t = useCopy()
  const h = t.hooks
  const ids = { profile: useId(), text: useId(), sender: useId(), company: useId(), role: useId(), situation: useId(), improvements: useId(), keep: useId(), cycles: useId() }
  const [profile, setProfile] = useState<HookProfile>('reactivation')
  const [text, setText] = useState('')
  const [sender, setSender] = useState('')
  const [company, setCompany] = useState('')
  const [role, setRole] = useState('')
  const [situation, setSituation] = useState('')
  const [improvements, setImprovements] = useState('30')
  const [keep, setKeep] = useState('2')
  const [cycles, setCycles] = useState('7')
  const [view, setView] = useState<View | null>(null)
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState<string | null>(null)
  const [jobs, setJobs] = useState<JobSummary[] | null>(null)
  const [jobsError, setJobsError] = useState(false)
  const resultRef = useRef<HTMLDivElement>(null)

  const context = (): HookContext => {
    const next: HookContext = { channel: 'whatsapp' }
    if (sender.trim()) next.sender = sender.trim()
    if (company.trim()) next.company = company.trim()
    if (role.trim()) next.role = role.trim()
    return next
  }

  const explain = useCallback((failure: unknown) => {
    const code = failure instanceof HookError ? failure.code : 'request_failed'
    if (code === 'signin_required') return t.prod.errors.signin
    if (code === 'team_required') return t.prod.errors.team
    if (code === 'network_failed') return t.prod.errors.network
    return h.errors[code] ?? h.failed(code)
  }, [h, t])

  const loadJobs = useCallback(async () => {
    try {
      setJobs(await listJobs())
      setJobsError(false)
    } catch {
      setJobsError(true)
      setJobs((current) => current ?? [])
    }
  }, [])

  useEffect(() => { void loadJobs() }, [loadJobs])

  // A job that is still queued or running is read again until it finishes.
  const jobId = view?.kind === 'job' ? view.job.id : null
  const jobStatus = view?.kind === 'job' ? view.job.status : null
  useEffect(() => {
    if (!jobId || (jobStatus !== 'queued' && jobStatus !== 'running')) return
    const timer = window.setInterval(() => {
      getJob(jobId).then((job) => {
        setView((current) => (current?.kind === 'job' && current.job.id === job.id ? { kind: 'job', job } : current))
        if (job.status === 'done' || job.status === 'error') void loadJobs()
      }).catch(() => undefined)
    }, 1500)
    return () => window.clearInterval(timer)
  }, [jobId, jobStatus, loadJobs])

  const reveal = () => window.requestAnimationFrame(() => resultRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))

  const run = async (kind: Exclude<Busy, null>) => {
    if (!text.trim()) { setError(h.errors.text_required); return }
    setBusy(kind)
    setError(null)
    const base = { text: text.trim(), profile, context: context() }
    try {
      if (kind === 'score') setView({ kind: 'score', result: await analyzeHook(base) })
      else if (kind === 'improve') setView({ kind: 'improve', result: await iterateHook({ ...base, iterations: 30, top: 3 }) })
      else {
        const job = await createJob({
          ...base,
          situation: situation.trim() || h.profiles[profile],
          improvements: clamp(improvements, 8, 40, 30),
          keep: clamp(keep, 1, 5, 2),
          cycles: clamp(cycles, 1, 12, 7),
        })
        setView({ kind: 'job', job })
        void loadJobs()
      }
      reveal()
    } catch (failure) {
      setError(explain(failure))
    } finally {
      setBusy(null)
    }
  }

  const openJob = async (id: string) => {
    setError(null)
    try {
      const job = await getJob(id)
      setProfile(job.profile)
      setText(job.text)
      setSituation(job.situation)
      setImprovements(String(job.improvements))
      setKeep(String(job.keep))
      setCycles(String(job.cycles))
      setSender(job.context?.sender ?? '')
      setCompany(job.context?.company ?? '')
      setRole(job.context?.role ?? '')
      setView({ kind: 'job', job })
      reveal()
    } catch (failure) {
      setError(explain(failure))
    }
  }

  const sample = (key: keyof typeof SAMPLES) => {
    const item = SAMPLES[key]
    setProfile(item.profile)
    setText(item.text)
    setSender(item.context.sender ?? '')
    setCompany(item.context.company ?? '')
    setRole(item.context.role ?? '')
    setError(null)
  }

  const useLine = (line: string) => {
    setText(line)
    setError(null)
    window.scrollTo?.({ top: 0 })
  }

  const profileOptions = PROFILES.map((value) => ({ value, label: h.profiles[value], hint: h.profileHints[value] }))
  const working = busy !== null

  return (
    <div className="k1-page k1-prod k1-hooks">
      <header className="k1-prod-head">
        <div className="k1-prod-head__text">
          <div className="k1-prod-head__title"><h1 className="k1-page-title">{h.title}</h1></div>
          <p className="k1-prod-head__sub">{h.describe}</p>
        </div>
      </header>
      <div className="k1-hooks__layout">
        <div className="k1-hooks__main">
          <section className="k1-prod-card k1-hooks__form">
            <div className="k1-hooks__row">
              <div className="k1-field k1-hooks__profile">
                <label htmlFor={ids.profile}>{h.profile}</label>
                <Select<HookProfile> id={ids.profile} value={profile} options={profileOptions} placeholder={h.profile} onChange={setProfile} />
              </div>
              <p className="k1-hooks__samples">
                {h.samples}: <button type="button" className="k1-link" onClick={() => sample('recruitment')}>{h.sampleRecruitment}</button>
                {' · '}<button type="button" className="k1-link" onClick={() => sample('customer')}>{h.sampleCustomer}</button>
              </p>
            </div>
            <div className="k1-field">
              <label htmlFor={ids.text}>{h.opener}</label>
              <textarea id={ids.text} className="k1-textarea k1-hooks__text" value={text} placeholder={h.openerPlaceholder} maxLength={1200} onChange={(event) => setText(event.target.value)} />
            </div>
            <div className="k1-hooks__triple" role="group" aria-label={h.details}>
              <div className="k1-field"><label htmlFor={ids.sender}>{h.sender}</label><input id={ids.sender} className="k1-input" value={sender} maxLength={80} onChange={(event) => setSender(event.target.value)} /></div>
              <div className="k1-field"><label htmlFor={ids.company}>{h.company}</label><input id={ids.company} className="k1-input" value={company} maxLength={80} onChange={(event) => setCompany(event.target.value)} /></div>
              <div className="k1-field"><label htmlFor={ids.role}>{h.role}</label><input id={ids.role} className="k1-input" value={role} maxLength={80} onChange={(event) => setRole(event.target.value)} /></div>
            </div>
            <div className="k1-hooks__actions">
              <button type="button" className="k1-btn k1-btn--primary" onClick={() => void run('score')} disabled={working} aria-busy={busy === 'score'}>
                {busy === 'score' && <Spinner />}{h.score}
              </button>
              <button type="button" className="k1-btn k1-btn--outline" onClick={() => void run('improve')} disabled={working} aria-busy={busy === 'improve'}>
                {busy === 'improve' && <Spinner />}{h.improve}
              </button>
            </div>
          </section>

          <section className="k1-prod-card k1-hooks__form">
            <header className="k1-prod-card__head"><h2 className="k1-section-title">{h.recursive}</h2></header>
            <p className="k1-hooks__lede">{h.recursiveBody}</p>
            <div className="k1-field">
              <label htmlFor={ids.situation}>{h.situation}</label>
              <input id={ids.situation} className="k1-input" value={situation} maxLength={120} placeholder={h.situationPlaceholder} onChange={(event) => setSituation(event.target.value)} />
            </div>
            <div className="k1-hooks__triple">
              <div className="k1-field"><label htmlFor={ids.improvements}>{h.improvements}</label><input id={ids.improvements} className="k1-input" type="number" inputMode="numeric" min={8} max={40} value={improvements} onChange={(event) => setImprovements(event.target.value)} /></div>
              <div className="k1-field"><label htmlFor={ids.keep}>{h.keep}</label><input id={ids.keep} className="k1-input" type="number" inputMode="numeric" min={1} max={5} value={keep} onChange={(event) => setKeep(event.target.value)} /></div>
              <div className="k1-field"><label htmlFor={ids.cycles}>{h.cycles}</label><input id={ids.cycles} className="k1-input" type="number" inputMode="numeric" min={1} max={12} value={cycles} onChange={(event) => setCycles(event.target.value)} /></div>
            </div>
            <div className="k1-hooks__actions">
              <button type="button" className="k1-btn k1-btn--primary" onClick={() => void run('job')} disabled={working} aria-busy={busy === 'job'}>
                {busy === 'job' && <Spinner />}{h.run}
              </button>
            </div>
          </section>

          {error && <p className="k1-hooks__error" role="alert">{error}</p>}

          <div ref={resultRef} className="k1-hooks__result" aria-live="polite">
            {!view && !error && <p className="k1-hint">{h.empty}</p>}
            {view?.kind === 'score' && <ScoreCard hook={view.result} title={h.scoreHeading} />}
            {view?.kind === 'improve' && <Improved result={view.result} onUse={useLine} />}
            {view?.kind === 'job' && <JobView job={view.job} onUse={useLine} />}
          </div>
        </div>

        <aside className="k1-hooks__side" aria-label={h.jobs}>
          <section className="k1-prod-card">
            <header className="k1-prod-card__head">
              <h2 className="k1-section-title">{h.jobs}</h2>
              <button type="button" className="k1-icon-btn" aria-label={t.common.refresh} onClick={() => void loadJobs()}><RefreshCw size={15} strokeWidth={1.75} /></button>
            </header>
            {jobs === null ? <p className="k1-hint"><Spinner /></p> : jobsError && !jobs.length ? <p className="k1-hint">{h.jobsFailed}</p> : !jobs.length ? <p className="k1-hint">{h.noJobs}</p> : (
              <ul className="k1-hooks__jobs">
                {jobs.map((job) => (
                  <li key={job.id}>
                    <button type="button" className={`k1-hooks__job${jobId === job.id ? ' is-active' : ''}`} onClick={() => void openJob(job.id)}>
                      <span className="k1-hooks__job-top">
                        <strong>{job.situation || h.profiles[job.profile]}</strong>
                        {job.bestTotal !== null && <span className="k1-hooks__badge">{job.bestTotal}</span>}
                      </span>
                      <span className="k1-hooks__job-line">{job.preview}</span>
                      <span className="k1-hooks__job-meta">{h.jobMeta(job.cycles, h.profiles[job.profile])} · {h.status[job.status]} · {stamp(job.createdAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}

function stamp(iso: string) {
  return new Intl.DateTimeFormat(locale(), { timeZone: 'Europe/Helsinki', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))
}

function ScoreCard({ hook, title, compact }: { hook: HookAnalysis; title?: string; compact?: boolean }) {
  const h = useCopy().hooks
  return (
    <section className={`k1-prod-card k1-hooks__score${hook.discarded ? ' is-blocked' : ''}`}>
      {title && <header className="k1-prod-card__head"><h2 className="k1-section-title">{title}</h2></header>}
      <div className="k1-hooks__total">
        <strong>{hook.total}</strong><span>{h.outOf}</span>
        <span className={`k1-hooks__verdict${hook.discarded ? ' is-blocked' : ''}`}>{hook.discarded ? h.doNotSend : h.usable}</span>
      </div>
      <blockquote className="k1-hooks__quote">{hook.text}</blockquote>
      <ul className="k1-hooks__criteria">
        {CRITERIA.map((key) => (
          <li key={key}>
            <span>{h.criteria[key]}</span>
            <span className="k1-hooks__bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.round((hook.scores[key] / CRITERION_MAX[key]) * 100))}%` }} /></span>
            <b>{hook.scores[key]}</b>
          </li>
        ))}
      </ul>
      {!compact && (
        <p className="k1-hooks__facts">{h.words(hook.words)} · {hook.family.toLowerCase().replace(/_/g, ' ')}</p>
      )}
      {hook.hard_fails.length > 0 && <p className="k1-hooks__fail"><strong>{h.blockedBecause}:</strong> {hook.hard_fails.join(', ')}</p>}
      {hook.notes.length > 0 && <p className="k1-hooks__facts"><strong>{h.notes}:</strong> {hook.notes.join(' · ')}</p>}
    </section>
  )
}

function HookLine({ hook, onUse, rank }: { hook: HookAnalysis; onUse?: (line: string) => void; rank?: number }) {
  const h = useCopy().hooks
  const [copied, setCopied] = useState(false)
  const copy = () => {
    void navigator.clipboard?.writeText(hook.text).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    }).catch(() => undefined)
  }
  return (
    <li className={`k1-hooks__line${hook.discarded ? ' is-blocked' : ''}`}>
      <span className="k1-hooks__badge" title={CRITERIA.map((key) => `${h.criteria[key]} ${hook.scores[key]}`).join(' · ')}>{hook.total}</span>
      <div className="k1-hooks__line-body">
        <p>{hook.text}</p>
        <small>{rank ? `#${rank} · ` : ''}{h.words(hook.words)}{hook.discarded ? ` · ${h.doNotSend}` : ''}</small>
      </div>
      <div className="k1-hooks__line-actions">
        <button type="button" className="k1-btn k1-btn--outline k1-btn--sm" onClick={copy} aria-label={h.copy}>
          {copied ? <Check size={14} /> : <Copy size={14} />}{copied ? h.copied : h.copy}
        </button>
        {onUse && <button type="button" className="k1-btn k1-btn--outline k1-btn--sm" onClick={() => onUse(hook.text)}>{h.useAsOpener}</button>}
      </div>
    </li>
  )
}

function Improved({ result, onUse }: { result: IterateResult; onUse: (line: string) => void }) {
  const h = useCopy().hooks
  const better = result.top.filter((item) => item.text !== result.source.text)
  return (
    <>
      <ScoreCard hook={result.source} title={h.original} />
      <section className="k1-prod-card">
        <header className="k1-prod-card__head">
          <h2 className="k1-section-title">{h.stronger}</h2>
          <span className="k1-hint">{h.strongerHint(result.valid, result.iterations)}</span>
        </header>
        {better.length ? (
          <ul className="k1-hooks__lines">{better.map((item, index) => <HookLine key={item.text} hook={item} rank={index + 1} onUse={onUse} />)}</ul>
        ) : <p className="k1-hint">{h.nothingBetter}</p>}
      </section>
    </>
  )
}

function JobView({ job, onUse }: { job: CycleJob; onUse: (line: string) => void }) {
  const h = useCopy().hooks
  const best = job.hooks[0]?.total ?? job.source.total
  const running = job.status === 'queued' || job.status === 'running'
  const cycleBest = job.history.map((item) => ({ cycle: item.cycle, total: item.top[0]?.total ?? 0 }))
  return (
    <>
      <section className="k1-prod-card">
        <header className="k1-prod-card__head">
          <h2 className="k1-section-title">{job.situation || h.job}</h2>
          <span className="k1-hooks__status">
            {running && <Spinner size={12} />}{running ? h.cycleOf(Math.max(job.currentCycle, 1), job.cycles) : h.status[job.status]}
          </span>
        </header>
        <div className="k1-hooks__summary">
          <div><span>{h.original}</span><strong>{job.source.total}</strong></div>
          <div><span>{h.best}</span><strong>{best}</strong></div>
          <div><span>{h.cycles}</span><strong>{job.currentCycle}/{job.cycles}</strong></div>
        </div>
        {cycleBest.length > 0 && (
          <div className="k1-hooks__spark" role="img" aria-label={`${h.bestByCycle}: ${cycleBest.map((item) => item.total).join(', ')}`}>
            <span className="k1-hint">{h.bestByCycle}</span>
            <div className="k1-hooks__spark-bars">
              {cycleBest.map((item) => (
                <div key={item.cycle} title={`${h.cycle(item.cycle)}: ${item.total}`}>
                  <i style={{ height: `${Math.max(6, item.total)}%` }} />
                  <b>{item.total}</b>
                </div>
              ))}
            </div>
          </div>
        )}
        {job.error && <p className="k1-hooks__error">{job.error}</p>}
      </section>

      <ScoreCard hook={job.source} title={h.original} compact />

      <section className="k1-prod-card">
        <header className="k1-prod-card__head"><h2 className="k1-section-title">{h.allLines}</h2></header>
        <ul className="k1-hooks__lines">{job.hooks.map((item, index) => <HookLine key={item.text} hook={item} rank={index + 1} onUse={onUse} />)}</ul>
      </section>

      <section className="k1-prod-card">
        <header className="k1-prod-card__head"><h2 className="k1-section-title">{h.history}</h2></header>
        <div className="k1-hooks__cycles">
          {job.history.map((item) => (
            <details key={item.cycle} className="k1-hooks__cycle">
              <summary>
                <strong>{h.cycle(item.cycle)}</strong>
                <span>{h.cycleSummary(item.valid, item.tried)}</span>
                <span className="k1-hooks__badge">{item.top[0]?.total ?? '—'}</span>
              </summary>
              <p className="k1-hooks__cycle-label">{h.rewrittenFrom}</p>
              <ul className="k1-hooks__parents">{item.parents.map((parent) => <li key={parent}>{parent}</li>)}</ul>
              <p className="k1-hooks__cycle-label">{h.keptLines}</p>
              <ul className="k1-hooks__lines">{item.top.map((line, index) => <HookLine key={line.text} hook={line} rank={index + 1} />)}</ul>
            </details>
          ))}
        </div>
      </section>
    </>
  )
}
