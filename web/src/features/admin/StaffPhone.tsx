import type { StaffMember } from '@/api/types'
import { Empty, Group, Ic, Opt, Pills, Row } from '@/components/ui/kit'
import { dayText } from '@/lib/format'
import { PhoneFind, Pick, type Choice } from './PhoneFind'

export type StaffFig = '' | 'login' | 'nopw' | 'noemail'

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

/** 管理員填了 Gmail 就是確認過的：本人按 Google 直接登入，不用代碼。機構自己的 Google 信箱也可以，但從網址看不出來 */
export const isGmail = (email = '') => !!window.GOOGLE_ID && /@(gmail|googlemail)\.com$/i.test(email.trim())

/** 還沒有辦法登入：沒設密碼，也不能用 Google（填了 Gmail，或用 Google 登入過） */
export const noWayIn = (a: StaffMember) => !!a.role && !a.hasPw && !(a.id && isGmail(a.email)) && !(a.last && a.email && !a.hasCode)

/** 能不能登入，只說最需要知道的那一件 */
function LoginState({ a }: { a: StaffMember }) {
  if (!a.role) return null
  if (noWayIn(a)) {
    return (
      <span className="st bad">
        <Ic n="warn" />
        {a.hasCode ? '已發代碼，還沒登入' : '還沒設密碼'}
      </span>
    )
  }
  return <span>{a.last ? `${dayText(a.last)}登入` : '還沒登入過'}</span>
}

/** 手機、平板的人員名單：篩選收進一個按鍵，一打開就看到人 */
export function StaffPhone(p: StaffPhoneProps) {
  const rows = p.rows.filter((a) => p.figOk(a, p.fig))
  const count = (k: StaffFig) => p.rows.filter((a) => p.figOk(a, k)).length
  const camps = p.camps.filter((c) => c.n)
  const picked = [
    p.camp,
    p.roles.find((r) => p.role && r.v === p.role)?.t,
    p.showOff && '含離職',
  ].filter((x): x is string => !!x)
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

  return (
    <>
      <PhoneFind
        q={p.q}
        label="搜尋姓名、職稱、帳號"
        onQ={p.onQ}
        title="篩選人員"
        picked={picked}
        onClear={clear}
        seen={`看 ${rows.length} 位`}
        pills={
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
        }
      >
        {camps.length > 1 && <Pick name="院區" all="全部院區" list={camps} value={p.camp} onChange={p.onCamp} />}
        <Pick
          name="系統職位"
          all="所有職位"
          list={p.roles.filter((r) => r.n || r.v === p.role)}
          value={p.role}
          onChange={p.onRole}
        />
        <fieldset className="f" style={{ marginTop: 14 }}>
          <legend className="lab">離職的人</legend>
          <div className="opts">
            <Opt type="checkbox" name="staff-off" value="也顯示" checked={p.showOff} onChange={p.onShowOff} />
          </div>
        </fieldset>
      </PhoneFind>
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
    </>
  )
}
