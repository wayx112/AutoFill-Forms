import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { formatError } from '@/api/client'
import {
  defaultGrants,
  loadPerms,
  LOCKED_ROLE,
  menusOf,
  PERMS,
  ROLES,
  savePerms,
  togglePerm,
  type Grants,
  type Perm,
  type RoleName,
} from '@/api/perms'
import type { BootData } from '@/api/types'
import { Ask, DemoNote, Fail, Ic, Loading } from '@/components/ui/kit'
import { toast } from '@/components/ui/toast'

const GROUPS = [...new Set(PERMS.map((p) => p.group))]

/** 職位權限：電腦看整張對照表，手機一次看一個職位 */
export function PermsView({ boot }: { boot: BootData }) {
  const connected = !!boot.features?.perms
  const qc = useQueryClient()
  const { data, error, refetch } = useQuery({
    queryKey: ['perms', connected],
    queryFn: () => loadPerms(connected),
  })
  const [grant, setGrant] = useState<Grants | null>(null)
  const [role, setRole] = useState<RoleName>('主任')
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (data) setGrant(data.grants)
  }, [data])

  const head = (
    <div className="head">
      <h1 className="t1" tabIndex={-1}>
        職位權限
      </h1>
      <p className="sub">勾選每個職位能看什麼、做什麼。一個人有兩個職位時，兩邊的權限都有。</p>
    </div>
  )
  if (error && !data) {
    return (
      <>
        {head}
        <Fail error={error} onRetry={() => void refetch()} />
      </>
    )
  }
  if (!data || !grant) return <>{head}<Loading /></>

  const saved = data.grants
  const has = (r: RoleName, k: string) => grant[r].includes(k)
  const same = (r: RoleName, k: string) => has(r, k) === saved[r].includes(k)
  const changes = ROLES.flatMap((r) => PERMS.filter((p) => !same(r, p.key)).map((p) => ({ r, p, on: has(r, p.key) })))
  const fixed = (r: RoleName, p: Perm) => r === LOCKED_ROLE || !!p.locked
  const people = (r: RoleName) => (data.people[r] == null ? '' : `${data.people[r]} 人`)

  const set = (r: RoleName, p: Perm, on: boolean) => {
    const { next, also } = togglePerm(grant[r], p.key, on)
    setGrant({ ...grant, [r]: next })
    if (also.length) toast.info(`一起${on ? '開啟' : '關閉'}了「${also.join('」「')}」`)
  }
  const reset = (r: RoleName) => {
    const next = defaultGrants()[r]
    const diff = next.length !== saved[r].length || next.some((k) => !saved[r].includes(k))
    setGrant({ ...grant, [r]: next })
    toast.info(diff ? `${r}已換回預設，記得儲存` : `${r}已經是預設值`)
  }
  const box = (r: RoleName, p: Perm, label?: string) => (
    <input
      type="checkbox"
      checked={has(r, p.key)}
      disabled={fixed(r, p)}
      aria-label={label}
      onChange={(e) => set(r, p, e.target.checked)}
    />
  )

  async function save() {
    setBusy(true)
    try {
      qc.setQueryData(['perms', connected], await savePerms(grant!))
      setAsking(false)
      toast.success('職位權限已儲存')
    } catch (e) {
      toast.error(formatError(e))
    } finally {
      setBusy(false)
    }
  }

  const menus = menusOf(grant[role])
  const hidden = menus.filter((m) => !m.on).map((m) => m.label)
  return (
    <>
      {head}
      {!connected && (
        <DemoNote>
          這一頁還沒接上後端。勾選可以試，但不會存起來，目前實際的權限也不會變。
        </DemoNote>
      )}

      {/* 手機、平板：一次一個職位 */}
      <div className="m-only">
        <label className="lab" htmlFor="role">
          職位
        </label>
        <select
          id="role"
          className="in"
          style={{ marginBottom: 12 }}
          value={role}
          onChange={(e) => setRole(e.target.value as RoleName)}
        >
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
              {people(r) && `（${people(r)}）`}
            </option>
          ))}
        </select>
        <div className="card see">
          <div className="note">{role}看得到的主選單</div>
          <div className="names">
            {menus
              .filter((m) => m.on)
              .map((m) => (
                <span key={m.label}>{m.label}</span>
              ))}
          </div>
          {hidden.length > 0 && <div className="note">看不到：{hidden.join('、')}</div>}
        </div>
        {role === LOCKED_ROLE && (
          <p className="sub" style={{ margin: '0 2px 16px' }}>
            系統管理員固定全部都有，不能改，避免把自己鎖在外面。
          </p>
        )}
        {GROUPS.map((g) => (
          <section key={g} className="grp">
            <h2 className="t2">{g}</h2>
            <ul className="card plist">
              {PERMS.filter((p) => p.group === g).map((p) => (
                <li key={p.key}>
                  <label className={`prow ${p.needs ? 'child' : ''}`}>
                    {box(role, p)}
                    <span>
                      {p.label}
                      {p.locked && role !== LOCKED_ROLE && (
                        <span className="note" style={{ display: 'block' }}>
                          只有系統管理員
                        </span>
                      )}
                    </span>
                    {!same(role, p.key) && <span className="chg">已改</span>}
                  </label>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {role !== LOCKED_ROLE && (
          <button type="button" className="btn" style={{ marginTop: 20 }} onClick={() => reset(role)}>
            {role}還原成預設
          </button>
        )}
      </div>

      {/* 電腦：整張對照表 */}
      <div className="card">
        <table className="mx">
          <thead>
            <tr>
              <th style={{ textAlign: 'left', paddingLeft: 20 }}>能看什麼、做什麼</th>
              {ROLES.map((r) => (
                <th key={r} scope="col">
                  {r}
                  <small>{r === LOCKED_ROLE ? '固定全開' : people(r)}</small>
                </th>
              ))}
            </tr>
          </thead>
          {GROUPS.map((g) => (
            <tbody key={g}>
              <tr>
                <th scope="rowgroup" colSpan={6}>
                  {g}
                </th>
              </tr>
              {PERMS.filter((p) => p.group === g).map((p) => (
                <tr key={p.key}>
                  <th scope="row" className={p.needs ? 'child' : ''}>
                    {p.label}
                  </th>
                  {ROLES.map((r) => (
                    <td key={r} className={same(r, p.key) ? '' : 'c'}>
                      <label>{box(r, p, `${r}：${p.label}`)}</label>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
          <tfoot>
            <tr>
              <th scope="row">看得到的主選單</th>
              {ROLES.map((r) => (
                <td key={r}>
                  {menusOf(grant[r])
                    .filter((m) => m.on)
                    .map((m) => (
                      <div key={m.label}>{m.label}</div>
                    ))}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">還原成預設</th>
              {ROLES.map((r) => (
                <td key={r}>
                  {r !== LOCKED_ROLE && (
                    <button type="button" className="btn quiet" aria-label={`${r}還原成預設`} onClick={() => reset(r)}>
                      還原
                    </button>
                  )}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>

      {changes.length > 0 && (
        <>
          <div style={{ height: '5rem' }} />
          <div className="act up">
            <span className="grow">改了 {changes.length} 項，還沒儲存</span>
            <button type="button" className="btn" onClick={() => setGrant(saved)}>
              取消
            </button>
            <button type="button" className="btn go" onClick={() => setAsking(true)}>
              看過再儲存
            </button>
          </div>
        </>
      )}

      {asking && (
        <Ask
          title="確認要改的權限"
          onClose={() => setAsking(false)}
          foot={
            <>
              <button type="button" className="btn" onClick={() => setAsking(false)}>
                回去修改
              </button>
              <button type="button" className="btn go" disabled={!connected || busy} onClick={() => void save()}>
                {busy ? '儲存中…' : '儲存'}
              </button>
            </>
          }
        >
          {ROLES.filter((r) => changes.some((c) => c.r === r)).map((r) => (
            <div key={r}>
              <p style={{ margin: '12px 0 0' }}>
                <b>{r}</b>
                {people(r) && `，影響 ${people(r)}`}
              </p>
              <ul className="lst">
                {changes
                  .filter((c) => c.r === r)
                  .map((c) => (
                    <li key={c.p.key}>
                      <span className={`st ${c.on ? 'ok' : ''}`}>
                        <Ic n={c.on ? 'ok' : 'x'} />
                        {c.on ? '開啟' : '關閉'}
                      </span>
                      {`　${c.p.label}`}
                    </li>
                  ))}
              </ul>
            </div>
          ))}
          <p className="sub">
            {connected ? '儲存後馬上生效，對方重新整理後選單才會變。' : '還沒接上後端，現在不能儲存。'}
          </p>
        </Ask>
      )}
    </>
  )
}
