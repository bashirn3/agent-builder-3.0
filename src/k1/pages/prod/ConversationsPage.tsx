import { useState } from 'react'
import { isSample, prodApi, type ConversationDetail, type ConversationFilter } from '../../data/prodApi'
import { useSession } from '../../auth/session'
import { useCopy } from '../../i18n'
import { go, hashQuery, href } from '../../routes'
import { Menu, Spinner } from '../../ui/controls'
import { Check, Link2, Search, SlidersHorizontal, X } from '../../ui/icons'
import { ThreadSkeleton } from '../../ui/skeletons'
import { DetailPane, Facts, ListSkeleton, MobileSwap, relativeTime, SampleBadge } from '../SplitView'
import { outreachReply, stagingParts, whatsappRuns } from '../../data/stagingView'
import { WaGlyph } from '../../ui/WaGlyph'
import { canSeeCoverage, DeliveryTag, EmptyState, PreviewNote, ErrorState, fmtClock, fmtDay, fmtNum, fmtTime, RefreshButton, StatusTag, stepLabel, useDebounced, useProdData } from './shared'

const FILTERS: ConversationFilter[] = ['all', 'open', 'no_answer', 'booked', 'left_list', 'left_quiet', 'stopped', 'closed', 'refused_gone', 'refused_elsewhere', 'refused_not_now', 'refused_data_removal']
const PAGE = 50
type PageCursor = { cursor: string | null; gone: string | null; notTheirs: string | null }
const FIRST_PAGE: PageCursor = { cursor: null, gone: null, notTheirs: null }

const readFilter = (): ConversationFilter => {
  const raw = hashQuery().get('filter')
  const value = raw === 'needs_reply' ? 'open' : raw === 'refused_not_theirs' ? 'refused_gone' : raw
  return FILTERS.includes(value as ConversationFilter) ? value as ConversationFilter : 'all'
}

export function ConversationsPage({ id, compact, notify }: {
  id: string | null
  compact: boolean
  notify: (toast: { title: string; body: string; tone?: 'success' | 'error' }) => void
}) {
  const t = useCopy()
  const p = t.prod.conversations
  const session = useSession()
  const showLeft = canSeeCoverage(session.user?.email)
  const [filter, setFilter] = useState<ConversationFilter>(readFilter)
  const [query, setQuery] = useState('')
  const search = useDebounced(query.trim())
  const [cursors, setCursors] = useState<PageCursor[]>([FIRST_PAGE])
  const [page, setPage] = useState(0)
  const [tab, setTab] = useState<'chat' | 'details'>('chat')
  const current = cursors[page] ?? FIRST_PAGE

  const list = useProdData(async (signal) => {
    if (filter !== 'refused_gone') return prodApi.conversations({ filter, search, cursor: current.cursor, limit: PAGE }, signal)
    const [gone, notTheirs] = await Promise.all([
      prodApi.conversations({ filter: 'refused_gone', search, cursor: current.gone, limit: PAGE }, signal),
      prodApi.conversations({ filter: 'refused_not_theirs', search, cursor: current.notTheirs, limit: PAGE }, signal),
    ])
    const seen = new Set<string>()
    const merged = [...gone.items, ...notTheirs.items]
      .filter((item) => { if (seen.has(item.id)) return false; seen.add(item.id); return true })
      .sort((a, b) => (b.last_message_at ?? '').localeCompare(a.last_message_at ?? ''))
      .slice(0, PAGE)
    const next = gone.next_cursor || notTheirs.next_cursor
      ? JSON.stringify({ g: gone.next_cursor ?? null, n: notTheirs.next_cursor ?? null })
      : null
    return { ...gone, items: merged, next_cursor: next }
  }, [filter, search, current.cursor, current.gone, current.notTheirs], true)
  const detail = useProdData((signal) => id ? prodApi.conversation(id, signal) : Promise.resolve(null), [id], true)

  const resetPage = () => { setCursors([FIRST_PAGE]); setPage(0) }
  const pickFilter = (next: ConversationFilter) => {
    setFilter(next)
    resetPage()
  }
  const goPrev = () => setPage((value) => Math.max(0, value - 1))
  const goNext = () => {
    const next = list.data?.next_cursor
    if (!next) return
    let entry: PageCursor = { cursor: next, gone: null, notTheirs: null }
    if (filter === 'refused_gone') {
      try {
        const parsed = JSON.parse(next) as { g?: string | null; n?: string | null }
        entry = { cursor: null, gone: parsed.g ?? null, notTheirs: parsed.n ?? null }
      } catch {
        entry = { cursor: null, gone: next, notTheirs: null }
      }
    }
    setCursors((entries) => [...entries.slice(0, page + 1), entry])
    setPage((value) => value + 1)
  }

  const items = list.data?.items ?? []
  const totalCount = !search && list.data
    ? (filter === 'refused_gone' ? (list.data.counts.refused_gone ?? 0) + (list.data.counts.refused_not_theirs ?? 0) : list.data.counts[filter])
    : undefined
  const from = page * PAGE + 1
  const to = page * PAGE + items.length
  const listPane = (
    <section className="k1-list" aria-label={p.title}>
      <header className="k1-list__head">
        <h1 className="k1-page-title">{p.title}</h1>
        {isSample('conversations') && <SampleBadge />}
        <div className="k1-list__actions">
          <Menu
            label={p.filterLabel}
            align="end"
            // The data removal filter appears once the feed counts it.
            items={FILTERS.filter((value) => value !== 'refused_data_removal' || list.data?.counts.refused_data_removal !== undefined).map((value) => ({
              label: p.filters[value],
              hint: list.data ? fmtNum(value === 'refused_gone' ? (list.data.counts.refused_gone ?? 0) + (list.data.counts.refused_not_theirs ?? 0) : (list.data.counts[value] ?? 0)) : undefined,
              heading: value === 'refused_gone' ? p.refusalHeading : undefined,
              icon: <span className="k1-menu__check">{filter === value && <Check size={14} />}</span>,
              onSelect: () => pickFilter(value),
            }))}
            trigger={(props) => (
              <button {...props} type="button" className="k1-icon-btn k1-icon-btn--boxed k1-icon-btn--lg k1-prod-filter-btn" aria-label={p.filter}>
                <SlidersHorizontal size={16} />
                {filter !== 'all' && <span className="k1-prod-filter-btn__badge">1</span>}
              </button>
            )}
          />
          <RefreshButton onClick={list.reload} busy={list.refreshing} />
        </div>
      </header>
      {isSample('conversations') && <div className="k1-prod-list-note"><PreviewNote /></div>}
      <label className="k1-list-search k1-prod-search">
        {list.refreshing ? <Spinner size={14} /> : <Search size={14} />}
        <input className="k1-input" value={query} placeholder={p.search} aria-label={p.search} onChange={(event) => { setQuery(event.target.value); resetPage() }} />
      </label>
      {filter !== 'all' && (
        <div className="k1-chips"><div className="k1-chips__row">
          <span className="k1-chip">
            {p.filters[filter]}{list.data ? ` · ${fmtNum(filter === 'refused_gone' ? (list.data.counts.refused_gone ?? 0) + (list.data.counts.refused_not_theirs ?? 0) : (list.data.counts[filter] ?? 0))}` : ''}
            <button type="button" aria-label={`${p.clearAll}: ${p.filters[filter]}`} onClick={() => pickFilter('all')}><X size={14} /></button>
          </span>
          <button type="button" className="k1-link k1-link--danger" onClick={() => pickFilter('all')}>{p.clearAll}</button>
        </div></div>
      )}
      {list.loading ? <ListSkeleton /> : list.error && !list.data ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : items.length ? (
        <ul className="k1-list__items k1-prod-list">
          {items.map((item) => (
            <li key={item.id}>
              <a href={href({ page: 'liveChats', id: item.id })} className={`k1-card${item.id === id ? ' is-selected' : ''}`} aria-current={item.id === id ? 'true' : undefined} onClick={() => setTab('chat')}>
                <span className="k1-card__row">
                  <strong>{item.name}</strong>
                  <time dateTime={item.last_message_at} title={fmtTime(item.last_message_at)}>{relativeTime(item.last_message_at)}</time>
                </span>
                <span className="k1-card__sub">{[item.plate, item.station].filter(Boolean).join(' · ')}</span>
                <span className="k1-card__tags">
                  <StatusTag status={item.status} />
                  {item.status === 'closed' && item.reason_group && (
                    <span className="k1-vtag is-muted">{t.prod.reasonGroups[item.reason_group] ?? item.reason_group}</span>
                  )}
                  <span className="k1-vtag is-muted">{item.language.toUpperCase()}</span>
                </span>
              </a>
            </li>
          ))}
          {(page > 0 || list.data?.next_cursor) && (
            <li className="k1-prod-pager">
              <button type="button" className="k1-btn k1-btn--outline k1-btn--sm" onClick={goPrev} disabled={page === 0 || list.refreshing}>{t.prod.prevPage}</button>
              <span className="k1-prod-pager__info">{t.prod.pageRange(fmtNum(from), fmtNum(to), totalCount != null ? fmtNum(totalCount) : undefined)}</span>
              <button type="button" className="k1-btn k1-btn--outline k1-btn--sm" onClick={goNext} disabled={!list.data?.next_cursor || list.refreshing}>{t.prod.nextPage}</button>
            </li>
          )}
        </ul>
      ) : (
        <EmptyState title={search || filter !== 'all' ? p.noMatch : p.none} body={search || filter !== 'all' ? undefined : p.noneBody} />
      )}
    </section>
  )

  const shown = detail.data && detail.data.conversation.id === id ? detail.data : null
  const detailPane = !id ? (
    <div className="k1-detail k1-detail--empty"><p>{p.select}</p></div>
  ) : detail.error && !shown ? (
    <div className="k1-detail k1-detail--empty"><ErrorState error={detail.error} onRetry={detail.reload} /></div>
  ) : !shown ? (
    <ThreadSkeleton label={p.loadingChat} />
  ) : (
    <DetailPane
      paneKey={shown.conversation.id}
      title={shown.customer.name}
      tabs={[{ value: 'chat', label: p.chat }, { value: 'details', label: p.details }]}
      tab={tab}
      onTab={setTab}
      backLabel={p.title}
      onBack={compact ? () => go({ page: 'liveChats', id: null }) : undefined}
      menu={[{
        label: t.common.copyLink,
        icon: <Link2 size={14} strokeWidth={1.75} />,
        onSelect: () => {
          void navigator.clipboard?.writeText(window.location.href)
            .then(() => notify({ title: t.common.linkCopied, body: p.linkCopied }))
            .catch(() => notify({ tone: 'error', title: t.common.copyFailed, body: t.common.clipboardBlocked }))
        },
      }]}
    >
      {tab === 'chat' ? <Chat detail={shown} showLeft={showLeft} /> : <Details detail={shown} />}
    </DetailPane>
  )

  return compact
    ? <div className="k1-split k1-split--compact"><MobileSwap showDetail={Boolean(id)} list={listPane} detail={detailPane} /></div>
    : <div className="k1-split">{listPane}{detailPane}</div>
}

function Chat({ detail, showLeft }: { detail: ConversationDetail; showLeft: boolean }) {
  const t = useCopy()
  const p = t.prod.conversations
  return (
    <div className="k1-thread k1-prod-thread">
      <p className="k1-thread__version">
        <StatusTag status={detail.conversation.status} />
        {detail.conversation.status === 'closed' && detail.conversation.reason_group && (
          <span className="k1-vtag is-muted">{t.prod.reasonGroups[detail.conversation.reason_group] ?? detail.conversation.reason_group}</span>
        )}
        <span>{detail.customer.plate} · {detail.customer.station}</span>
        <span>{t.prod.zone}</span>
      </p>
      {detail.messages.length === 0 && <p className="k1-hint">{p.noMessages}</p>}
      {detail.messages.map((message, index) => {
        const outreach = message.from === 'bot' && (Boolean(message.step) || message.kind === 'reminder')
        const replies = message.buttons?.length ? message.buttons : outreach ? [outreachReply(detail.customer.language)] : []
        const parts = stagingParts({ role: message.from === 'customer' ? 'user' : 'agent', text: message.text })
        return (
          <div key={`${message.at}-${index}`} className={message.from === 'customer' ? 'k1-msg k1-msg--user' : 'k1-msg'}>
            {(message.step || message.kind === 'reminder') && <span className="k1-prod-thread__kind">{message.step ? stepLabel(message.step) : p.reminderSent}</span>}
            {replies.length ? (
              <div className="k1-msg__wa">
                <p className="k1-msg__bubble">{whatsappRuns(message.text).map((run, runIndex) => run.bold ? <strong key={runIndex}>{run.value}</strong> : run.value)}</p>
                <div className="k1-msg__actions">
                  {replies.map((label) => <span key={label} className="k1-msg__chip k1-msg__chip--static"><WaGlyph kind="reply" />{label}</span>)}
                </div>
              </div>
            ) : parts.map((part, partIndex) => (
              <div key={partIndex} className="k1-msg__part">
                {part.text ? <p className="k1-msg__bubble">{whatsappRuns(part.text).map((run, runIndex) => run.bold ? <strong key={runIndex}>{run.value}</strong> : run.value)}</p> : null}
                {part.link ? <a className="k1-msg__box" href={part.link.url} target="_blank" rel="noreferrer">{part.link.label}</a> : null}
                {part.replies.length > 0 && (
                  <div className="k1-msg__chips">
                    {part.replies.map((label) => <span key={label} className="k1-msg__box">{label}</span>)}
                  </div>
                )}
              </div>
            ))}
            <time className="k1-prod-thread__time" dateTime={message.at}>{fmtClock(message.at)} · {fmtDay(message.at.slice(0, 10))}</time>
          </div>
        )
      })}
      {showLeft && detail.left && <p className="k1-prod-thread__left"><span className="k1-vtag">{p.leftLater(detail.left.later)}</span></p>}
    </div>
  )
}

function Details({ detail }: { detail: ConversationDetail }) {
  const t = useCopy()
  const p = t.prod.conversations
  const { customer, conversation } = detail
  return (
    <div className="k1-prod-details">
      <Facts heading={p.customer} rows={[
        [p.name, customer.name],
        [p.phone, customer.phone],
        [p.plate, customer.plate],
        [p.station, customer.station],
        [t.common.language, customer.language.toUpperCase()],
        [p.deadline, fmtDay(customer.deadline, true)],
      ]} />
      <Facts heading={p.conversation} rows={[
        [p.status, <StatusTag status={conversation.status} />],
        [p.outcome, conversation.outcome ? t.prod.outcomes[conversation.outcome as keyof typeof t.prod.outcomes] ?? conversation.outcome : '—'],
        [p.reason, conversation.reason_group ? (t.prod.reasonGroups[conversation.reason_group] ?? conversation.reason_group) : conversation.reason ? (t.prod.reasonNames[conversation.reason] ?? conversation.reason) : '—'],
        [p.botBuild, <code>{conversation.bot_build}</code>],
      ]} />
      <Facts heading={p.reminders} rows={detail.reminders.length
        ? detail.reminders.map((reminder) => [stepLabel(reminder.step), <span className="k1-prod-inline">{fmtTime(reminder.sent_at)} <DeliveryTag delivery={reminder.delivery} /></span>])
        : [[p.reminders, '—']]} />
      {detail.bookings.length ? detail.bookings.map((booking) => (
        <Facts key={booking.booking_number} heading={p.booking(booking.booking_number)} rows={[
          [p.station, booking.station],
          [p.time, fmtTime(booking.time)],
          [p.price, `${booking.price_eur} €${booking.green ? ` · ${p.green}` : ''}`],
          [p.status, t.prod.bookingStatus[booking.status as keyof typeof t.prod.bookingStatus] ?? booking.status],
        ]} />
      )) : <Facts heading={p.bookings} rows={[[p.bookings, p.noBooking]]} />}
    </div>
  )
}
