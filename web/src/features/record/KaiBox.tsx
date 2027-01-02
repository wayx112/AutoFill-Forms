import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { errorCode, formatError } from '@/api/client'
import { deleteRecord, saveRecord } from '@/api/flow'
import type { Kai } from '@/api/types'
import { Ask, Ic } from '@/components/ui/kit'
import { toast } from '@/components/ui/toast'
import { periodText, stampText } from '@/lib/format'

/** 後端「確認」的狀態字 */
export const KAI_DONE = '確認'

interface KaiBoxProps {
  /** 同一頁還有其他期時，寫明現在確認的是哪一期 */
  title?: string
  form: { no: string; name: string; event?: boolean }
  kai: Kai
  /** 要確認的那一期；還沒確認過就沒有 id */
  rec: { id?: string; rev?: string; campus?: string; cycle?: string; label?: string; status?: string; byName?: string; submitted?: string }
  canFill: boolean
  canDel?: boolean
  /** 確認或取消之後 */
  onDone: () => void
}

/** 資料在凱琳系統的表單：打開連結去做，做完回到這裡按「確認完成」 */
export function KaiBox({ title, form: f, kai, rec: r, canFill, canDel, onDone }: KaiBoxProps) {
  const qc = useQueryClient()
  /** 打開過凱琳了：換成「確認完成」是主要的按鍵 */
  const [opened, setOpened] = useState(false)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const done = r.status === KAI_DONE

  async function run(job: () => Promise<unknown>, said: string) {
    setBusy(true)
    try {
      await job()
      toast.success(said)
    } catch (e) {
      // 同一期別人先按了，或已經被取消了：換成最新的狀態就好
      if (!['conflict', 'no_rec'].includes(errorCode(e))) return toast.error(formatError(e))
      toast.info('剛剛有人先改過了，已經換成最新的狀態')
    } finally {
      setBusy(false)
      setAsking(false)
    }
    setOpened(false)
    for (const k of ['myTodo', 'overview', 'openForm', 'myRecords']) void qc.invalidateQueries({ queryKey: [k] })
    onDone()
  }

  const confirm = () =>
    run(
      () =>
        saveRecord({
          id: r.id,
          rev: r.rev,
          no: f.no,
          campus: r.campus,
          cycle: r.cycle,
          label: r.label,
          data: { done: ['已完成'] },
          action: 'submit',
        }),
      `「${f.name}」已確認完成`,
    )
  const cancel = () => run(() => deleteRecord(r.id!, r.rev), '已取消確認')

  return (
    <section className="card see kai" aria-label="在凱琳系統做">
      {title && <h2 className="t2">{title}</h2>}
      <p>
        {done
          ? `${r.byName}已確認完成${r.submitted ? `，${stampText(r.submitted)}` : ''}。`
          : !canFill
            ? '這張表在凱琳系統做，負責的人做完會在這裡確認。'
            : opened
              ? '在凱琳做完了嗎？按「確認完成」就好。'
              : '這張表在凱琳系統做。做完回到這一頁，按「確認完成」。'}
      </p>
      {kai.fn && <p className="sub">凱琳的功能：{kai.fn}</p>}
      <div className="acts">
        <a
          className={canFill && !opened && !done ? 'btn go' : 'btn'}
          href={kai.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setOpened(true)}
        >
          打開凱琳
        </a>
        {canFill && !done && (
          <button type="button" className={opened ? 'btn go' : 'btn'} disabled={busy} onClick={() => void confirm()}>
            <Ic n="ok" />
            {busy ? '傳送中…' : '確認完成'}
          </button>
        )}
        {done && canDel && (
          <button type="button" className="btn quiet warn" onClick={() => setAsking(true)}>
            取消確認
          </button>
        )}
      </div>
      {asking && (
        <Ask
          title="取消這次確認？"
          onClose={() => setAsking(false)}
          foot={
            <>
              <button type="button" className="btn" onClick={() => setAsking(false)}>
                先不要
              </button>
              <button type="button" className="btn warn" disabled={busy} onClick={() => void cancel()}>
                {busy ? '取消中…' : '取消確認'}
              </button>
            </>
          }
        >
          <p className="sub">
            「{f.name}」{periodText(r.label)}會變回還沒確認，之後可以再按一次。凱琳裡的資料不會動到。
          </p>
        </Ask>
      )}
    </section>
  )
}
