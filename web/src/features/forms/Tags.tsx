import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { apiCall, formatError } from '@/api/client'
import type { FormConfigItem, FormListItem } from '@/api/types'
import { Err, Foot, Ic } from '@/components/ui/kit'
import { ModalShell } from '@/components/ui/Sheet'
import { toast } from '@/components/ui/toast'

/** 後端（Data.gs 的 TAG_MAX、TAG_LEN）一樣的上限 */
const MAX = 10
const LEN = 20

/** 打到一半的也算：沒按「加入」就按「儲存」，不會不見 */
export interface TagDraft {
  tags: string[]
  text: string
}
export const tagDraft = (tags: string[] = []): TagDraft => ({ tags, text: '' })

const has = (list: string[], t: string) => list.some((x) => x.toLowerCase() === t.toLowerCase())
/** 打的字換成標籤；一次可以打好幾個，用頓號或逗號隔開 */
export const tagsIn = ({ tags, text }: TagDraft) =>
  text
    .split(/[、,，;；\n]+/)
    .map((x) => x.replace(/^[\s#＃]+/, '').trim())
    .reduce((out, t) => (t && !has(out, t) ? [...out, t] : out), tags)

/** 全部表單用過的標籤和張數，用得多的在前 */
export function countTags(forms: { tags?: string[] }[]): [tag: string, n: number][] {
  const n = new Map<string, [string, number]>()
  forms.forEach((f) =>
    f.tags?.forEach((t) => {
      const k = t.toLowerCase()
      n.set(k, [n.get(k)?.[0] ?? t, (n.get(k)?.[1] || 0) + 1])
    }),
  )
  return [...n.values()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-TW'))
}

export function Tags({ list }: { list?: string[] }) {
  if (!list?.length) return null
  return (
    <span className="tags">
      {list.map((t) => (
        <span key={t}>{t}</span>
      ))}
    </span>
  )
}

/** 標籤欄位：拿掉、打新的、點以前用過的 */
export function TagField({
  value,
  used,
  onChange,
}: {
  value: TagDraft
  /** 別張表用過的 */
  used: string[]
  onChange: (next: TagDraft) => void
}) {
  const { tags, text } = value
  const add = () => onChange(tagDraft(tagsIn(value)))
  const kw = text.trim().toLowerCase()
  const more = used.filter((t) => !has(tags, t) && t.toLowerCase().includes(kw)).slice(0, 12)
  return (
    <div className="flex flex-col gap-2" role="group" aria-label="標籤">
      {tags.length > 0 && (
        <div className="chips">
          {tags.map((t) => (
            <span key={t} className="chip">
              {t}
              <button
                type="button"
                aria-label={`拿掉標籤 ${t}`}
                data-edit=""
                onClick={() => onChange({ tags: tags.filter((x) => x !== t), text })}
              >
                <Ic n="x" />
              </button>
            </span>
          ))}
        </div>
      )}
      {tags.length < MAX ? (
        <div className="flex items-center gap-2">
          <input
            className="af-input min-w-0 flex-1"
            aria-label="新標籤"
            placeholder="打一個標籤，例：評鑑"
            maxLength={LEN * 3}
            value={text}
            onChange={(e) => onChange({ tags, text: e.target.value })}
            onKeyDown={(e) => {
              // 注音選字時按的 Enter 不算（Safari 選完字那一下 isComposing 已經是 false，要看 229）
              if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return
              e.preventDefault()
              add()
            }}
          />
          <button type="button" className="btn big" disabled={!text.trim()} data-edit="" onClick={add}>
            加入
          </button>
        </div>
      ) : (
        <span className="note">最多 {MAX} 個，要加新的請先拿掉一個。</span>
      )}
      {more.length > 0 && tags.length < MAX && (
        <div className="chips" aria-label="用過的標籤" role="group">
          <span className="note">用過的</span>
          {more.map((t) => (
            <button key={t} type="button" className="btn tagadd" aria-label={`加上標籤 ${t}`} data-edit="" onClick={() => onChange(tagDraft([...tags, t]))}>
              <Ic n="plus" />
              {t}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** 只改標籤的小視窗。存好之後，開著的清單直接換上新的，不用重讀 */
export function TagSheet({
  form,
  used,
  onClose,
  onSaved,
}: {
  form: { no: string; name: string; tags?: string[] }
  used: string[]
  onClose: () => void
  onSaved?: (tags: string[]) => void
}) {
  const qc = useQueryClient()
  const [draft, setDraft] = useState(() => tagDraft(form.tags))
  /** 打開時的樣子：後端只套用這次加的和拿掉的，別人同時加的會留著 */
  const [was] = useState(form.tags || [])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function save() {
    setBusy(true)
    setErr('')
    try {
      const { no, tags } = await apiCall<{ no: string; tags: string[] }>('saveFormTags', { no: form.no, tags: tagsIn(draft), was })
      const put = <T extends { no: string }>(list?: T[]) => list?.map((f) => (f.no === no ? { ...f, tags } : f))
      qc.setQueryData<FormListItem[]>(['listForms'], put)
      qc.setQueryData<FormConfigItem[]>(['listFormConfig'], put)
      void qc.invalidateQueries({ queryKey: ['openForm'] })
      toast.success('已儲存標籤')
      onSaved?.(tags)
      onClose()
    } catch (e) {
      setErr(formatError(e))
      setBusy(false)
    }
  }

  return (
    <ModalShell title="標籤" onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <p className="note m-0">{form.name}</p>
        <TagField value={draft} used={used} onChange={setDraft} />
        {err && <Err>{err}</Err>}
        <Foot>
          <button type="button" className="btn big" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn go big" disabled={busy}>
            {busy ? '儲存中…' : '儲存'}
          </button>
        </Foot>
      </form>
    </ModalShell>
  )
}
