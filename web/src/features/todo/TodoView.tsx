import { useQuery } from '@tanstack/react-query'
import { apiCall } from '@/api/client'
import type { BootData, TodoCardItem, TodoData } from '@/api/types'
import { ActionBtn, PageSkeleton, StatusPill } from '@/components/ui/Adaptive'

interface TodoViewProps {
  boot: BootData
  initialTodo?: TodoData
  onNavigate: (hash: string) => void
  onReviewCount: (n: number) => void
}

export function TodoView({ boot, initialTodo, onNavigate, onReviewCount }: TodoViewProps) {
  const aliasOf = (no: string) => boot.aliases?.[no] || no

  const { data: t, isLoading, error, refetch } = useQuery({
    queryKey: ['myTodo'],
    queryFn: async () => {
      const res = await apiCall<TodoData>('myTodo')
      onReviewCount(res.reviews || 0)
      return res
    },
    initialData: initialTodo,
  })

  if (isLoading && !t) return <PageSkeleton />
  if (error || !t) {
    return (
      <div className="rounded-2xl bg-[var(--coralbg)] p-5">
        <p className="m-0 font-semibold text-[var(--coral)]">讀取待辦失敗</p>
        <div className="mt-3 flex gap-2">
          <ActionBtn variant="tinted" size="md" onClick={() => void refetch()}>
            重新載入
          </ActionBtn>
          <ActionBtn variant="clear" size="md" onClick={() => onNavigate('forms')}>
            前往表單列表
          </ActionBtn>
        </div>
      </div>
    )
  }

  const cardHref = (c: TodoCardItem) =>
    c.group
      ? `form/${aliasOf(c.no)}`
      : c.id
        ? `rec/${c.id}`
        : c.pa
          ? `fill/${aliasOf(c.no)}/${c.pa}`
          : `fill/${aliasOf(c.no)}/${c.cycle}/${c.label}`

  const startQuick = () => {
    try {
      sessionStorage.setItem('rf_quick', '1')
    } catch {
      /* ignore */
    }
    onNavigate('forms')
  }

  const scrollToSec = (id: string) => {
    const el = document.getElementById(`todo-sec-${id}`)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const totalPending =
    t.overdue.length + t.today.length + t.soon.length + t.later.length + t.back.length

  const renderSection = (id: string, title: string, list: TodoCardItem[], late?: boolean) => {
    if (!list.length) return null
    return (
      <section key={id} id={`todo-sec-${id}`} className="scroll-mt-24">
        <h2 className="m-0 mb-3 text-[1.375rem] font-bold text-[var(--ink)]">{title}</h2>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17.5rem),1fr))] gap-4">
          {list.map((c, idx) => {
            const href = cardHref(c)
            return (
              <button
                key={`${c.no}-${c.label}-${idx}`}
                type="button"
                onClick={() => onNavigate(href)}
                className={`relative flex cursor-pointer flex-col gap-2 rounded-[1.25rem] border border-[var(--line)] bg-[var(--surface)] p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${
                  late ? 'pl-6' : ''
                }`}
              >
                {late && (
                  <span className="absolute top-4 bottom-4 left-0 w-1 rounded-r bg-[var(--coral)]" />
                )}
                <div className="flex items-start justify-between gap-2">
                  <h3 className="m-0 text-[1.1875rem] font-semibold text-[var(--ink)]">{c.name}</h3>
                  {c.due && c.days != null && c.days < 0 && (
                    <StatusPill status={`逾期 ${-c.days} 天`} />
                  )}
                  {c.due && c.days === 0 && <StatusPill status="今天到期" />}
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[0.9375rem] text-[var(--mute)]">
                  <span>
                    {c.cycle}｜{c.label}
                  </span>
                  {c.item && <span>項次 {c.item}</span>}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[0.875rem] text-[var(--mute)]">
                  {c.due && (c.days == null || c.days > 0) && <span>{c.due} 到期</span>}
                  {c.status && <StatusPill status={c.status} />}
                  {c.summary && <span>{c.summary}</span>}
                </div>
              </button>
            )
          })}
        </div>
      </section>
    )
  }

  return (
    <div className="flex flex-col gap-7">
      {/* 雙欄待辦內容 */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[264px_minmax(0,1fr)]">
        <aside className="flex flex-col gap-5 rounded-[1.375rem] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-sm">
          <div>
            <h3 className="m-0 mb-3 text-[1.0625rem] font-bold text-[var(--ink)]">快速入口</h3>
            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={startQuick}
                className="flex cursor-pointer items-center justify-between rounded-2xl border border-[var(--line)] bg-[var(--bg)] px-4 py-3 text-left transition hover:bg-[var(--soft)]"
              >
                <div>
                  <b className="block text-[1rem] text-[var(--ink)]">新入住時</b>
                  <span className="text-[0.8125rem] text-[var(--mute)]">開始新入住的表單</span>
                </div>
                <span className="text-[1.25rem] text-[var(--mute)]">›</span>
              </button>
              <button
                type="button"
                onClick={startQuick}
                className="flex cursor-pointer items-center justify-between rounded-2xl border border-[var(--line)] bg-[var(--bg)] px-4 py-3 text-left transition hover:bg-[var(--soft)]"
              >
                <div>
                  <b className="block text-[1rem] text-[var(--ink)]">有需要時</b>
                  <span className="text-[0.8125rem] text-[var(--mute)]">依需求隨時填寫</span>
                </div>
                <span className="text-[1.25rem] text-[var(--mute)]">›</span>
              </button>
            </div>
          </div>

          {(t.overdue.length > 0 ||
            t.back.length > 0 ||
            t.reviews > 0 ||
            t.today.length > 0 ||
            t.soon.length > 0) && (
            <div className="border-t border-[var(--line)] pt-4">
              <h3 className="m-0 mb-3 text-[1.0625rem] font-bold text-[var(--ink)]">需要你處理</h3>
              <div className="flex flex-col gap-2">
                {t.overdue.length > 0 && (
                  <button
                    type="button"
                    onClick={() => scrollToSec('overdue')}
                    className="flex cursor-pointer items-center justify-between rounded-xl border-0 bg-[var(--coralbg)] px-3.5 py-2.5 text-left text-[0.9375rem] text-[var(--ink)]"
                  >
                    <span className="flex items-center gap-2">
                      <b className="tabular-nums text-[1.125rem] text-[var(--coral)]">{t.overdue.length}</b>
                      張已逾期
                    </span>
                    <span className="text-[var(--coral)]">›</span>
                  </button>
                )}
                {t.back.length > 0 && (
                  <button
                    type="button"
                    onClick={() => scrollToSec('back')}
                    className="flex cursor-pointer items-center justify-between rounded-xl border-0 bg-[var(--coralbg)] px-3.5 py-2.5 text-left text-[0.9375rem] text-[var(--ink)]"
                  >
                    <span className="flex items-center gap-2">
                      <b className="tabular-nums text-[1.125rem] text-[var(--coral)]">{t.back.length}</b>
                      張被退回
                    </span>
                    <span className="text-[var(--coral)]">›</span>
                  </button>
                )}
                {t.reviews > 0 && (
                  <button
                    type="button"
                    onClick={() => onNavigate('review')}
                    className="flex cursor-pointer items-center justify-between rounded-xl border-0 bg-[var(--bg)] px-3.5 py-2.5 text-left text-[0.9375rem] text-[var(--ink)] hover:bg-[var(--soft)]"
                  >
                    <span className="flex items-center gap-2">
                      <b className="tabular-nums text-[1.125rem] text-[var(--accent)]">{t.reviews}</b>
                      張等你審核
                    </span>
                    <span className="text-[var(--mute)]">›</span>
                  </button>
                )}
                {t.today.length > 0 && (
                  <button
                    type="button"
                    onClick={() => scrollToSec('today')}
                    className="flex cursor-pointer items-center justify-between rounded-xl border-0 bg-[var(--bg)] px-3.5 py-2.5 text-left text-[0.9375rem] text-[var(--ink)] hover:bg-[var(--soft)]"
                  >
                    <span className="flex items-center gap-2">
                      <b className="tabular-nums text-[1.125rem]">{t.today.length}</b>
                      張今天到期
                    </span>
                    <span className="text-[var(--mute)]">›</span>
                  </button>
                )}
                {t.soon.length > 0 && (
                  <button
                    type="button"
                    onClick={() => scrollToSec('soon')}
                    className="flex cursor-pointer items-center justify-between rounded-xl border-0 bg-[var(--bg)] px-3.5 py-2.5 text-left text-[0.9375rem] text-[var(--ink)] hover:bg-[var(--soft)]"
                  >
                    <span className="flex items-center gap-2">
                      <b className="tabular-nums text-[1.125rem]">{t.soon.length}</b>
                      張 7 天內到期
                    </span>
                    <span className="text-[var(--mute)]">›</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </aside>

        <div className="flex flex-col gap-7">
          {t.reviews > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--lime)] px-5 py-3.5 text-[1rem]">
              <span>有 {t.reviews} 份表單等你審核。</span>
              <button
                type="button"
                onClick={() => onNavigate('review')}
                className="cursor-pointer border-0 bg-transparent p-0 font-bold text-[var(--accent)] underline-offset-4 hover:underline"
              >
                前往審核 ›
              </button>
            </div>
          )}

          {renderSection('back', '被退回，請修改後再送審', t.back, true)}
          {renderSection('overdue', '已逾期', t.overdue, true)}
          {renderSection('today', '今天到期', t.today)}
          {renderSection('soon', '7 天內到期', t.soon)}
          {renderSection('draft', '草稿', t.draft)}
          {renderSection('later', '本期其他', t.later)}

          {totalPending === 0 && t.draft.length === 0 && (
            <div className="rounded-[1.375rem] bg-[var(--soft)] px-6 py-12 text-center text-[var(--mute)]">
              <b className="mb-1.5 block text-[1.3125rem] text-[var(--ink)]">目前沒有待填的表單</b>
              <span>週期表單到期前會出現在這裡，也可以點「表單」查看全部可填寫表單。</span>
            </div>
          )}

          {t.events.length > 0 && (
            <section>
              <h2 className="m-0 mb-3 text-[1.375rem] font-bold text-[var(--ink)]">事件型表單</h2>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17.5rem),1fr))] gap-4">
                {t.events.map((e) => (
                  <button
                    key={e.no}
                    type="button"
                    onClick={() => onNavigate(`new/${aliasOf(e.no)}`)}
                    className="flex cursor-pointer flex-col gap-1.5 rounded-[1.125rem] border border-[var(--line)] bg-[var(--surface)] p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
                  >
                    <h3 className="m-0 text-[1.125rem] font-semibold text-[var(--ink)]">＋ {e.name}</h3>
                    <div className="flex gap-3 text-[0.875rem] text-[var(--mute)]">
                      <span>{e.cycle}</span>
                      {e.item && <span>項次 {e.item}</span>}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
