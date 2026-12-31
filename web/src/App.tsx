import { startTransition, useEffect, useLayoutEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { apiCall, getFrame, getSession, registerErrorHandler, registerForcedLogout, saveFrame, sessionDead, storage } from '@/api/client'
import type { BootData, SessionInfo } from '@/api/types'
import { Shell } from '@/components/layout/Shell'
import { Fail, Loading, useFocusPage, type NavName } from '@/components/ui/kit'
import { Toaster } from '@/components/ui/toast'
import { LoginView } from '@/features/auth/LoginView'
import { TodoView } from '@/features/todo/TodoView'
import { FormsView } from '@/features/forms/FormsView'
import { TagColors } from '@/features/forms/Tags'
import { FormDetailView } from '@/features/forms/FormDetailView'
import { OldFilesView } from '@/features/forms/OldFiles'
import { BackBar, RecordView, type RecordQueryTarget } from '@/features/record/RecordView'
import { ReviewView } from '@/features/review/ReviewView'
import { OverviewView } from '@/features/overview/OverviewView'
import { googleWant, type Want } from '@/lib/google'
import { swapPage } from '@/lib/motion'
import { isDoc, isInner, isMain, useRoute, useWide } from '@/lib/useRoute'

const NAV_OF: Record<string, NavName> = {
  forms: 'forms',
  form: 'forms',
  fill: 'forms',
  rec: 'forms',
  new: 'forms',
  old: 'forms',
  review: 'review',
  overview: 'overview',
  admin: 'admin',
}
const HEADS = ['todo', ...Object.keys(NAV_OF)]
/** 登入畫面的網址是 #login */
const LOGIN = 'login'

export default function App() {
  const qc = useQueryClient()
  const { route, from, navigate, goBack, replace } = useRoute()
  /** 打開網站時這台裝置上留著的登入 */
  const [kept] = useState(() => getSession())
  const [session, setSessionState] = useState<SessionInfo | null>(() => (kept && !sessionDead(kept) ? kept : null))
  /** 用到一半被登出，登入畫面要說明 */
  const [kicked, setKicked] = useState(() => !!kept && !session && isInner(route) && isDoc(route))
  /** 登入後都到首頁；只有登入前正在填、或從連結打開的那一張，登入後才回到那裡。有 id 的只給同一個人 */
  const [want, setWant] = useState<Want>(() => (!session && isDoc(route) ? { id: kept?.id, route } : googleWant()))
  const [reviewCount, setReviewCount] = useState(0)
  /** 手指正要滑過去的主頁面，先畫在旁邊 */
  const [peek, setPeek] = useState<string | null>(null)
  const wide = useWide()
  const [offline, setOffline] = useState(() => !navigator.onLine)

  useEffect(() => {
    registerForcedLogout(() => {
      if (!session) return
      setKicked(true)
      setWant(isDoc(route) ? { id: session.id, route } : null)
      setSessionState(null)
      qc.clear()
      replace(LOGIN)
    })
  }, [session, route, qc, replace])

  useEffect(() => {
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
    // 被登出後同一個人重新登入，先用上次的資料把畫面排好，不用等
    placeholderData: (prev) => (prev && prev.who.id === session?.id ? prev : undefined),
  })
  const boot = bootQuery.data

  useEffect(() => {
    // 登出後要拿掉，不然登入畫面的按鍵會跟著變寬
    document.body.classList.toggle('roomy', !!boot?.opts?.roomy)
    if (!boot) return
    saveFrame(boot)
    if (boot.opts?.login) storage.set('rf_look', boot.opts.login)
    if (boot.todo?.reviews != null) setReviewCount(boot.todo.reviews)
  }, [boot])
  // 管理頁的程式很大，不放在主程式裡：有管理權限的人登入後先在背景下載，點進去不用等；其他人不會下載
  const adminCode = useQuery({
    queryKey: ['adminCode'],
    queryFn: () =>
      import('@/features/admin/AdminView').catch(() => {
        throw new Error('network')
      }),
    enabled: !!boot?.can.admin,
    staleTime: Infinity,
    gcTime: Infinity,
    structuralSharing: false,
  })
  // 沒登入只有登入畫面；登入後，登入畫面、打錯的網址、沒有權限的頁面都到首頁
  const [head, item] = route.split('/')
  const lost =
    !HEADS.includes(head) ||
    (isInner(route) && !item) ||
    (!!boot && ((head === 'review' && !boot.can.review) || (head === 'overview' && !boot.can.overview) || (head === 'admin' && !boot.can.admin) || (head === 'old' && !boot.features?.old)))
  useLayoutEffect(() => {
    if (!session ? route !== LOGIN : lost) replace(session ? 'todo' : LOGIN)
  }, [session, route, lost, replace])
  // 直接打開填寫頁時，手機的底部選單一開始就收起來，不會先出現又不見
  useFocusPage(!!session && !boot && ['fill', 'new', 'rec'].includes(route.split('/')[0]))

  if (!session) {
    // 這裡不放 Toaster：登出的原因寫在畫面上，浮出來的訊息會蓋住登入鍵
    return (
      <LoginView
        kicked={kicked}
        want={want}
        onSuccess={(s) =>
          swapPage('login', () => {
            qc.clear()
            setWant(null)
            setKicked(false)
            setSessionState(s)
            // 要放最後：還沒登入就換網址，會被導回登入畫面
            replace(want && (!want.id || want.id === s.id) ? want.route : 'todo')
          })
        }
      />
    )
  }

  const parts = route.split('/')
  const inner = isInner(route)
  // 填寫、單筆紀錄頁：從哪個主選單進來就停在那裡；直接打開的算表單中心
  const current = (inner && from ? NAV_OF[from.split('/')[0]] : NAV_OF[head]) || 'home'

  const waiting = (
    <>
      {(inner || (current === 'admin' && parts[1])) && (
        <BackBar phone={!inner} label={inner ? undefined : '管理'} onClick={() => goBack(inner ? from || 'forms' : 'admin', !inner)} />
      )}
      <Loading title={inner || current !== 'home' || 'home'} onRetry={() => location.reload()} />
    </>
  )

  function page(b: BootData, parts: string[]) {
    const head = parts[0] || 'todo'
    if (head === 'forms') return <FormsView boot={b} sub={parts[1]} onNavigate={navigate} />
    if (head === 'form' && parts[1]) {
      return <FormDetailView boot={b} formNo={parts[1]} campus={parts[2]} onNavigate={navigate} onReplace={replace} onBack={goBack} />
    }
    // 總部的人沒有自己的院區，新增一筆要先選是哪個院區的
    if (head === 'new' && b.hq && !parts[2]) {
      return <FormDetailView boot={b} formNo={parts[1]} isNew onNavigate={navigate} onReplace={replace} onBack={goBack} />
    }
    if (head === 'old' && parts[1]) return <OldFilesView formNo={parts[1]} at={parts[2]} onNavigate={navigate} onBack={goBack} />
    if (head === 'fill' || head === 'new' || head === 'rec') {
      const target: RecordQueryTarget =
        head === 'rec'
          ? { id: parts[1] }
          : head === 'new'
            ? { no: parts[1], isNew: true, campus: parts[2] }
            : parts.length >= 4
              ? { no: parts[1], cycle: parts[2], label: parts[3] }
              : { no: parts[1], pa: parts[2] }
      return <RecordView boot={b} target={target} onBack={goBack} />
    }
    if (head === 'review' && b.can.review) {
      return (
        <ReviewView boot={b} sub={parts[1]} onNavigate={navigate} onReplace={replace} onBack={goBack} onReviewCount={setReviewCount} />
      )
    }
    if (head === 'overview' && b.can.overview) return <OverviewView boot={b} onNavigate={navigate} />
    if (head === 'admin' && b.can.admin) {
      if (!adminCode.data) {
        // 剛改版時舊的程式檔已經不在，重新整理才拿得到新的
        return adminCode.error ? <Fail error={adminCode.error} onRetry={() => location.reload()} /> : waiting
      }
      const { AdminView } = adminCode.data
      return (
        <AdminView
          boot={b}
          sub={parts[1]}
          duty={parts[2]}
          onNavigate={navigate}
          onBack={(to) => goBack(to, true)}
          onReplace={replace}
          onOptsChanged={() => void bootQuery.refetch()}
        />
      )
    }
    return <TodoView boot={b} initialTodo={b.todo} onNavigate={navigate} onReviewCount={setReviewCount} />
  }

  const canSwipe = !!boot && !wide && !inner && isMain(route)
  /** 旁邊那一頁滑進來之後 key 不變，同一個畫面直接變成現在這一頁，不用重畫 */
  const shown = canSwipe && peek && peek !== head ? [route, peek] : [route]

  return (
    <TagColors value={boot?.opts?.tagColors}>
      <Shell
        boot={boot || getFrame(session)}
        unsure={!boot && session === kept}
        current={current}
        sub={head === 'admin' ? parts[1] : undefined}
        reviewCount={reviewCount}
        offline={offline}
        swipe={canSwipe}
        onPeek={(to) => (to ? startTransition(() => setPeek(to)) : setPeek(null))}
        onNavigate={navigate}
        onLogout={() => {
          qc.clear()
          setSessionState(null)
          replace(LOGIN)
        }}
      >
        {shown.map((r) => {
          const [first] = r.split('/')
          const aside = r !== route
          return (
            <div
              // 審核的兩份之間、同一張表的兩個院區之間切換，還是同一頁
              key={['review', 'forms'].includes(first) ? first : first === 'form' ? r.split('/', 2).join('/') : r}
              className={aside ? 'wrap peek' : 'af-enter wrap'}
              inert={aside}
            >
              {boot ? (
                page(boot, r.split('/'))
              ) : bootQuery.error ? (
                <Fail error={bootQuery.error} onRetry={() => void bootQuery.refetch()} />
              ) : (
                waiting
              )}
            </div>
          )
        })}
      </Shell>

      <Toaster />
    </TagColors>
  )
}
