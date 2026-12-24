import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { apiCall, getFrame, getSession, registerErrorHandler, registerReloginHandler, saveFrame } from '@/api/client'
import type { BootData, SessionInfo } from '@/api/types'
import { Shell } from '@/components/layout/Shell'
import { Fail, Loading, useFocusPage, type NavName } from '@/components/ui/kit'
import { Toaster } from '@/components/ui/toast'
import { LoginView } from '@/features/auth/LoginView'
import { TodoView } from '@/features/todo/TodoView'
import { FormsView } from '@/features/forms/FormsView'
import { FormDetailView } from '@/features/forms/FormDetailView'
import { BackBar, RecordView, type RecordQueryTarget } from '@/features/record/RecordView'
import { ReviewView } from '@/features/review/ReviewView'
import { OverviewView } from '@/features/overview/OverviewView'
import { AdminView } from '@/features/admin/AdminView'
import { useRoute } from '@/lib/useRoute'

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

export default function App() {
  const qc = useQueryClient()
  const [session, setSessionState] = useState<SessionInfo | null>(() => getSession())
  const [reloginResolver, setReloginResolver] = useState<((s: SessionInfo) => void) | null>(null)
  const { route, navigate, goBack, replace } = useRoute()
  const [reviewCount, setReviewCount] = useState(0)
  const [offline, setOffline] = useState(() => !navigator.onLine)
  /** 填寫、單筆紀錄頁是從哪個主選單進來的，選單就停在那裡 */
  const from = useRef<NavName>('home')

  useEffect(() => {
    registerReloginHandler(
      () =>
        new Promise<SessionInfo>((resolve) => {
          setReloginResolver(() => resolve)
        }),
    )
    registerErrorHandler((code) => {
      // 權限剛被改過：選單換成現在的
      if (code === 'forbidden') void qc.invalidateQueries({ queryKey: ['boot'] })
      // 別人先改過：清單換新，再打開就是最新的內容
      if (code === 'conflict') {
        ;['listStaffPage', 'listFormConfig', 'getSettings'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }))
      }
    })
  }, [qc])

  useEffect(() => {
    const onOff = () => setOffline(true)
    const onOn = () => setOffline(false)
    window.addEventListener('offline', onOff)
    window.addEventListener('online', onOn)
    return () => {
      window.removeEventListener('offline', onOff)
      window.removeEventListener('online', onOn)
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
    saveFrame(boot)
    document.body.classList.toggle('roomy', !!boot.opts?.roomy)
    if (boot.todo?.reviews != null) setReviewCount(boot.todo.reviews)
  }, [boot])
  // 直接打開填寫頁時，手機的底部選單一開始就收起來，不會先出現又不見
  useFocusPage(!!session && !boot && ['fill', 'new', 'rec'].includes(route.split('/')[0]))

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
          onBack={(to) => goBack(to, true)}
          onReplace={replace}
          onOptsChanged={() => void bootQuery.refetch()}
        />
      )
    }
    return <TodoView boot={b} initialTodo={b.todo} onNavigate={navigate} onReviewCount={setReviewCount} />
  }

  return (
    <>
      <Shell
        boot={boot || getFrame(session)}
        current={current}
        sub={head === 'admin' ? parts[1] : undefined}
        reviewCount={reviewCount}
        offline={offline}
        onNavigate={navigate}
        onLogout={() => {
          qc.clear()
          setSessionState(null)
        }}
      >
        <div key={['review', 'forms'].includes(head) ? head : route} className="af-enter wrap">
          {boot ? (
            page(boot)
          ) : bootQuery.error ? (
            <Fail error={bootQuery.error} onRetry={() => void bootQuery.refetch()} />
          ) : (
            <>
              {(inner || (current === 'admin' && parts[1])) && (
                <BackBar phone={!inner} label={inner ? undefined : '管理'} onClick={() => goBack(inner ? from.current : 'admin', !inner)} />
              )}
              <Loading title={inner || current !== 'home' || 'home'} onRetry={() => location.reload()} />
            </>
          )}
        </div>
      </Shell>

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
