import { useCallback, useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { apiCall, formatError, getSession, registerReloginHandler } from '@/api/client'
import type { BootData, SessionInfo } from '@/api/types'
import { AppHeader } from '@/components/layout/AppHeader'
import { PageSkeleton } from '@/components/ui/Adaptive'
import { Toaster } from '@/components/ui/toast'
import { LoginView } from '@/features/auth/LoginView'
import { TodoView } from '@/features/todo/TodoView'
import { FormsView } from '@/features/forms/FormsView'
import { FormDetailView } from '@/features/forms/FormDetailView'
import { RecordView, type RecordQueryTarget } from '@/features/record/RecordView'
import { ReviewView } from '@/features/review/ReviewView'
import { OverviewView } from '@/features/overview/OverviewView'
import { AdminView } from '@/features/admin/AdminView'

function readHash(): string {
  return decodeURIComponent(window.location.hash.replace(/^#/, '')) || 'todo'
}

export default function App() {
  const qc = useQueryClient()
  const [session, setSessionState] = useState<SessionInfo | null>(() => getSession())
  const [reloginResolver, setReloginResolver] = useState<((s: SessionInfo) => void) | null>(null)
  const [route, setRoute] = useState<string>(readHash)
  const [fromOverview, setFromOverview] = useState(false)
  const [reviewCount, setReviewCount] = useState(0)
  const [offline, setOffline] = useState(() => !navigator.onLine)

  useEffect(() => {
    registerReloginHandler(
      () =>
        new Promise<SessionInfo>((resolve) => {
          // Forced logout: drop the old page address so the login page is shown
          // on its own URL, not overlaid on the form the user was viewing.
          history.replaceState(null, '', window.location.pathname + window.location.search)
          setRoute('todo')
          setReloginResolver(() => resolve)
        }),
    )
  }, [])

  useEffect(() => {
    const onHash = () => setRoute(readHash())
    const onOff = () => setOffline(true)
    const onOn = () => setOffline(false)
    window.addEventListener('hashchange', onHash)
    window.addEventListener('offline', onOff)
    window.addEventListener('online', onOn)
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('offline', onOff)
      window.removeEventListener('online', onOn)
    }
  }, [])

  const navigate = useCallback((hash: string, viaOverview?: boolean) => {
    setFromOverview(!!viaOverview)
    const clean = hash.replace(/^#/, '') || 'todo'
    if (window.location.hash.slice(1) !== clean) {
      window.location.hash = clean
    } else {
      setRoute(clean)
    }
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [])

  const bootQuery = useQuery({
    queryKey: ['boot', session?.token],
    queryFn: () => apiCall<BootData>('boot', true),
    enabled: !!session,
  })

  useEffect(() => {
    if (bootQuery.data) {
      document.body.classList.toggle('roomy', !!bootQuery.data.opts?.roomy)
      if (bootQuery.data.todo?.reviews != null) {
        setReviewCount(bootQuery.data.todo.reviews)
      }
    }
  }, [bootQuery.data])

  // Show the full login page when there is no session, or after a forced logout.
  if (!session || reloginResolver) {
    return (
      <>
        <LoginView
          orgName={bootQuery.data?.org}
          onSuccess={(s) => {
            if (reloginResolver) {
              // Finish the interrupted request with the fresh session; keep cached data.
              reloginResolver(s)
              setReloginResolver(null)
            } else {
              qc.clear()
            }
            setSessionState(s)
          }}
        />
        <Toaster />
      </>
    )
  }

  const parts = route.split('/')
  const head = parts[0] || 'todo'
  const activeTab =
    ({
      todo: 'todo',
      forms: 'forms',
      form: 'forms',
      fill: 'forms',
      rec: 'forms',
      new: 'forms',
      review: 'review',
      overview: 'overview',
      admin: 'admin',
    } as Record<string, string>)[head] || 'todo'

  const boot = bootQuery.data

  function renderMain(b: BootData) {
    if (head === 'forms') return <FormsView boot={b} onNavigate={(h) => navigate(h)} />
    if (head === 'form' && parts[1]) {
      return (
        <FormDetailView
          boot={b}
          formNo={parts[1]}
          fromOverview={fromOverview}
          onNavigate={(h) => navigate(h)}
        />
      )
    }
    if (head === 'fill' || head === 'new' || head === 'rec') {
      const target: RecordQueryTarget =
        head === 'rec'
          ? { id: parts[1] }
          : head === 'new'
            ? { no: parts[1], isNew: true }
            : parts.length >= 4
              ? { no: parts[1], cycle: parts[2], label: parts[3] }
              : { no: parts[1], pa: parts[2] }
      return <RecordView boot={b} target={target} onNavigate={(h) => navigate(h)} />
    }
    if (head === 'review') {
      return (
        <ReviewView
          sub={parts[1]}
          onNavigate={(h) => navigate(h)}
          onReviewCount={setReviewCount}
        />
      )
    }
    if (head === 'overview') {
      return <OverviewView boot={b} onNavigate={(h, ov) => navigate(h, ov)} />
    }
    if (head === 'admin') {
      return (
        <AdminView
          sub={parts[1]}
          today={b.today}
          onNavigate={(h) => navigate(h)}
          onOptsChanged={() => void bootQuery.refetch()}
        />
      )
    }
    return (
      <TodoView
        boot={b}
        initialTodo={b.todo}
        onNavigate={(h) => navigate(h)}
        onReviewCount={setReviewCount}
      />
    )
  }

  return (
    <div className="relative isolate min-h-dvh bg-[var(--bg)] text-[var(--ink)]">
      {boot && (
        <AppHeader
          boot={boot}
          activeTab={activeTab}
          reviewCount={reviewCount}
          offline={offline}
          onNavigate={(h) => navigate(h)}
          onLogout={() => {
            qc.clear()
            setSessionState(null)
          }}
        />
      )}

      <main className="w-full px-[var(--gutter)] pt-4 pb-24 sm:pt-6">
        {bootQuery.isLoading ? (
          <PageSkeleton />
        ) : bootQuery.error || !boot ? (
          <div className="rounded-2xl bg-[var(--coralbg)] p-5 text-[var(--coral)]">
            {formatError(bootQuery.error)}
          </div>
        ) : (
          <div key={head === 'admin' ? 'admin' : head === 'review' ? 'review' : route} className="af-enter">
            {renderMain(boot)}
          </div>
        )}
      </main>

      <Toaster />
    </div>
  )
}
