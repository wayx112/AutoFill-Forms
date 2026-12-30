import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiCall } from '@/api/client'
import type { BootData, ReviewItem, TodoCardItem, TodoData } from '@/api/types'
import { Empty, Fail, Group, Ic, Loading, Pills, Row, St } from '@/components/ui/kit'
import { CampusPills } from '@/features/campus'
import { NEWCOMER, ON_DEMAND, pickForms } from '@/features/forms/FormsView'
import { sendTimes } from '@/features/record/flow'
import { dayText, periodText, weekdayText } from '@/lib/format'

interface TodoViewProps {
  boot: BootData
  initialTodo?: TodoData
  onNavigate: (hash: string) => void
  onReviewCount: (n: number) => void
}

const KINDS = [
  ['退回', '被退回，要修改'],
  ['逾期', '已逾期'],
  ['今天', '今天到期'],
  ['之後', '之後到期'],
] as const
type Kind = (typeof KINDS)[number][0]
/** 還不急的清單先列幾張，其他的收起來，後面的內容才看得到 */
const FEW = 5

/** 只多一張就直接列出來，不用再點一次 */
const few = <T,>(list: T[]) => (list.length > FEW + 1 ? list.slice(0, FEW) : list)

export function TodoView({ boot, initialTodo, onNavigate, onReviewCount }: TodoViewProps) {
  const [pick, setPick] = useState<string>('全部')
  const [allEvents, setAllEvents] = useState(false)
  const [campus, setCampus] = useState('')
  const aliasOf = (no: string) => boot.aliases?.[no] || no

  const { data: t, error, refetch } = useQuery({
    queryKey: ['myTodo'],
    queryFn: async () => {
      const res = await apiCall<TodoData>('myTodo')
      onReviewCount(res.reviews || 0)
      return res
    },
    initialData: initialTodo,
  })
  const queue = useQuery({
    queryKey: ['reviewQueue'],
    queryFn: () => apiCall<ReviewItem[]>('reviewQueue'),
    enabled: boot.can.review && !!t?.reviews,
  })

  if (error && !t) return <Fail error={error} onRetry={() => void refetch()} />
  if (!t) return <Loading title="home" />

  const cards = [...t.back, ...t.overdue, ...t.today, ...t.soon, ...t.later]
  // 選中的院區在待辦裡已經沒有了，就看全部
  const at = cards.some((c) => c.campus === campus) ? campus : ''
  const pickOf = (list: TodoCardItem[]) => (at ? list.filter((c) => c.campus === at) : list)
  const lists: Record<Kind, TodoCardItem[]> = {
    退回: pickOf(t.back),
    逾期: pickOf(t.overdue),
    今天: pickOf(t.today),
    之後: pickOf([...t.soon, ...t.later]),
  }
  const drafts = pickOf(t.draft)
  const total = KINDS.reduce((n, [k]) => n + lists[k].length, 0)
  const urgent = t.back.length + t.overdue.length + t.today.length
  const reviews = queue.data || []

  /** 到表單中心，直接停在那一類 */
  const quick = (pick: string) => {
    pickForms(pick)
    onNavigate('forms')
  }

  const hrefOf = (c: TodoCardItem) =>
    c.group
      ? `form/${aliasOf(c.no)}${boot.campuses && c.campus ? `/${c.campus}` : ''}`
      : c.id
        ? `rec/${c.id}`
        : c.pa
          ? `fill/${aliasOf(c.no)}/${c.pa}`
          : `fill/${aliasOf(c.no)}/${c.cycle}/${c.label}`

  const card = (c: TodoCardItem, k?: Kind) => (
    <Row
      key={`${c.no}-${c.campus || ''}-${c.label}-${c.id || ''}`}
      title={c.name}
      onClick={() => onNavigate(hrefOf(c))}
      info={
        <>
          {boot.campuses && <span>{c.campus}</span>}
          {c.kai && <span>在凱琳做</span>}
          <span>{c.cycle}</span>
          <span>{Array.isArray(c.group) ? `${dayText(c.group.at(-1))}起` : periodText(c.label)}</span>
          {c.summary && <span>{c.summary}</span>}
          {c.status === '草稿' && <St s="草稿" />}
          {Array.isArray(c.group) ? (
            <span className="st bad">
              <Ic n="warn" />
              {c.group.length} 天沒{c.kai ? '確認' : '填'}
            </span>
          ) : (
            k === '逾期' && !!c.days && <St s={`逾期 ${-c.days} 天`} />
          )}
          {k === '之後' && c.due && <span>{dayText(c.due)}到期</span>}
        </>
      }
    >
      {k === '退回' && <BackLine c={c} />}
    </Row>
  )

  const shown = KINDS.filter(([k]) => lists[k].length && (pick === '全部' || pick === k))

  return (
    <>
      <div className="head">
        <p className="sub">
          {dayText(boot.today)}，{weekdayText(boot.today)}
        </p>
        <h1 className="t1" tabIndex={-1}>
          {urgent ? (
            <>
              <span className="ib">{boot.who.name}，</span>
              <span className="ib">有 {urgent} 張表要先處理</span>
            </>
          ) : (
            `${boot.who.name}，你好`
          )}
        </h1>
      </div>
      <div className="two">
        <div>
          {total === 0 && !t.draft.length ? (
            <Empty title="目前沒有要填的表單">到期前會出現在這裡。也可以到「表單中心」找表單。</Empty>
          ) : (
            <>
              <CampusPills list={cards} order={boot.campuses} value={at} onChange={setCampus} />
              <Pills
                label="篩選待辦"
                value={pick}
                onChange={setPick}
                options={[{ v: '全部', n: total }, ...KINDS.map(([k]) => ({ v: k, n: lists[k].length }))]}
              />
              {shown.map(([k, title]) => (
                <Group key={k} title={title} n={lists[k].length}>
                  {(k === '之後' && pick === '全部' ? few(lists[k]) : lists[k]).map((c) => card(c, k))}
                  {k === '之後' && pick === '全部' && lists[k].length > FEW + 1 && (
                    <Row
                      title={`看全部 ${lists[k].length} 張`}
                      onClick={() => {
                        setPick(k)
                        window.scrollTo(0, 0)
                      }}
                    />
                  )}
                </Group>
              ))}
              {pick === '全部' && drafts.length > 0 && (
                <Group title="填到一半的草稿" n={drafts.length}>
                  {drafts.map((c) => card(c))}
                </Group>
              )}
              {!shown.length && (pick !== '全部' || !drafts.length) && (
                <Empty title="這一類沒有表單">點「全部」看其他待辦。</Empty>
              )}
            </>
          )}
        </div>
        <aside>
          <Group title="快速入口">
            <Row title="新入住時" info="開始新入住的表單" onClick={() => quick(NEWCOMER)} />
            <Row title="有需要時" info="依需求隨時填寫" onClick={() => quick(ON_DEMAND)} />
          </Group>
          {t.reviews > 0 && (
            <Group title="等你審核" n={t.reviews}>
              {reviews.slice(0, 5).map((r) => (
                <Row
                  key={r.id}
                  title={r.name}
                  onClick={() => onNavigate(`review/${r.id}`)}
                  info={
                    <>
                      {boot.campuses && <span>{r.campus}</span>}
                      <span>{r.byName}</span>
                      <span>{periodText(r.label)}</span>
                      {sendTimes(r.history) > 1 && <span className="st now">第 {sendTimes(r.history)} 次送審</span>}
                    </>
                  }
                />
              ))}
              {t.reviews > 5 && <Row title={`看全部 ${t.reviews} 份`} onClick={() => onNavigate('review')} />}
            </Group>
          )}
          {t.events.length > 0 && (
            <Group title="你負責的，有需要時填" n={t.events.length}>
              {(allEvents ? t.events : few(t.events)).map((e) => (
                <Row key={e.no} title={e.name} info={e.kai ? `在凱琳做，${e.cycle}` : e.cycle} onClick={() => onNavigate(`new/${aliasOf(e.no)}`)} />
              ))}
              {!allEvents && t.events.length > FEW + 1 && (
                <Row title={`看全部 ${t.events.length} 張`} onClick={() => setAllEvents(true)} />
              )}
            </Group>
          )}
        </aside>
      </div>
    </>
  )
}

/** 被退回的卡片直接寫出誰退回、第一個要改的地方 */
function BackLine({ c }: { c: TodoCardItem }) {
  const first = c.firstMark ? `${c.firstMark.label}：${c.firstMark.text}` : c.comment
  return (
    <span className="quote">
      <span className="st bad">
        <Ic n="undo" />
        {c.reviewer || ''}退回
      </span>
      {first && <span>{`　${first}`}</span>}
      {(c.markCount || 0) > 1 && `（共 ${c.markCount} 處）`}
    </span>
  )
}
