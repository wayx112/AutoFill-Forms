import { useState } from 'react'
import type { StaffMember } from '@/api/types'
import { Ask, Empty, Group, Ic, Opt, Pills, Row, Search } from '@/components/ui/kit'
import { dayText } from '@/lib/format'

export type StaffFig = '' | 'login' | 'nopw' | 'noemail'

interface Choice {
  v: string
  t: string
  n: number
}

interface StaffPhoneProps {
  /** 照搜尋、院區、職位篩好的；還沒套用 fig */
  rows: StaffMember[]
  q: string
  onQ: (v: string) => void
  fig: StaffFig
  figOk: (a: StaffMember, fig: StaffFig) => boolean
  onFig: (v: StaffFig) => void
  camps: Choice[]
  camp: string
  onCamp: (v: string) => void
  roles: Choice[]
  role: string
  onRole: (v: string) => void
  showOff: boolean
  onShowOff: (v: boolean) => void
  campOf: (a: StaffMember) => string
  rank: (a: StaffMember) => number
  onOpen: (a: StaffMember) => void
}

/** 能不能登入，只說最需要知道的那一件 */
function LoginState({ a }: { a: StaffMember }) {
  if (!a.role) return null
  if (!a.hasPw) {
    return (
      <span className="st bad">
        <Ic n="warn" />
        {a.hasCode ? '已發代碼，還沒設密碼' : '還沒設密碼'}
      </span>
    )
  }
  return <span>{a.last ? `${dayText(a.last)}登入` : '還沒登入過'}</span>
}

/** 手機、平板的人員名單：篩選收進一個按鍵，一打開就看到人 */
export function StaffPhone(p: StaffPhoneProps) {
  const [asking, setAsking] = useState(false)
  const rows = p.rows.filter((a) => p.figOk(a, p.fig))
  const count = (k: StaffFig) => p.rows.filter((a) => p.figOk(a, k)).length
  const camps = p.camps.filter((c) => c.n)
  const picked = [
    p.camp,
    p.roles.find((r) => p.role && r.v === p.role)?.t,
    p.showOff && '含離職',
  ].filter(Boolean)
  const clear = () => {
    p.onCamp('')
    p.onRole('')
    p.onShowOff(false)
  }

  // 只有一個院區有人時，標題不用再寫院區
  const many = new Set(rows.map(p.campOf)).size > 1
  const groups = new Map<string, StaffMember[]>()
  for (const a of [...rows].sort(
    (x, y) =>
      p.camps.findIndex((c) => c.v === p.campOf(x)) - p.camps.findIndex((c) => c.v === p.campOf(y)) ||
      Number(!x.dept) - Number(!y.dept) ||
      x.dept.localeCompare(y.dept, 'zh-Hant') ||
      p.rank(x) - p.rank(y) ||
      x.name.localeCompare(y.name, 'zh-Hant'),
  )) {
    const key = [many && p.campOf(a), a.dept || '未分部門'].filter(Boolean).join('，')
    groups.set(key, [...(groups.get(key) || []), a])
  }

  const pick = (name: string, list: Choice[], all: string, value: string, onChange: (v: string) => void) => (
    <fieldset className="f" style={{ marginTop: 14 }}>
      <legend className="lab">{name}</legend>
      <div className="opts">
        {[{ v: '', t: all, n: 0 }, ...list].map((c) => (
          <Opt
            key={c.v}
            type="radio"
            name={`staff-${name}`}
            value={c.n ? `${c.t} ${c.n}` : c.t}
            checked={value === c.v}
            onChange={() => onChange(c.v)}
          />
        ))}
      </div>
    </fieldset>
  )

  return (
    <>
      <div className="findbar">
        <Search value={p.q} label="搜尋姓名、職稱、帳號" onChange={p.onQ} />
        <button type="button" className="btn big" onClick={() => setAsking(true)}>
          <Ic n="admin" />
          篩選
          {picked.length > 0 && <b className="tabular-nums">{picked.length}</b>}
        </button>
      </div>
      <Pills
        label="看哪些人"
        value={p.fig}
        options={[
          { v: '', t: '全部', n: count('') },
          { v: 'nopw', t: '還沒設密碼', n: count('nopw') },
          { v: 'noemail', t: '沒有 Email', n: count('noemail') },
        ]}
        onChange={(v) => p.onFig(v as StaffFig)}
      />
      {picked.length > 0 && (
        <div className="acts" style={{ margin: '-4px 0 14px' }}>
          <button type="button" className="btn" aria-label={`清除篩選：${picked.join('、')}`} onClick={clear}>
            {picked.join('、')}
            <Ic n="x" />
          </button>
        </div>
      )}
      {!rows.length && (
        <Empty title={p.q.trim() ? `找不到「${p.q.trim()}」` : '沒有符合的人員'}>換個關鍵字，或清除篩選。</Empty>
      )}
      {[...groups].map(([title, list]) => (
        <Group key={title} title={title} n={list.length}>
          {list.map((a) => (
            <Row
              key={a.row}
              title={
                <>
                  {a.name}
                  <span className="job">{a.title || '沒填職稱'}</span>
                </>
              }
              info={
                <>
                  <span>{a.role || '不能登入'}</span>
                  {!a.on && <span>已離職</span>}
                  {a.on && <LoginState a={a} />}
                  {a.on && a.role && !a.email && <span>沒有 Email</span>}
                </>
              }
              onClick={() => p.onOpen(a)}
            >
              {/* 負責的職務跟職稱一樣時不用再寫一次 */}
              {a.titles && a.titles !== a.title && <span className="duty">負責：{a.titles}</span>}
            </Row>
          ))}
        </Group>
      ))}

      {asking && (
        <Ask
          title="篩選人員"
          onClose={() => setAsking(false)}
          foot={
            <>
              <button type="button" className="btn" disabled={!picked.length} onClick={clear}>
                清除
              </button>
              <button type="button" className="btn go" onClick={() => setAsking(false)}>
                看 {rows.length} 位
              </button>
            </>
          }
        >
          {camps.length > 1 && pick('院區', camps, '全部院區', p.camp, p.onCamp)}
          {pick('系統職位', p.roles.filter((r) => r.n || r.v === p.role), '所有職位', p.role, p.onRole)}
          <fieldset className="f" style={{ marginTop: 14 }}>
            <legend className="lab">離職的人</legend>
            <div className="opts">
              <Opt type="checkbox" name="staff-off" value="也顯示" checked={p.showOff} onChange={p.onShowOff} />
            </div>
          </fieldset>
        </Ask>
      )}
    </>
  )
}
