import { useState } from 'react'
import type { FormConfigItem } from '@/api/types'
import { Empty, Ic, Pills, Row } from '@/components/ui/kit'
import { names } from '@/lib/format'
import { useWide } from '@/lib/useRoute'
import { useBeforePrint } from './FormsTable'
import { PhoneFind, Pick } from './PhoneFind'

/** 最常要處理的三種缺漏 */
const LACK: [string, string, (f: FormConfigItem) => boolean][] = [
  ['fill', '沒人填', (f) => !f.assignees.length],
  ['page', '沒填寫頁', (f) => !f.hasSchema],
  ['tpl', '沒範本', (f) => !f.tpl],
]

/** 手機、平板的表單設定清單：一張表一列，缺什麼直接寫出來 */
export function FormsPhone({
  list,
  found,
  q,
  onQ,
  cov,
  onCov,
  onOpen,
}: {
  list: FormConfigItem[]
  /** 有沒有符合搜尋 */
  found: (f: FormConfigItem) => boolean
  q: string
  onQ: (v: string) => void
  /** 看凱琳的表單 */
  cov: boolean
  onCov: (v: boolean) => void
  onOpen: (f: FormConfigItem) => void
}) {
  const [lack, setLack] = useState('')
  const [cycle, setCycle] = useState('')
  // 電腦版看不到這份清單，不用畫（篩選留著，平板轉回直的還在）；列印時紙張比較窄，用的是這一份
  const [paper, setPaper] = useState(false)
  useBeforePrint(() => setPaper(true))
  if (useWide() && !paper) return null
  const scope = list.filter((f) => f.sys !== cov)
  const base = scope.filter((f) => found(f) && (!cycle || f.cycles.includes(cycle)))
  const rows = base.filter((f) => LACK.find((x) => x[0] === lack)?.[2](f) ?? true)
  const cycles = [...new Set(scope.flatMap((f) => f.cycles))]
  const kai = list.filter((f) => !f.sys).length
  const show = (v: boolean) => {
    onCov(v)
    setCycle('')
  }

  return (
    <>
      <PhoneFind
        q={q}
        label="搜尋表單、人員、項次"
        onQ={onQ}
        title="篩選表單"
        picked={[cov && '凱琳的表單', cycle].filter((x): x is string => !!x)}
        onClear={() => show(false)}
        seen={`看 ${rows.length} 張`}
        pills={
          <Pills
            label="看缺什麼"
            value={lack}
            options={[
              { v: '', t: '全部', n: base.length },
              ...LACK.map(([v, t, is]) => ({ v, t, n: base.filter(is).length })),
            ]}
            onChange={setLack}
          />
        }
      >
        {(kai > 0 || cov) && (
          <Pick
            name="在哪裡填"
            list={[
              { v: 'here', t: '這個系統', n: list.length - kai },
              { v: 'kai', t: '凱琳', n: kai },
            ]}
            value={cov ? 'kai' : 'here'}
            onChange={(v) => show(v === 'kai')}
          />
        )}
        <Pick
          name="週期"
          all="所有週期"
          list={cycles.map((c) => ({ v: c, t: c, n: scope.filter((f) => f.cycles.includes(c)).length }))}
          value={cycle}
          onChange={setCycle}
        />
      </PhoneFind>
      {!rows.length ? (
        <Empty title={q.trim() ? `找不到「${q.trim()}」` : '沒有符合的表單'}>換個關鍵字，或清除篩選。</Empty>
      ) : (
        <ul className="rows card">
          {rows.map((f) => (
            <Row
              key={f.no}
              title={f.name}
              info={
                <>
                  <span>{[f.item, f.no].filter(Boolean).join('・')}</span>
                  <span>{f.schedText || f.cycles.join('、') || '沒設週期'}</span>
                  {!f.hasSchema ? <span className="st now">沒有填寫頁</span> : !f.ready && <span className="st now">停用中</span>}
                </>
              }
              onClick={() => onOpen(f)}
            >
              <span className="info">
                {f.assignees.length ? (
                  <span>填寫：{names(f.assignees)}</span>
                ) : (
                  <span className="st bad">
                    <Ic n="warn" />
                    沒有人填
                  </span>
                )}
                {f.reviewers.length > 0 && <span>審核：{names(f.reviewers)}</span>}
              </span>
            </Row>
          ))}
        </ul>
      )}
    </>
  )
}
