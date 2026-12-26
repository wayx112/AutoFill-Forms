import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { errorCode, formatError } from '@/api/client'
import {
  loadPerms,
  menusOf,
  rebaseGrant,
  savePerms,
  togglePerm,
  type Grant,
  type Perm,
  type PermsPage,
  type Role,
} from '@/api/perms'
import type { BootData } from '@/api/types'
import { Ask, DemoNote, Empty, Fail, Ic, Loading, Pills } from '@/components/ui/kit'
import { toast } from '@/components/ui/toast'

/** 職位權限：電腦看整張對照表，手機一次看一個職位。加到這裡的職務分開看 */
export function PermsView({
  boot,
  duty,
  onDuties,
}: {
  boot: BootData
  /** 一打開就看這個職務 */
  duty?: string
  onDuties: () => void
}) {
  const connected = !!boot.features?.perms
  const qc = useQueryClient()
  const { data, error, refetch } = useQuery({
    queryKey: ['perms', connected],
    queryFn: () => loadPerms(connected),
  })
  const [grant, setGrant] = useState<Grant | null>(null)
  const [byDuty, setByDuty] = useState(!!duty)
  const [picked, setPicked] = useState(duty ? `職務：${duty}` : '主任')
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  /** 畫面上的勾選是從哪一份開始改的。網路恢復後會自動重讀，還沒存的勾選要留著 */
  const [from, setFrom] = useState<PermsPage | null>(null)
  if (data && data !== from) {
    setGrant(from && grant ? rebaseGrant(from, grant, data) : data.grant)
    setFrom(data)
  }

  const head = (
    <div className="head">
      <h1 className="t1" tabIndex={-1}>
        職位權限
      </h1>
      <p className="sub">
        {byDuty
          ? '負責這個職務的人，除了自己職位的權限，再加上這裡勾的。'
          : '勾選每個職位能看什麼、做什麼。一個人有兩個職位時，兩邊的權限都有。'}
      </p>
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
  if (!data || !grant)
    return (
      <>
        {head}
        <Loading />
      </>
    )

  const { roles: all, items } = data
  const roles = all.filter((r) => !!r.duty === byDuty)
  const nameOf = (r: Role) => r.duty || r.name
  const groups = [...new Set(items.map((p) => p.group))]
  const saved = data.grant
  const cur = roles.find((r) => r.name === picked) || roles[0]
  const role = cur?.name || ''
  const lockedRole = !!cur?.locked
  const listOf = (g: Grant, r: string) => g[r] || []
  const has = (r: string, k: string) => listOf(grant, r).includes(k)
  const same = (r: string, k: string) => has(r, k) === listOf(saved, r).includes(k)
  const changes = all.flatMap(({ name: r }) =>
    items.filter((p) => !same(r, p.key)).map((p) => ({ r, p, on: has(r, p.key) })),
  )
  const people = (r: string) => {
    const n = all.find((x) => x.name === r)?.people
    return n == null ? '' : `${n} 人`
  }

  const set = (r: string, p: Perm, on: boolean) => {
    const { next, also } = togglePerm(items, listOf(grant, r), p.key, on)
    setGrant({ ...grant, [r]: next })
    if (also.length) toast.info(`一起${on ? '開啟' : '關閉'}了「${also.join('」「')}」`)
  }
  const reset = (r: string) => {
    const next = listOf(data.defaults, r)
    const now = listOf(saved, r)
    const diff = next.length !== now.length || next.some((k) => !now.includes(k))
    setGrant({ ...grant, [r]: next })
    if (byDuty) toast.info(diff ? `${r}的權限已全部取消，記得儲存` : `${r}還沒有權限`)
    else toast.info(diff ? `${r}已換回預設，記得儲存` : `${r}已經是預設值`)
  }
  const box = (r: string, p: Perm, label?: string) => (
    <input
      type="checkbox"
      checked={has(r, p.key)}
      disabled={!!p.locked || !!all.find((x) => x.name === r)?.locked}
      aria-label={label}
      onChange={(e) => set(r, p, e.target.checked)}
    />
  )

  async function save() {
    setBusy(true)
    try {
      const u = await savePerms(data!, grant!)
      setGrant(u.grant)
      setFrom(u)
      qc.setQueryData(['perms', connected], u)
      void qc.invalidateQueries({ queryKey: ['listDuties'] })
      setAsking(false)
      toast.success('職位權限已儲存')
    } catch (e) {
      if (errorCode(e) !== 'conflict') return toast.error(formatError(e))
      // 別人先改過：換成最新的，自己勾的留著，看過再存一次
      setAsking(false)
      await refetch()
      toast.error('別人剛剛也改了權限。已換成最新的，你勾的還在，看過再儲存一次')
    } finally {
      setBusy(false)
    }
  }

  const menus = menusOf(listOf(grant, role))
  const hidden = menus.filter((m) => !m.on).map((m) => m.label)
  return (
    <>
      {head}
      {!connected && <DemoNote>這一頁還沒接上後端。勾選可以試，但不會存起來，目前實際的權限也不會變。</DemoNote>}
      <Pills
        label="看職位還是職務"
        value={byDuty ? 'duty' : 'role'}
        options={[
          { v: 'role', t: '職位', n: all.filter((r) => !r.duty).length },
          { v: 'duty', t: '職務', n: all.filter((r) => r.duty).length },
        ]}
        onChange={(v) => setByDuty(v === 'duty')}
      />
      {!cur ? (
        <Empty title="還沒有職務加到這裡">
          到「職務負責人」新增職務，或點一個已經有的，把「也加到職位權限」選「是」，就可以在這裡勾權限。
          <br />
          <button type="button" className="btn" onClick={onDuties}>
            去職務負責人
          </button>
        </Empty>
      ) : (
        <>
          {/* 手機、平板：一次一個職位 */}
          <div className="m-only">
            <label className="lab" htmlFor="role">
              {byDuty ? '職務' : '職位'}
            </label>
            <select
              id="role"
              className="in"
              style={{ marginBottom: 12 }}
              value={role}
              onChange={(e) => setPicked(e.target.value)}
            >
              {roles.map((r) => (
                <option key={r.name} value={r.name}>
                  {nameOf(r)}
                  {people(r.name) && `（${people(r.name)}）`}
                </option>
              ))}
            </select>
            <div className="card see">
              <div className="note">{nameOf(cur)}看得到的主選單</div>
              <div className="names">
                {menus
                  .filter((m) => m.on)
                  .map((m) => (
                    <span key={m.label}>{m.label}</span>
                  ))}
              </div>
              {hidden.length > 0 && (
                <div className="note">
                  {byDuty ? `${hidden.join('、')}照每個人自己的職位` : `看不到：${hidden.join('、')}`}
                </div>
              )}
            </div>
            {lockedRole && (
              <p className="sub" style={{ margin: '0 2px 16px' }}>
                {role}固定全部都有，不能改，避免把自己鎖在外面。
              </p>
            )}
            {groups.map((g) => (
              <section key={g} className="grp">
                <h2 className="t2">{g}</h2>
                <ul className="card plist">
                  {items
                    .filter((p) => p.group === g)
                    .map((p) => (
                      <li key={p.key}>
                        <label className={`prow ${p.needs ? 'child' : ''}`}>
                          {box(role, p)}
                          <span>
                            {p.label}
                            {p.locked && !lockedRole && (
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
            {!lockedRole && (
              <button type="button" className="btn" style={{ marginTop: 20 }} onClick={() => reset(role)}>
                {byDuty ? '全部取消' : `${role}還原成預設`}
              </button>
            )}
          </div>

          {/* 電腦：整張對照表 */}
          <div
            className={`card${roles.length > 7 ? ' far' : ''}`}
            style={byDuty ? { maxWidth: `${26 + roles.length * 9}rem` } : undefined}
          >
            <table className="mx">
              <thead>
                <tr>
                  <th style={{ textAlign: 'left', paddingLeft: 20 }}>能看什麼、做什麼</th>
                  {roles.map((r) => (
                    <th key={r.name} scope="col">
                      {nameOf(r)}
                      <small>{r.locked ? '固定全開' : people(r.name)}</small>
                    </th>
                  ))}
                </tr>
              </thead>
              {groups.map((g) => (
                <tbody key={g}>
                  <tr>
                    <th scope="rowgroup" colSpan={roles.length + 1}>
                      <span>{g}</span>
                    </th>
                  </tr>
                  {items
                    .filter((p) => p.group === g)
                    .map((p) => (
                      <tr key={p.key}>
                        <th scope="row" className={p.needs ? 'child' : ''}>
                          {p.label}
                        </th>
                        {roles.map(({ name: r }) => (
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
                  {roles.map(({ name: r }) => (
                    <td key={r}>
                      {menusOf(listOf(grant, r))
                        .filter((m) => m.on)
                        .map((m) => (
                          <div key={m.label}>{m.label}</div>
                        ))}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">{byDuty ? '全部取消' : '還原成預設'}</th>
                  {roles.map(({ name: r, locked }) => (
                    <td key={r}>
                      {!locked && (
                        <button
                          type="button"
                          className="btn quiet"
                          aria-label={byDuty ? `${r}全部取消` : `${r}還原成預設`}
                          onClick={() => reset(r)}
                        >
                          {byDuty ? '取消' : '還原'}
                        </button>
                      )}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}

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
          {[...new Set(changes.map((c) => c.r))].map((r) => (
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
