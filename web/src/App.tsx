import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { apiCall, getSession, registerReloginHandler } from '@/api/client'
import type { BootData, SessionInfo } from '@/api/types'
import { Shell } from '@/components/layout/Shell'
import { Fail, Loading, type NavName } from '@/components/ui/kit'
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

const NAV_OF: Record<string, NavName> = {
  forms: 'forms',
  form: 'forms',
  fill: 'forms',
  rec: 'forms',
  new: 'forms',
  review: 'review',
  overview: 'overview',
  admin: 'admin',
}

/** 這一頁在第幾層：主選單 0、表單說明和管理的分頁 1、填寫和單筆紀錄 2 */
function level(route: string): number {
  const [head, sub] = route.split('/')
  if (head === 'fill' || head === 'new' || head === 'rec') return 2
  return head === 'form' || (head === 'admin' && sub) ? 1 : 0
}

export default function App() {
  const qc = useQueryClient()
  const [session, setSessionState] = useState<SessionInfo | null>(() => getSession())
  const [reloginResolver, setReloginResolver] = useState<((s: SessionInfo) => void) | null>(null)
  const [route, setRoute] = useState<string>(readHash)
  const [reviewCount, setReviewCount] = useState(0)
  const [offline, setOffline] = useState(() => !navigator.onLine)
  /** 在這個網頁裡走過幾頁；有走過才能用瀏覽器的上一頁 */
  const depth = useRef(0)
  /** 往裡面走還是返回，換頁動畫的方向用 */
  const [dir, setDir] = useState<'in' | 'out' | undefined>()
  const shown = useRef(route)
  /** 填寫、單筆紀錄頁是從哪個主選單進來的，選單就停在那裡 */
  const from = useRef<NavName>('home')

  useEffect(() => {
    registerReloginHandler(
      () =>
        new Promise<SessionInfo>((resolve) => {
          setReloginResolver(() => resolve)
        }),
    )
  }, [])

  useEffect(() => {
    const onHash = () => {
      const next = readHash()
      const step = level(next) - level(shown.current)
      shown.current = next
      setDir(step > 0 ? 'in' : step < 0 ? 'out' : undefined)
      setRoute(next)
      window.scrollTo({ top: 0, behavior: 'auto' })
    }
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

  const navigate = useCallback((hash: string) => {
    const clean = hash.replace(/^#/, '') || 'todo'
    if (readHash() !== clean) {
      depth.current++
      window.location.hash = clean
    }
  }, [])

  const goBack = useCallback((fallback: string) => {
    if (depth.current > 0) {
      depth.current--
      window.history.back()
    } else {
      window.location.hash = fallback
    }
  }, [])

  const bootQuery = useQuery({
    queryKey: ['boot', session?.token],
    queryFn: () => apiCall<BootData>('boot', true),
    enabled: !!session,
    // 登入過期、同一個人重新登入時，畫面留在原地，填到一半的內容才不會不見
    placeholderData: (prev) => (prev && prev.who.id === session?.id ? prev : undefined),
  })
  const boot = bootQuery.data

  useEffect(() => {
    if (!boot) return
    document.body.classList.toggle('roomy', !!boot.opts?.roomy)
    if (boot.todo?.reviews != null) setReviewCount(boot.todo.reviews)
  }, [boot])

  if (!session) {
    return (
      <>
        <LoginView
          onSuccess={(s) => {
            qc.clear()
            setSessionState(s)
          }}
        />
        <Toaster />
      </>
    )
  }

  const parts = route.split('/')
  const head = parts[0] || 'todo'
  const inner = ['form', 'fill', 'rec', 'new'].includes(head)
  if (!inner) from.current = NAV_OF[head] || 'home'
  const current = inner ? from.current : NAV_OF[head] || 'home'

  function page(b: BootData) {
    if (head === 'forms') return <FormsView boot={b} sub={parts[1]} onNavigate={navigate} />
    if (head === 'form' && parts[1]) {
      return <FormDetailView boot={b} formNo={parts[1]} onNavigate={navigate} onBack={goBack} />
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
      return <RecordView boot={b} target={target} onBack={goBack} />
    }
    if (head === 'review' && b.can.review) {
      return (
        <ReviewView boot={b} sub={parts[1]} onNavigate={navigate} onBack={goBack} onReviewCount={setReviewCount} />
      )
    }
    if (head === 'overview' && b.can.overview) return <OverviewView boot={b} onNavigate={navigate} />
    if (head === 'admin' && b.can.admin) {
      return (
        <AdminView
          boot={b}
          sub={parts[1]}
          onNavigate={navigate}
          onBack={goBack}
          onOptsChanged={() => void bootQuery.refetch()}
        />
      )
    }
    return <TodoView boot={b} initialTodo={b.todo} onNavigate={navigate} onReviewCount={setReviewCount} />
  }

  return (
    <>
      {boot ? (
        <Shell
          boot={boot}
          current={current}
          reviewCount={reviewCount}
          offline={offline}
          onNavigate={navigate}
          onLogout={() => {
            qc.clear()
            setSessionState(null)
          }}
        >
          <div
            key={['review', 'forms'].includes(head) ? head : route}
            data-dir={dir}
            className={`af-enter wrap ${['review', 'admin'].includes(head) ? 'wide' : ''}`}
          >
            {page(boot)}
          </div>
        </Shell>
      ) : (
        <div className="main">
          <div className="wrap">
            {bootQuery.error ? (
              <Fail error={bootQuery.error} onRetry={() => void bootQuery.refetch()} />
            ) : (
              <Loading />
            )}
          </div>
        </div>
      )}

      {reloginResolver && (
        <LoginView
          overlay
          orgName={boot?.org}
          onSuccess={(s) => {
            setSessionState(s)
            reloginResolver(s)
            setReloginResolver(null)
          }}
        />
      )}

      <Toaster />
    </>
  )
}
