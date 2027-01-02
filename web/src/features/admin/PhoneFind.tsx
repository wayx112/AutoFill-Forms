import { useId, useState, type ReactNode } from 'react'
import { Ask, Ic, Opt, Search } from '@/components/ui/kit'

export interface Choice {
  v: string
  t: string
  n: number
}

/** 篩選視窗裡的一組選項；第一個是「全部」 */
export function Pick({
  name,
  list,
  all,
  value,
  onChange,
}: {
  name: string
  list: Choice[]
  /** 不給就是沒有「全部」，一定要選一個 */
  all?: string
  value: string
  onChange: (v: string) => void
}) {
  const id = useId()
  return (
    <fieldset className="f" style={{ marginTop: 14 }}>
      <legend className="lab">{name}</legend>
      <div className="opts">
        {[...(all ? [{ v: '', t: all, n: 0 }] : []), ...list].map((c) => (
          <Opt
            key={c.v}
            type="radio"
            name={id}
            value={c.n ? `${c.t} ${c.n}` : c.t}
            checked={value === c.v}
            onChange={() => onChange(c.v)}
          />
        ))}
      </div>
    </fieldset>
  )
}

/** 手機、平板的管理清單上面：搜尋、篩選按鍵、一條膠囊，選了什麼寫在下面，按一下清除 */
export function PhoneFind({
  q,
  label,
  onQ,
  pills,
  title,
  picked,
  onClear,
  seen,
  children,
}: {
  q: string
  label: string
  onQ: (v: string) => void
  pills: ReactNode
  /** 篩選視窗的標題 */
  title: string
  /** 選了哪些條件，白話 */
  picked: string[]
  onClear: () => void
  /** 看幾位、看幾張 */
  seen: string
  /** 篩選視窗的內容 */
  children: ReactNode
}) {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <div className="findbar">
        <Search value={q} label={label} onChange={onQ} />
        <button type="button" className="btn big" onClick={() => setAsking(true)}>
          <Ic n="admin" />
          篩選
          {picked.length > 0 && <b className="tabular-nums">{picked.length}</b>}
        </button>
      </div>
      {pills}
      {picked.length > 0 && (
        <div className="acts" style={{ margin: '-4px 0 14px' }}>
          <button type="button" className="btn" aria-label={`清除篩選：${picked.join('、')}`} onClick={onClear}>
            {picked.join('、')}
            <Ic n="x" />
          </button>
        </div>
      )}
      {asking && (
        <Ask
          title={title}
          onClose={() => setAsking(false)}
          foot={
            <>
              <button type="button" className="btn" disabled={!picked.length} onClick={onClear}>
                清除
              </button>
              <button type="button" className="btn go" onClick={() => setAsking(false)}>
                {seen}
              </button>
            </>
          }
        >
          {children}
        </Ask>
      )}
    </>
  )
}
