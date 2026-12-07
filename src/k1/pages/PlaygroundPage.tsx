import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  ArrowUp, ChevronDown, ChevronRight, FileText, Info, Lock, LockOpen, RefreshCw, RotateCcw, ThumbsDown, ThumbsUp,
} from '../ui/icons'
import { ease } from '../../lib/motion'

const easeInOut = [0.4, 0, 0.2, 1] as const
import type { PlaygroundStore, TestMessage } from '../data/usePlayground'
import { Select, Skeleton, Spinner, Switch } from '../ui/controls'
import { stripPrefix } from '../ui/format'
import { Collapse, Dialog } from '../ui/overlay'
import { UnderlineTabs } from './SplitView'
import { LanguageTabs, OpenerField, ReminderFields } from './OpenerField'
import { detectLanguage, type Lang } from '../data/language'
import { describeError, localized, messagesIn, PRIMARY_LANG, withMessages } from '../data/agentConfig'
import { resetCustomer } from '../data/builderApi'
import { shortStation } from '../data/fixtures'
import { PromptEditor } from './PromptEditor'
import { versionHint } from './versionText'
import { EditorSkeleton } from '../ui/skeletons'
import { copy, locale, useCopy, type Copy } from '../i18n'

function relative(at: number) {
  const t = copy()
  const minutes = Math.round((Date.now() - at) / 60_000)
  if (minutes < 1) return t.common.justNow
  if (minutes < 60) return t.common.minAgo(minutes)
  return new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
}

export function useAutoGrow(ref: React.RefObject<HTMLTextAreaElement | null>, value: string, max = 120) {
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    node.style.height = 'auto'
    node.style.height = `${Math.min(node.scrollHeight, max)}px`
  }, [ref, value, max])
}

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ value: T; label: string }>; onChange: (value: T) => void; label: string }) {
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const list = event.currentTarget
    const index = options.findIndex((option) => option.value === value)
    const next = options[(index + (event.key === 'ArrowRight' ? 1 : -1) + options.length) % options.length]
    onChange(next.value)
    requestAnimationFrame(() => list.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus())
  }
  return (
    <div className="k1-segmented" role="tablist" aria-label={label} onKeyDown={onKey}>
      {options.map((option) => {
        const active = option.value === value
        return (
          <button key={option.value} type="button" role="tab" aria-selected={active} tabIndex={active ? 0 : -1} className={active ? 'is-active' : undefined} onClick={() => onChange(option.value)}>
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

function Accordion({ title, defaultOpen = false, children }: { title: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen)
  const panelId = useId()
  return (
    <div className="k1-accordion">
      <button type="button" className="k1-accordion__trigger" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
        {title}
        <motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ duration: 0.2, ease }} style={{ display: 'inline-flex' }}>
          <ChevronDown size={16} strokeWidth={1.75} />
        </motion.span>
      </button>
      <Collapse open={open} id={panelId}>
        <div className="k1-accordion__panel">{children}</div>
      </Collapse>
    </div>
  )
}

function summarise(text: string, t: Copy) {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean)
  if (!lines.length) return { title: t.playground.noneAdded, meta: t.playground.noneAddedMeta }
  return { title: stripPrefix(lines[0]), meta: t.playground.lines(lines.length) }
}

type PanelTab = 'overview' | 'opener'

// The Openers page sends people back here with the opener tab open, once.
const TAB_KEY = 'k1-playground-tab'
function requestedTab(): PanelTab {
  try { return sessionStorage.getItem(TAB_KEY) === 'opener' ? 'opener' : 'overview' } catch { return 'overview' }
}
function clearRequestedTab() {
  try { sessionStorage.removeItem(TAB_KEY) } catch { /* nothing stored */ }
}

function Inspector({ store, showTitle = true, tab: controlledTab }: { store: PlaygroundStore; showTitle?: boolean; tab?: PanelTab }) {
  const { config, draft, dirty, saving } = store
  const t = useCopy()
  const [ownTab, setTab] = useState<PanelTab>(requestedTab)
  const tab = controlledTab ?? ownTab
  const [expanded, setExpanded] = useState(false)
  const leadLang = detectLanguage(store.lead?.language)
  const [lang, setLang] = useState<Lang>(leadLang)
  useEffect(() => { setLang(leadLang) }, [leadLang, store.lead?.id])
  const [extraOpen, setExtraOpen] = useState(false)
  const ids = {
    master: useId(), expanded: useId(), additional: useId(),
    lockLabel: useId(), lockNote: useId(), instructions: useId(),
  }
  if (!config || !draft) return null
  const versionOptions = config.versions.length
    ? config.versions.map((version) => ({
      value: version.id,
      label: t.playground.version(version.number),
      hint: [version.active && t.playground.active, versionHint(version, t, { chats: false })].filter(Boolean).join(' · '),
      group: version.active ? t.playground.activeConfiguration : t.playground.savedVersions,
    }))
    : [{ value: 'default', label: t.playground.defaultInstructions, group: t.playground.notSavedYet }]
  const extra = summarise(draft.additional, t)
  const editPrompt = (masterPrompt: string) => store.edit({ masterPrompt })

  return (
    <div className="k1-inspector__inner">
      {showTitle && <h1 className="k1-page-title">{t.playground.title}</h1>}
      {!controlledTab && (
        <Segmented<PanelTab>
          label={t.playground.settings}
          value={tab}
          onChange={setTab}
          options={[{ value: 'overview', label: t.playground.overview }, { value: 'opener', label: t.playground.opener }]}
        />
      )}

        <div
          role="tabpanel"
          aria-label={tab === 'overview' ? t.playground.overview : t.playground.opener}
          className="k1-inspector__panel"
        >
          {tab === 'overview' ? (
            <>
              <section className="k1-inspector__section" aria-labelledby={ids.instructions}>
                <h2 className="k1-section-title" id={ids.instructions}>{t.playground.instructions}</h2>
                <div className="k1-inspector__row">
                  <Select
                    label={t.playground.instructionVersion}
                    value={store.versionId ?? 'default'}
                    options={versionOptions}
                    optionClassName="k1-listbox__option--version"
                    placeholder={t.playground.chooseVersion}
                    onChange={(value) => value !== 'default' && store.loadVersion(value)}
                  />
                  <button type="button" className="k1-icon-btn k1-icon-btn--boxed" aria-label={t.playground.resetToSaved} title={t.playground.resetToSavedShort} disabled={!dirty} onClick={store.discard}>
                    <RotateCcw size={15} strokeWidth={1.75} />
                  </button>
                </div>
                {store.opening ? <EditorSkeleton label={t.playground.openingVersion} /> : (
                  <PromptEditor
                    id={ids.master}
                    label={t.playground.basePrompt}
                    value={draft.masterPrompt}
                    onChange={editPrompt}
                    readOnly={draft.locked}
                    describedBy={ids.lockNote}
                    onExpand={() => setExpanded(true)}
                  />
                )}
                <div className="k1-switch-row">
                  <span className="k1-switch-row__label" id={ids.lockLabel}>
                    {draft.locked ? <Lock size={14} strokeWidth={1.75} /> : <LockOpen size={14} strokeWidth={1.75} />}
                    {t.playground.lockBasePrompt}
                  </span>
                  <Switch checked={draft.locked} onChange={(locked) => store.edit({ locked })} labelledBy={ids.lockLabel} describedBy={ids.lockNote} />
                </div>
                <p className="k1-hint" id={ids.lockNote}>
                  {draft.locked ? t.playground.lockedNote : t.playground.unlockedNote}
                </p>
              </section>

              <section className="k1-inspector__section">
                <h2 className="k1-section-title">{t.playground.additional}</h2>
                <button type="button" className="k1-rowcard" aria-haspopup="dialog" onClick={() => setExtraOpen(true)}>
                  <span className="k1-rowcard__icon"><FileText size={15} strokeWidth={1.75} /></span>
                  <span className="k1-rowcard__text">
                    <strong>{extra.title}</strong>
                    <small>{extra.meta}</small>
                  </span>
                  <ChevronRight size={16} strokeWidth={1.75} className="k1-rowcard__chevron" />
                </button>
              </section>
            </>
          ) : (
            <div className="k1-accordions">
              <LanguageTabs value={lang} onChange={setLang} />
              {(() => {
                const primary = lang === PRIMARY_LANG
                const message = messagesIn(draft, lang)
                return (
                  <>
                    <Accordion title={t.playground.content} defaultOpen>
                      <OpenerField value={message.opener} onChange={(opener) => store.edit(withMessages(draft, lang, { opener }))} fallback={!primary} />
                    </Accordion>
                    <Accordion title={t.playground.reminders} defaultOpen>
                      <p className="k1-hint">{primary ? t.playground.remindersHint : t.playground.remindersFallbackHint}</p>
                      <ReminderFields
                        reminders={message.reminders}
                        onChange={(reminders) => store.edit(withMessages(draft, lang, { reminders }))}
                        timing={primary ? undefined : draft.reminders}
                      />
                    </Accordion>
                  </>
                )
              })()}
            </div>
          )}
        </div>

      <AnimatePresence>
        {dirty && (
          <motion.div
            className="k1-unsaved"
            role="region"
            aria-label={t.playground.unsavedChanges}
            initial={{ opacity: 0, y: '100%' }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: '100%' }}
            transition={{ duration: 0.3, ease: easeInOut }}
          >
            <p>{t.playground.unsavedPrompt}</p>
            <div className="k1-unsaved__actions">
              <button type="button" className="k1-btn k1-btn--outline" onClick={store.discard} disabled={saving}>{t.common.discard}</button>
              <button type="button" className="k1-btn k1-btn--primary" onClick={() => void store.save()} disabled={saving} aria-busy={saving}>
                {saving && <Spinner />}{t.common.save}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <Dialog open={expanded} title={t.playground.instructions} width={896} onClose={() => setExpanded(false)}>
        <PromptEditor
          id={ids.expanded}
          label={t.playground.basePrompt}
          size="dialog"
          value={draft.masterPrompt}
          onChange={editPrompt}
          readOnly={draft.locked}
        />
        {draft.locked && <p className="k1-hint k1-dialog__note">{t.playground.lockedDialogNote}</p>}
      </Dialog>

      <Dialog open={extraOpen} title={t.playground.additional} width={560} onClose={() => setExtraOpen(false)}>
        <div className="k1-form-stack">
          <p className="k1-hint">{t.playground.additionalHint}</p>
          <textarea
            id={ids.additional}
            aria-label={t.playground.additional}
            className="k1-textarea"
            rows={8}
            value={draft.additional}
            placeholder={t.playground.additionalPlaceholder}
            onChange={(event) => store.edit({ additional: event.target.value })}
          />
        </div>
        <div className="k1-dialog__foot">
          <button type="button" className="k1-btn k1-btn--primary" onClick={() => setExtraOpen(false)}>{t.common.done}</button>
        </div>
      </Dialog>
    </div>
  )
}

const REMINDER_INDEX: Record<string, number> = { reminder_1: 0, reminder_2: 1, reminder_3: 2 }

export function Bubble({ message, onRate }: { message: TestMessage; onRate: (value: 'up' | 'down') => void }) {
  const t = useCopy()
  const [traceOpen, setTraceOpen] = useState(false)
  const agent = message.role === 'agent'
  const reminder = message.kind && message.kind in REMINDER_INDEX ? t.tester.reminderLabel(REMINDER_INDEX[message.kind]) : null
  if (!message.text?.trim()) return null
  return (
    <motion.div
      className={`k1-msg k1-msg--${message.role}`}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease }}
    >
      <div className="k1-msg__bubble">{message.text}</div>
      {reminder && (
        <div className="k1-msg__meta">
          <span className={`k1-tag${message.kind === 'reminder_3' ? ' k1-tag--pink' : ''}`}>{reminder}</span>
          <span>{relative(message.at)}</span>
        </div>
      )}
      {agent && !message.opener && !reminder && (
        <div className="k1-msg__meta">
          <span>{relative(message.at)}{message.demo ? t.tester.demoReply : ''}</span>
          {Boolean(message.toolCalls?.length) && (
            <button type="button" className="k1-msg__trace-toggle" aria-label={t.tester.toolCalls} aria-expanded={traceOpen} title={t.tester.toolCalls} onClick={() => setTraceOpen((open) => !open)}>
              <Info size={14} />
            </button>
          )}
          <span className="k1-msg__rule" aria-hidden="true" />
          <button type="button" aria-label={t.tester.goodReply} aria-pressed={message.feedback === 'up'} className={message.feedback === 'up' ? 'is-on' : undefined} onClick={() => onRate('up')}>
            <ThumbsUp size={13} strokeWidth={1.75} />
          </button>
          <button type="button" aria-label={t.tester.badReply} aria-pressed={message.feedback === 'down'} className={message.feedback === 'down' ? 'is-on' : undefined} onClick={() => onRate('down')}>
            <ThumbsDown size={13} strokeWidth={1.75} />
          </button>
        </div>
      )}
      {traceOpen && Boolean(message.toolCalls?.length) && (
        <div className="k1-msg__trace" aria-label={t.tester.toolCalls}>
          {message.toolCalls?.map((call, index) => (
            <div className="k1-msg__trace-item" key={`${call.name}-${index}`}>
              <strong>{call.name}</strong>
              {Object.keys(call.params).length ? <dl>{Object.entries(call.params).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl> : <p>{t.tester.noToolParams}</p>}
            </div>
          ))}
        </div>
      )}
    </motion.div>
  )
}

function CustomerReset({ phone, onCleared, spin }: { phone: string | null; onCleared: () => void; spin: number }) {
  const t = useCopy()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const word = t.reset.word
  const matches = !phone || typed.trim().toUpperCase() === word

  const close = () => {
    if (busy) return
    setOpen(false)
    setTyped('')
    setError('')
  }

  const confirm = async () => {
    if (!matches || busy) return
    setBusy(true)
    setError('')
    try {
      if (phone) {
        const result = await resetCustomer(phone)
        if (!result.ok) throw new Error('reset_failed')
      }
      setOpen(false)
      setTyped('')
      onCleared()
    } catch (failure) {
      setError(t.tester.resetFailed(describeError(failure)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className="k1-icon-btn k1-tester__reset" aria-label={t.tester.resetCustomer} title={t.tester.resetCustomer} onClick={() => setOpen(true)}>
        <motion.span animate={{ rotate: spin * 180 }} transition={{ duration: 0.4, ease }} style={{ display: 'inline-flex' }}>
          <RefreshCw size={16} strokeWidth={1.75} />
        </motion.span>
      </button>
      <Dialog open={open} title={phone ? t.tester.resetTitle : t.tester.newConversation} onClose={close} width={480} initialFocus={phone ? inputRef : undefined}>
        <div className="k1-form-stack">
          <p>{phone ? t.tester.resetBody : t.tester.resetLocalBody}</p>
          {phone && <>
            <p className="k1-hint">{phone}</p>
            <div className="k1-field">
              <label htmlFor="k1-customer-reset">{t.reset.typeLabel(word)}</label>
              <input
                ref={inputRef}
                id="k1-customer-reset"
                className="k1-input"
                value={typed}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setTyped(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') void confirm() }}
              />
            </div>
          </>}
          {error && <p className="k1-auth__error" role="alert">{error}</p>}
        </div>
        <footer className="k1-dialog__foot">
          <button type="button" className="k1-btn k1-btn--outline" onClick={close} disabled={busy}>{t.common.cancel}</button>
          <button type="button" className="k1-btn k1-btn--danger" onClick={() => void confirm()} disabled={!matches || busy} aria-busy={busy}>
            {busy && <Spinner />}{phone ? t.tester.resetConfirm : t.tester.resetCustomer}
          </button>
        </footer>
      </Dialog>
    </>
  )
}

function Tester({ store }: { store: PlaygroundStore }) {
  const t = useCopy()
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const [atBottom, setAtBottom] = useState(true)
  const [spin, setSpin] = useState(0)
  useAutoGrow(inputRef, store.composer)

  const scrollToEnd = (smooth = true) => {
    const node = scrollRef.current
    if (node) node.scrollTo({ top: node.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  }

  useEffect(() => {
    if (atBottom) scrollToEnd(false)
  }, [store.messages.length, store.pending])

  const onScroll = () => {
    const node = scrollRef.current
    if (!node) return
    setAtBottom(node.scrollHeight - node.scrollTop - node.clientHeight < 24)
  }

  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      setAtBottom(true)
      void store.send()
    }
  }

  const canSend = store.composer.trim().length > 0 && !store.pending && Boolean(store.draft)
  const reminders = (store.draft ? (store.lead ? localized(store.draft, store.lead).reminders : store.draft.reminders) : [])
    .map((reminder, index) => ({ index, days: reminder.days, text: reminder.text }))
    .filter((reminder) => reminder.text.trim())

  return (
    <div className="k1-tester">
      <header className="k1-tester__head">
        <span className="k1-tester__avatar"><img src="/brand/k1-katsastus.jpg" alt="" width={26} height={26} /></span>
        <h2>K1 Katsastus</h2>
        {store.dirty && <span className="k1-badge k1-badge--draft" title={t.tester.draftTitle}>{t.common.draft}</span>}
        <CustomerReset
          key={store.lead?.id ?? 'none'}
          phone={store.lead?.phoneNumber || null}
          spin={spin}
          onCleared={() => { setSpin((turns) => turns + 1); store.resetConversation(); inputRef.current?.focus() }}
        />
      </header>
      <div className="k1-tester__context">
        <span className="k1-tester__context-label">{t.tester.testingAs}</span>
        <div className="k1-tester__lead-row">
          <Select
            label={t.tester.leadPicker}
            className="k1-tester__lead"
            optionClassName="k1-listbox__option--lead"
            value={store.lead?.id ?? null}
            placeholder={t.tester.chooseLead}
            search={{ placeholder: t.tester.searchLeads, emptyText: t.tester.noMatchingLeads }}
            options={store.leads.map((lead) => {
              const language = detectLanguage(lead.language)
              return {
                value: lead.id,
                label: `${lead.plateNumber} · ${shortStation(lead.stationName) || t.tester.noStation}`,
                hint: lead.phoneNumber || undefined,
                badge: t.opener.languages[language],
                keywords: `${lead.plateNumber} ${lead.phoneNumber ?? ''} ${lead.language ?? ''} ${language}`,
                group: lead.sample ? t.tester.sampleLeads : t.tester.uploadedLeads,
              }
            })}
            onChange={(id) => store.setLeadId(id)}
          />
          {store.lead && (() => {
            const wanted = detectLanguage(store.lead.language)
            const used = store.draft ? localized(store.draft, store.lead).lang : wanted
            const status = used === wanted ? t.tester.languageUsed : t.tester.languageFallback(wanted, used)
            return <span className="k1-tag k1-tester__language" title={status} aria-label={`${t.opener.messageLanguage}: ${t.opener.languages[used]}. ${status}`}>{t.opener.languages[used]}</span>
          })()}
        </div>
      </div>
      <div className="k1-tester__thread" ref={scrollRef} onScroll={onScroll} aria-live="polite" aria-label={t.tester.conversation}>
        {store.messages.map((message) => (
          <Bubble key={message.id} message={message} onRate={(value) => store.rate(message.id, value)} />
        ))}
        <AnimatePresence>
          {store.pending && (
            <motion.div
              key="typing"
              className="k1-msg k1-msg--agent"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease }}
            >
              <div className="k1-msg__bubble k1-typing" aria-label={t.tester.replying}><span /><span /><span /></div>
            </motion.div>
          )}
        </AnimatePresence>
        {store.testError && (
          <div className="k1-tester__error" role="alert">
            <span>{store.testError}</span>
            <button type="button" className="k1-link" onClick={store.retry}>{t.common.tryAgain}</button>
          </div>
        )}
      </div>
      <AnimatePresence>
        {!atBottom && (
          <motion.button
            type="button"
            className="k1-tester__jump"
            aria-label={t.tester.jump}
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            transition={{ duration: 0.16, ease }}
            onClick={() => scrollToEnd()}
          >
            <ChevronDown size={16} strokeWidth={1.75} />
          </motion.button>
        )}
      </AnimatePresence>
      {reminders.length > 0 && (
        <div className="k1-tester__skip" role="group" aria-label={t.tester.sendReminderGroup}>
          <span>{t.tester.sendReminder}</span>
          {reminders.map(({ index, days }) => (
            <button
              key={index}
              type="button"
              className={`k1-token${index === 2 ? ' k1-token--pink' : ''}`}
              disabled={store.pending}
              title={days ? t.tester.reminderTiming[index](days) : undefined}
              onClick={() => { setAtBottom(true); store.sendReminder(index) }}
            >
              {t.tester.reminderLabel(index)}
            </button>
          ))}
        </div>
      )}
      <p className="k1-tester__powered">{t.tester.powered}</p>
      <form className="k1-tester__composer" onSubmit={(event) => { event.preventDefault(); setAtBottom(true); void store.send() }}>
        <textarea
          ref={inputRef}
          rows={1}
          value={store.composer}
          placeholder={t.tester.placeholder}
          aria-label={t.tester.messageLabel}
          onChange={(event) => store.setComposer(event.target.value)}
          onKeyDown={onKey}
        />
        <button type="submit" className="k1-send" aria-label={t.tester.sendLabel} disabled={!canSend}>
          <ArrowUp size={16} strokeWidth={2.25} />
        </button>
      </form>
    </div>
  )
}

function TesterSkeleton() {
  const t = useCopy()
  return (
    <div className="k1-tester k1-tester--skeleton" role="status" aria-label={t.tester.loading}>
      <div className="k1-tester__head"><Skeleton width={26} height={26} radius={999} /><Skeleton width={180} height={14} /></div>
      <div className="k1-tester__context"><Skeleton width={80} height={12} /><Skeleton width={170} height={14} /></div>
      <div className="k1-tester__thread">
        <Skeleton width="72%" height={76} radius={20} />
      </div>
      <div className="k1-tester__composer k1-tester__composer--skeleton"><Skeleton width="40%" height={12} /></div>
    </div>
  )
}

function InspectorSkeleton({ showTitle = true }: { showTitle?: boolean }) {
  const t = useCopy()
  return (
    <div className="k1-inspector__inner" role="status" aria-label={t.playground.loadingConfig}>
      {showTitle && <h1 className="k1-page-title">{t.playground.title}</h1>}
      {showTitle && <Skeleton height={36} radius={10} className="k1-skel--tabs" />}
      <div className="k1-inspector__panel">
        <section className="k1-inspector__section">
          <h2 className="k1-section-title">{t.playground.instructions}</h2>
          <div className="k1-inspector__row"><Skeleton height={40} style={{ flex: 1 }} /><Skeleton width={36} height={36} /></div>
          <div className="k1-skel-card k1-skel-card--editor">
            {[92, 78, 86, 64, 90, 70, 82].map((width, index) => <Skeleton key={index} height={12} width={`${width}%`} />)}
          </div>
          <div className="k1-switch-row"><Skeleton width={130} height={12} /><Skeleton width={36} height={20} radius={999} /></div>
          <Skeleton height={10} width="88%" />
          <Skeleton height={10} width="52%" />
        </section>
        <section className="k1-inspector__section">
          <h2 className="k1-section-title">{t.playground.additional}</h2>
          <div className="k1-skel-card k1-skel-card--row"><Skeleton width={30} height={30} /><span className="k1-skel-card__lines"><Skeleton height={12} width="60%" /><Skeleton height={10} width="30%" /></span></div>
        </section>
      </div>
    </div>
  )
}

type MobileTab = PanelTab | 'preview'

export function PlaygroundPage({ store, compact }: { store: PlaygroundStore; compact: boolean }) {
  const t = useCopy()
  const [mobileTab, setMobileTab] = useState<MobileTab>(requestedTab)
  useEffect(clearRequestedTab, [])

  if (store.loadError) {
    return (
      <div className="k1-state">
        <h1 className="k1-page-title">{t.playground.title}</h1>
        <p>{t.playground.loadFailed(store.loadError)}</p>
        <button type="button" className="k1-btn k1-btn--outline" onClick={store.reload}>{t.common.tryAgain}</button>
      </div>
    )
  }
  const loading = !store.config

  if (compact) {
    return (
      <div className="k1-playground k1-playground--compact">
        <div className="k1-mobilebar">
          <h1 className="k1-page-title">{t.playground.title}</h1>
          {store.dirty && <span className="k1-badge k1-badge--draft">{t.playground.unsaved}</span>}
        </div>
        <UnderlineTabs<MobileTab>
          label={t.playground.title}
          value={mobileTab}
          onChange={setMobileTab}
          options={[{ value: 'overview', label: t.playground.overview }, { value: 'opener', label: t.playground.opener }, { value: 'preview', label: t.playground.preview }]}
        />
        {mobileTab === 'preview' ? (
          <div className="k1-canvas">{loading ? <TesterSkeleton /> : <Tester store={store} />}</div>
        ) : (
          <div className="k1-inspector k1-inspector--sheet">
            {loading ? <InspectorSkeleton showTitle={false} /> : <Inspector store={store} showTitle={false} tab={mobileTab} />}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="k1-playground">
      <aside className="k1-inspector">{loading ? <InspectorSkeleton /> : <Inspector store={store} />}</aside>
      <div className="k1-canvas">{loading ? <TesterSkeleton /> : <Tester store={store} />}</div>
    </div>
  )
}
