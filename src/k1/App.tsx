import { MotionConfig } from 'motion/react'
import { useEffect, useState } from 'react'
import { usePlayground } from './data/usePlayground'
import { AuthPage, NoTeamPage, SsoCallbackPage } from './pages/AuthPage'
import { CalendarPage } from './pages/CalendarPage'
import { ComparePage } from './pages/ComparePage'
import { OpenersPage } from './pages/OpenersPage'
import { ConversationsPage } from './pages/prod/ConversationsPage'
import { ControlPage } from './pages/prod/ControlPage'
import { HomePage } from './pages/prod/HomePage'
import { LiveLeadsPage } from './pages/prod/LiveLeadsPage'
import { MeasurePage } from './pages/prod/MeasurePage'
import { OptimisePage } from './pages/prod/OptimisePage'
import { LeadsPage } from './pages/LeadsPage'
import { PlaygroundPage } from './pages/PlaygroundPage'
import { StagingPage } from './pages/StagingPage'
import { TeamPage } from './pages/TeamPage'
import { EMPTY_CHAT_FILTERS, TestChatsPage, type ChatFilters } from './pages/TestChatsPage'
import { useSession } from './auth/session'
import { useCopy } from './i18n'
import { go, landing, useMedia, useRoute } from './routes'
import { Shell } from './shell/Shell'
import { ToastStack, useToasts } from './ui/controls'
import { AppSkeleton } from './ui/skeletons'
import { ErrorBoundary } from './shell/ErrorBoundary'
import { LayerProvider } from './ui/overlay'
import { HelpDemo } from './ui/HelpDemo'

function Workspace({ compact }: { compact: boolean }) {
  const route = useRoute()
  const { toasts, push, dismiss } = useToasts()
  const playground = usePlayground(push)
  const [filters, setFilters] = useState<ChatFilters>(EMPTY_CHAT_FILTERS)

  const t = useCopy()
  const titles: Record<string, string> = { playground: t.nav.playground, compare: t.nav.compare, chats: t.nav.testChats, leads: t.nav.leads, calendar: t.nav.calendar, staging: t.nav.staging, openers: t.nav.openers, home: t.nav.homePage, liveChats: t.nav.conversations, liveLeads: t.nav.leads, optimise: t.nav.optimise, measure: t.nav.measure, control: t.nav.control, team: t.nav.team }
  useEffect(() => {
    document.title = `${titles[route.page] ?? 'A-Katsastus'} · A-Katsastus`
  }, [route.page, t])

  let page = null
  if (route.page === 'playground') page = <PlaygroundPage store={playground} compact={compact} />
  else if (route.page === 'compare') page = <ComparePage store={playground} />
  else if (route.page === 'chats') page = <TestChatsPage id={route.id} compact={compact} config={playground.config} filters={filters} onFilters={setFilters} notify={push} />
  else if (route.page === 'leads') page = <LeadsPage id={route.id} compact={compact} notify={push} onImported={playground.refreshLeads} />
  else if (route.page === 'calendar') page = <CalendarPage notify={push} />
  else if (route.page === 'staging') page = <StagingPage store={playground} notify={push} />
  else if (route.page === 'openers') page = <OpenersPage store={playground} compact={compact} notify={push} />
  else if (route.page === 'home') page = <HomePage />
  else if (route.page === 'liveChats') page = <ConversationsPage id={route.id} compact={compact} notify={push} />
  else if (route.page === 'liveLeads') page = <LiveLeadsPage compact={compact} />
  else if (route.page === 'optimise') page = <OptimisePage notify={push} />
  else if (route.page === 'measure') page = <MeasurePage />
  else if (route.page === 'control') page = <ControlPage notify={push} />
  else if (route.page === 'team') page = <TeamPage notify={push} />

  return (
    <>
      <Shell route={route} compact={compact}>{page}</Shell>
      <HelpDemo />
      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </>
  )
}

export default function App() {
  const t = useCopy()
  const route = useRoute()
  const compact = useMedia('(max-width: 900px)')
  const session = useSession()
  const authed = session.ready && session.signedIn
  const isAuth = route.page === 'signin' || route.page === 'signup'
  const isCallback = route.page === 'sso-callback'

  useEffect(() => {
    if (!session.ready) return
    if (isCallback) {
      if (session.signedIn) go(landing(), true)
      return
    }
    if (!isAuth && !session.signedIn) go({ page: 'signin' }, true)
    if (isAuth && session.signedIn) go(landing(), true)
  }, [isAuth, isCallback, session.ready, session.signedIn])

  return (
    <MotionConfig reducedMotion="user">
      <div className="k1">
        <LayerProvider>
          {isCallback
            ? <SsoCallbackPage />
            : isAuth
              ? <><AuthPage mode={route.page as 'signin' | 'signup'} /><HelpDemo /></>
              : !authed || session.team === 'loading'
                ? <AppSkeleton compact={compact} />
                : session.team === 'none' ? <NoTeamPage /> : <ErrorBoundary><Workspace compact={compact} /></ErrorBoundary>}
        </LayerProvider>
      </div>
    </MotionConfig>
  )
}
