import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { clerkEnabled } from '../auth/session'
import { messagesIn, withMessages, type Draft } from '../data/agentConfig'
import { shortStation } from '../data/fixtures'
import { CRITERIA, CRITERION_MAX, HookError, scoreOpeners, type HookAnalysis } from '../data/hooklabApi'
import { detectLanguage, fillTemplate, LANGUAGES, type Lang } from '../data/language'
import { compose, neighbours, recipeKey, seeds, type Recipe } from '../data/openerBank'
import type { PlaygroundStore } from '../data/usePlayground'
import { go } from '../routes'
import { useCopy, type Copy } from '../i18n'
import { Select, Spinner } from '../ui/controls'
import { Check } from '../ui/icons'
import { LanguageTabs } from './OpenerField'
import { UnderlineTabs } from './SplitView'

const PLAYGROUND_TAB_KEY = 'k1-playground-tab'

type Candidate = { key: string; recipe: Recipe | null; template: string; analysis: HookAnalysis }
type Round = { cycle: number; tried: number; best: number }
type Run = { status: 'idle' | 'running' | 'done' | 'error'; cycle: number; candidates: Candidate[]; rounds: Round[]; chosen: string | null; error: string | null }
type Notify = (toast: { title: string; body: string; tone?: 'success' | 'error' }) => void

const CODES: Lang[] = LANGUAGES.map((language) => language.code)
const BATCH = 30
const blank = (): Run => ({ status: 'idle', cycle: 0, candidates: [], rounds: [], chosen: null, error: null })
const blankRuns = () => Object.fromEntries(CODES.map((code) => [code, blank()])) as Record<Lang, Run>

const usable = (candidate: Candidate) => !candidate.analysis.discarded && candidate.analysis.hard_fails.length === 0
// Best score first; when two tie the shorter message wins.
const rank = (items: Candidate[]) => [...items].sort((a, b) => Number(usable(b)) - Number(usable(a)) || b.analysis.total - a.analysis.total || a.analysis.words - b.analysis.words)

function errorText(error: unknown, t: Copy) {
  const code = error instanceof HookError ? error.code : 'network_failed'
  return t.openers.reasons[code] ?? code
}

type Lead = NonNullable<PlaygroundStore['lead']>

async function search(
  lang: Lang, lead: Lead, cycles: number, keep: number, signal: AbortSignal,
  publish: (run: Run) => void,
) {
  const seen = new Map<string, Candidate>()
  const rounds: Round[] = []
  const score = async (recipes: Recipe[]) => {
    const fresh: Recipe[] = []
    const keys = new Set<string>()
    for (const recipe of recipes) {
      const key = recipeKey(recipe)
      if (seen.has(key) || keys.has(key)) continue
      keys.add(key)
      fresh.push(recipe)
    }
    const templates = fresh.map((recipe) => compose(lang, recipe))
    const analyses = await scoreOpeners(lang, templates.map((template) => fillTemplate(template, lead, lang)), signal)
    fresh.forEach((recipe, index) => {
      const key = recipeKey(recipe)
      seen.set(key, { key, recipe, template: templates[index], analysis: analyses[index] })
    })
    return fresh.length
  }
  const snapshot = (cycle: number, status: Run['status']): Run => {
    const ranked = rank([...seen.values()])
    return { status, cycle, candidates: ranked, rounds: [...rounds], chosen: ranked[0]?.key ?? null, error: null }
  }
  const record = (cycle: number, tried: number) => {
    const best = rank([...seen.values()])[0]?.analysis.total ?? 0
    rounds.push({ cycle, tried, best })
  }

  record(0, await score(seeds(lang)))
  publish(snapshot(0, 'running'))
  for (let cycle = 1; cycle <= cycles; cycle++) {
    const parents = rank([...seen.values()]).filter(usable).slice(0, keep)
    const lists = parents.map((parent) => neighbours(lang, parent.recipe!).filter((recipe) => !seen.has(recipeKey(recipe))))
    const pool: Recipe[] = []
    // Round robin so every kept opener gets a share of the changes tried.
    for (let index = 0; pool.length < BATCH && lists.some((list) => index < list.length); index++) {
      for (const list of lists) if (index < list.length && pool.length < BATCH) pool.push(list[index])
    }
    if (!pool.length) break
    record(cycle, await score(pool))
    publish(snapshot(cycle, cycle === cycles ? 'done' : 'running'))
  }
  publish(snapshot(rounds.length - 1, 'done'))
}

export function OpenersPage({ store, compact, notify }: { store: PlaygroundStore; compact: boolean; notify: Notify }) {
  const t = useCopy()
  const { draft, lead } = store
  const leadLang = detectLanguage(lead?.language)
  const [view, setView] = useState<Lang>(leadLang)
  useEffect(() => { setView(leadLang) }, [leadLang, lead?.id])
  const [cycles, setCycles] = useState('4')
  const [keep, setKeep] = useState('2')
  const [runs, setRuns] = useState<Record<Lang, Run>>(blankRuns)
  const [current, setCurrent] = useState<Partial<Record<Lang, Candidate | null>>>({})
  const [picked, setPicked] = useState<Partial<Record<Lang, string>>>({})
  const [mobileTab, setMobileTab] = useState<'settings' | 'preview'>('settings')
  const abortRef = useRef<AbortController | null>(null)
  useEffect(() => () => abortRef.current?.abort(), [])

  const running = CODES.some((code) => runs[code].status === 'running')
  const patchRun = useCallback((code: Lang, run: Run) => setRuns((all) => ({ ...all, [code]: run })), [])

  // The openers saved in the draft are scored too, so every new version is judged against what exists.
  const openersKey = draft ? CODES.map((code) => messagesIn(draft, code).opener).join('\u0001') : ''
  useEffect(() => {
    if (!draft || !lead) return
    const controller = new AbortController()
    CODES.forEach((code) => {
      const template = messagesIn(draft, code).opener.trim()
      if (!template) { setCurrent((all) => ({ ...all, [code]: null })); return }
      scoreOpeners(code, [fillTemplate(template, lead, code)], controller.signal)
        .then(([analysis]) => setCurrent((all) => ({ ...all, [code]: { key: 'current', recipe: null, template, analysis } })))
        .catch(() => undefined)
    })
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openersKey, lead?.id])

  const generate = async () => {
    if (!lead || running) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setPicked({})
    setRuns(Object.fromEntries(CODES.map((code) => [code, { ...blank(), status: 'running' as const }])) as Record<Lang, Run>)
    await Promise.all(CODES.map((code) =>
      search(code, lead, Number(cycles), Number(keep), controller.signal, (run) => patchRun(code, run))
        .catch((error: unknown) => {
          if (controller.signal.aborted) return
          patchRun(code, { ...blank(), status: 'error', error: errorText(error, t) })
        })))
  }

  const chosenFor = (code: Lang): Candidate | null => {
    const run = runs[code]
    const key = picked[code] ?? run.chosen
    if (key === 'current') return current[code] ?? null
    return run.candidates.find((candidate) => candidate.key === key) ?? current[code] ?? null
  }

  const ready = CODES.filter((code) => {
    const chosen = chosenFor(code)
    return chosen?.recipe && runs[code].status !== 'running'
  })

  const discard = () => { abortRef.current?.abort(); setRuns(blankRuns()); setPicked({}) }

  const apply = () => {
    if (!draft) return
    let next: Draft = draft
    for (const code of ready) {
      const chosen = chosenFor(code)
      if (chosen) next = { ...next, ...withMessages(next, code, { opener: chosen.template }) }
    }
    store.edit(next)
    try { sessionStorage.setItem(PLAYGROUND_TAB_KEY, 'opener') } catch { /* the tab choice is a convenience only */ }
    notify({ tone: 'success', title: t.openers.appliedTitle, body: t.openers.appliedBody })
    go({ page: 'playground' })
  }

  const settings = (
    <Settings
      store={store}
      cycles={cycles} keep={keep} onCycles={setCycles} onKeep={setKeep}
      runs={runs} running={running} ready={ready.length}
      onGenerate={() => { void generate(); setMobileTab('preview') }}
      onApply={apply} onDiscard={discard}
      loading={!draft || !lead}
    />
  )
  const preview = (
    <Preview
      store={store} view={view} onView={setView}
      run={runs[view]} current={current[view] ?? null}
      chosen={chosenFor(view)} onPick={(key) => setPicked((all) => ({ ...all, [view]: key }))}
      onRetry={() => void generate()}
    />
  )

  if (compact) {
    return (
      <div className="k1-playground k1-playground--compact">
        <div className="k1-mobilebar"><h1 className="k1-page-title">{t.openers.title}</h1></div>
        <UnderlineTabs<'settings' | 'preview'>
          label={t.openers.title}
          value={mobileTab}
          onChange={setMobileTab}
          options={[{ value: 'settings', label: t.openers.generateHeading }, { value: 'preview', label: t.playground.preview }]}
        />
        {mobileTab === 'preview'
          ? <div className="k1-canvas">{preview}</div>
          : <div className="k1-inspector k1-inspector--sheet">{settings}</div>}
      </div>
    )
  }

  return (
    <div className="k1-playground">
      <aside className="k1-inspector">{settings}</aside>
      <div className="k1-canvas">{preview}</div>
    </div>
  )
}

function Settings({ store, cycles, keep, onCycles, onKeep, runs, running, ready, onGenerate, onApply, onDiscard, loading }: {
  store: PlaygroundStore
  cycles: string
  keep: string
  onCycles: (value: string) => void
  onKeep: (value: string) => void
  runs: Record<Lang, Run>
  running: boolean
  ready: number
  onGenerate: () => void
  onApply: () => void
  onDiscard: () => void
  loading: boolean
}) {
  const t = useCopy()
  const ids = { lead: useId(), cycles: useId(), keep: useId() }
  const started = CODES.some((code) => runs[code].status !== 'idle')
  const total = Number(cycles)
  const counts = (n: number) => Array.from({ length: n }, (_, index) => ({ value: String(index + 1), label: String(index + 1) }))

  return (
    <div className="k1-inspector__inner">
      <h1 className="k1-page-title">{t.openers.title}</h1>
      <div className="k1-inspector__panel">
        <section className="k1-inspector__section">
          <div className="k1-openers__status">
            <span className="k1-openers__dot" aria-hidden="true" />
            <div>
              <strong>{t.openers.statusTitle}</strong>
              <p>{clerkEnabled ? t.openers.statusBody : `${t.openers.statusBody} ${t.openers.sample}.`}</p>
            </div>
          </div>
        </section>

        <section className="k1-inspector__section">
          <h2 className="k1-section-title">{t.openers.previewLead}</h2>
          <Select
            id={ids.lead}
            label={t.openers.previewLead}
            optionClassName="k1-listbox__option--lead"
            value={store.lead?.id ?? null}
            placeholder={t.tester.chooseLead}
            search={{ placeholder: t.tester.searchLeads, emptyText: t.tester.noMatchingLeads }}
            options={store.leads.map((lead) => ({
              value: lead.id,
              label: `${lead.plateNumber} · ${shortStation(lead.stationName) || t.tester.noStation}`,
              badge: t.opener.languages[detectLanguage(lead.language)],
              keywords: `${lead.plateNumber} ${lead.language ?? ''}`,
              group: lead.sample ? t.tester.sampleLeads : t.tester.uploadedLeads,
            }))}
            onChange={(id) => store.setLeadId(id)}
          />
        </section>

        <section className="k1-inspector__section">
          <h2 className="k1-section-title">{t.openers.generateHeading}</h2>
          <p className="k1-hint">{t.openers.generateBody}</p>
          <div className="k1-openers__pair">
            <div className="k1-field">
              <label htmlFor={ids.cycles}>{t.openers.cycles}</label>
              <Select id={ids.cycles} value={cycles} placeholder={cycles} options={counts(8)} onChange={onCycles} />
            </div>
            <div className="k1-field">
              <label htmlFor={ids.keep}>{t.openers.keep}</label>
              <Select id={ids.keep} value={keep} placeholder={keep} options={counts(5)} onChange={onKeep} />
            </div>
          </div>
          <button type="button" className="k1-btn k1-btn--primary k1-openers__go" onClick={onGenerate} disabled={loading || running}>
            {running ? <><Spinner />{t.openers.working}</> : started ? t.openers.generateAgain : t.openers.generate}
          </button>
          {started && (
            <ul className="k1-openers__progress" aria-live="polite">
              {LANGUAGES.map((language) => {
                const run = runs[language.code]
                const state = run.status === 'running'
                  ? t.openers.progress(Math.min(run.cycle + 1, total), total)
                  : run.status === 'done' ? t.openers.done : run.status === 'error' ? t.openers.retry : t.openers.waiting
                return (
                  <li key={language.code}>
                    <span>{t.opener.languages[language.code]}</span>
                    <span className={run.status === 'error' ? 'is-error' : undefined}>{state}</span>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        {started && (
          <section className="k1-inspector__section">
            <h2 className="k1-section-title">{t.openers.historyHeading}</h2>
            {LANGUAGES.map((language) => {
              const run = runs[language.code]
              if (!run.rounds.length) return null
              return (
                <details key={language.code} className="k1-openers__history">
                  <summary>{t.opener.languages[language.code]}<b>{run.rounds[run.rounds.length - 1].best}</b></summary>
                  <ol>
                    {run.rounds.map((round) => (
                      <li key={round.cycle}>{round.cycle === 0 ? t.openers.seedRow(round.tried, round.best) : t.openers.cycleRow(round.cycle, round.tried, round.best)}</li>
                    ))}
                  </ol>
                </details>
              )
            })}
          </section>
        )}

        <section className="k1-inspector__section">
          <h2 className="k1-section-title">{t.openers.howHeading}</h2>
          <ol className="k1-openers__how">
            {t.openers.howSteps.map((step) => <li key={step}>{step}</li>)}
          </ol>
          <p className="k1-hint">{t.openers.howNote}</p>
        </section>
      </div>

      <div className="k1-unsaved">
        <p>{ready ? t.openers.applyHint(ready) : t.openers.nothingToApply}</p>
        <div className="k1-unsaved__actions">
          <button type="button" className="k1-btn k1-btn--outline" onClick={onDiscard} disabled={!started}>{t.openers.discard}</button>
          <button type="button" className="k1-btn k1-btn--primary" onClick={onApply} disabled={!ready}>{t.openers.apply}</button>
        </div>
      </div>
    </div>
  )
}

function Preview({ store, view, onView, run, current, chosen, onPick, onRetry }: {
  store: PlaygroundStore
  view: Lang
  onView: (lang: Lang) => void
  run: Run
  current: Candidate | null
  chosen: Candidate | null
  onPick: (key: string) => void
  onRetry: () => void
}) {
  const t = useCopy()
  const lead = store.lead
  const fill = (template: string) => (lead ? fillTemplate(template, lead, view) : template)
  const others = useMemo(() => {
    const list = run.candidates.slice(0, 6)
    if (current && !list.some((item) => fill(item.template) === fill(current.template))) list.push(current)
    return list.filter((item) => item.key !== chosen?.key)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.candidates, current, chosen?.key, lead?.id, view])
  const bestKey = run.candidates[0]?.key
  const waiting = run.status === 'running' && !run.candidates.length

  return (
    <div className="k1-tester k1-openers__card">
      <header className="k1-tester__head">
        <span className="k1-tester__avatar"><img src="/brand/k1-katsastus.jpg" alt="" width={26} height={26} /></span>
        <h2>K1 Katsastus</h2>
        {run.status === 'running' && <span className="k1-openers__busy"><Spinner />{t.openers.scoring}</span>}
      </header>
      <div className="k1-openers__langbar"><LanguageTabs value={view} onChange={onView} /></div>
      <div className="k1-tester__thread">
        {run.status === 'error' && (
          <div className="k1-tester__error" role="alert">
            <span>{t.openers.failed(run.error ?? '')}</span>
            <button type="button" className="k1-link" onClick={onRetry}>{t.openers.retry}</button>
          </div>
        )}
        {waiting && <div className="k1-openers__wait" role="status"><Spinner size={18} /></div>}
        {!waiting && !chosen && run.status !== 'error' && <p className="k1-hint k1-openers__empty">{t.openers.emptyLanguage}</p>}
        {chosen && (
          <>
            <h3 className="k1-openers__heading">
              {t.openers.chosenHeading}
              {chosen.key === 'current' ? <span className="k1-tag">{t.openers.current}</span> : chosen.key === bestKey && <span className="k1-tag k1-tag--pink">{t.openers.best}</span>}
            </h3>
            <div className="k1-msg">
              <div className="k1-msg__part"><div className="k1-msg__bubble">{fill(chosen.template)}</div></div>
            </div>
            <ScoreCard analysis={chosen.analysis} />
          </>
        )}
        {others.length > 0 && (
          <>
            <h3 className="k1-openers__heading">{t.openers.otherHeading}</h3>
            <ul className="k1-openers__list">
              {others.map((item) => (
                <li key={item.key}>
                  <button type="button" className={`k1-openers__option${usable(item) ? '' : ' is-blocked'}`} onClick={() => onPick(item.key)}>
                    <b>{item.analysis.total}</b>
                    <span>{fill(item.template)}</span>
                    {item.key === 'current' && <span className="k1-tag">{t.openers.current}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <p className="k1-tester__powered">{t.openers.poweredBy}</p>
    </div>
  )
}

function ScoreCard({ analysis }: { analysis: HookAnalysis }) {
  const t = useCopy()
  const blocked = analysis.hard_fails.length > 0 || analysis.discarded
  return (
    <div className="k1-openers__score">
      <div className="k1-openers__total">
        <strong>{analysis.total}</strong>
        <span>{t.openers.scoreOf}</span>
        <span className={`k1-openers__verdict${blocked ? ' is-blocked' : ''}`}>
          {blocked ? t.openers.blocked : <><Check size={13} />{t.openers.canSend}</>}
        </span>
      </div>
      {blocked && <p className="k1-openers__fail">{t.openers.blockedReason(analysis.hard_fails.join(', '))}</p>}
      <details className="k1-openers__more">
        <summary>{t.openers.breakdown}</summary>
        <ul className="k1-openers__criteria">
          {CRITERIA.map((criterion) => (
            <li key={criterion}>
              <span>{t.openers.criteria[criterion]}</span>
              <span className="k1-openers__bar"><i style={{ width: `${Math.min(100, (analysis.scores[criterion] / CRITERION_MAX[criterion]) * 100)}%` }} /></span>
              <b>{analysis.scores[criterion]}</b>
            </li>
          ))}
        </ul>
        <p className="k1-hint">{t.openers.criteriaNote}</p>
      </details>
    </div>
  )
}
