import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiCall, errorCode, formatError } from '@/api/client'
import { recordChanges, undoChange, undoInfo } from '@/api/undo'
import { Ask, Err, Ic, Row } from '@/components/ui/kit'
import { toast } from '@/components/ui/toast'
import { splitTarget, stampText } from '@/lib/format'
import { parseDiff } from './flow'
import { DiffList } from './RecordFlow'

/** 清單每一列右邊的「還原」；已經還原過的只寫字 */
export function UndoBtn({ done, label, onClick }: { done?: boolean; label: string; onClick: () => void }) {
  if (done) return <span className="redo">已還原</span>
  return (
    <button type="button" className="btn sm redo" aria-label={`還原：${label}`} onClick={onClick}>
      <Ic n="undo" />
      還原
    </button>
  )
}

/** 還原一次修改：先看會改回什麼，按了才真的改。操作紀錄和填寫頁共用 */
export function UndoAsk({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [moved, setMoved] = useState(false)
  const { data: u, error, isFetching, refetch } = useQuery({
    queryKey: ['undoInfo', id],
    queryFn: () => undoInfo(id),
    staleTime: Infinity,
    gcTime: 0,
  })

  async function go() {
    setBusy(true)
    try {
      const { retime } = await undoChange(id, u!.rev)
      // 提醒時間改回來了，Google 的排程也要跟著換
      const kept = retime ? await apiCall('installTriggers').then(() => true, () => false) : true
      if (kept) toast.success('已還原')
      else toast.error('已還原，但每日提醒的時間還沒換過來。請到「系統設定」的「每日排程」按「重新安裝」')
      onDone()
    } catch (e) {
      // 看的時候又有人改了：換成最新的，請他再看一次
      if (errorCode(e) === 'conflict') {
        setMoved(true)
        await refetch()
      } else toast.error(formatError(e))
      setBusy(false)
    }
  }

  const ok = !!u && !u.why && !error
  const lines = (u?.lines || []).map((x) => {
    const d = parseDiff(x.text)
    return typeof d === 'string' || !x.later ? d : { ...d, note: '之後又改過，還原會蓋掉後來的內容' }
  })
  return (
    <Ask
      title={u?.why || error ? '這次修改不能還原' : '還原這次修改？'}
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {u?.why || error ? '關閉' : '取消'}
          </button>
          {!u?.why && !error && (
            <button type="button" className="btn go" disabled={!ok || busy || isFetching} onClick={() => void go()}>
              {busy ? '還原中…' : '還原'}
            </button>
          )}
        </>
      }
    >
      {u && (
        <p className="sub">
          {[u.by, stampText(u.at), u.act].join('，')}
          <br />
          {splitTarget(u.target).filter(Boolean).join(' ')}
        </p>
      )}
      {!u && !error && <p className="sub">讀取中…</p>}
      {error && <Err>{formatError(error)}</Err>}
      {u?.why && <Err>{u.why}</Err>}
      {moved && ok && <Err>剛剛又有人改過，請再看一次。</Err>}
      {ok && (
        <>
          <DiffList list={u.more ? [...lines, `另外還有 ${u.more} 處`] : lines} words={['現在', '改回']} />
          {u.notes.map((t) => (
            <p key={t} className="sub" style={{ marginTop: 10 }}>
              {t}
            </p>
          ))}
          <p className="sub" style={{ marginTop: 10 }}>
            還原也會留下紀錄，之後可以再改回來。
          </p>
        </>
      )}
    </Ask>
  )
}

/** 填寫頁的「修改紀錄」：這一份每次改了什麼 */
export function ChangesAsk({ id, onClose, onUndone }: { id: string; onClose: () => void; onUndone: () => void }) {
  const [undo, setUndo] = useState('')
  const { data: list, error } = useQuery({
    queryKey: ['recordChanges', id],
    queryFn: () => recordChanges(id),
    gcTime: 0,
  })
  if (undo) return <UndoAsk id={undo} onClose={() => setUndo('')} onDone={onUndone} />
  return (
    <Ask
      title="修改紀錄"
      onClose={onClose}
      foot={
        <button type="button" className="btn" onClick={onClose}>
          關閉
        </button>
      }
    >
      {error ? (
        <Err>{formatError(error)}</Err>
      ) : !list ? (
        <p className="sub">讀取中…</p>
      ) : !list.length ? (
        <p className="sub">還沒有紀錄。之後每次存檔、送審和審核都會記在這裡，保留 180 天。</p>
      ) : (
        <ul className="rows dense turns">
          {list.map((x) => (
            <Row
              key={x.id}
              title={
                <>
                  {x.by}
                  <span className="job">{x.act}</span>
                </>
              }
              info={x.what}
            >
              <span className="when">{stampText(x.at)}</span>
              {(x.done || x.can) && <UndoBtn done={x.done} label={`${x.by}${x.act}`} onClick={() => setUndo(x.id)} />}
            </Row>
          ))}
        </ul>
      )}
    </Ask>
  )
}
