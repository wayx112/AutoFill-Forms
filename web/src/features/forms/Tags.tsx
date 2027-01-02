import { createContext, useContext, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { apiCall, formatError } from '@/api/client'
import type { BootData, FormConfigItem, FormListItem, FormTag, TagColor } from '@/api/types'
import { Ask, Err } from '@/components/ui/kit'
import { toast } from '@/components/ui/toast'

/** 標籤：這張表怎麼做。和後端 Data.ts 的 TAGS 一樣 */
export const TAGS: FormTag[] = ['凱琳', '填寫', '上傳']

const COLORS: TagColor[] = ['灰', '紅', '橘', '黃', '綠', '藍', '紫', '粉']
/** 每種標籤的顏色（boot 的 opts.tagColors）；後端還是舊版時沒有，就都是灰的 */
export const TagColors = createContext<Record<FormTag, TagColor> | undefined>(undefined)

export function Tag({ t }: { t?: FormTag }) {
  const colors = useContext(TagColors)
  return t ? (
    <span className="tag" data-c={colors?.[t]}>
      {t}
    </span>
  ) : null
}

/** 直接在標籤上改，選了就存。只放在管理頁；表單中心和表單頁只看，用 Tag */
export function TagPick({ form: f }: { form: { no: string; name: string; tag?: FormTag } }) {
  const qc = useQueryClient()
  const colors = useContext(TagColors)
  /** 正在存的那一個 */
  const [next, setNext] = useState<FormTag | null>(null)
  if (!f.tag) return null

  async function save(tag: FormTag) {
    setNext(tag)
    try {
      const r = await apiCall<{ no: string; tag: FormTag }>('saveFormTag', { no: f.no, tag })
      // 開著的清單直接換上新的，不用重讀
      const put = <T extends { no: string }>(list?: T[]) => list?.map((x) => (x.no === r.no ? { ...x, tag: r.tag } : x))
      qc.setQueryData<FormListItem[]>(['listForms'], put)
      qc.setQueryData<FormConfigItem[]>(['listFormConfig'], put)
      await qc.invalidateQueries({ queryKey: ['openForm'] })
      toast.success(`標籤改成「${r.tag}」`)
    } catch (e) {
      toast.error(formatError(e))
    }
    setNext(null)
  }

  return (
    <select
      className="tag"
      data-c={colors?.[next || f.tag]}
      aria-label={`標籤：${f.name}`}
      value={next || f.tag}
      disabled={!!next}
      // 清單的一整列點了會打開設定，選標籤時不要
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => void save(e.target.value as FormTag)}
    >
      {TAGS.map((t) => (
        <option key={t}>{t}</option>
      ))}
    </select>
  )
}

/** 改三種標籤的顏色，全部表單一起換 */
export function TagColorsAsk({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient()
  const now = useContext(TagColors)
  const [picked, setPicked] = useState<Partial<Record<FormTag, TagColor>>>({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const of = (t: FormTag) => picked[t] || now?.[t] || '灰'

  async function save() {
    setBusy(true)
    setErr('')
    try {
      const { colors } = await apiCall<{ colors: Record<FormTag, TagColor> }>('saveTagColors', { colors: picked })
      qc.setQueriesData<BootData>({ queryKey: ['boot'] }, (b) => b && { ...b, opts: { ...b.opts, tagColors: colors } })
      toast.success('已換標籤顏色')
      onClose()
    } catch (e) {
      setErr(formatError(e))
      setBusy(false)
    }
  }

  return (
    <Ask
      title="標籤顏色"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn go" disabled={busy || TAGS.every((t) => of(t) === (now?.[t] || '灰'))} onClick={() => void save()}>
            {busy ? '儲存中…' : '儲存'}
          </button>
        </>
      }
    >
      {TAGS.map((t) => (
        <fieldset key={t} className="tagcolor" disabled={busy}>
          <legend>
            <span className="tag" data-c={of(t)}>
              {t}
            </span>
          </legend>
          {COLORS.map((c) => (
            <label key={c}>
              <input type="radio" name={`tag-${t}`} aria-label={`${c}色`} checked={of(t) === c} onChange={() => setPicked({ ...picked, [t]: c })} />
              <span data-c={c} />
            </label>
          ))}
        </fieldset>
      ))}
      {err && <Err>{err}</Err>}
    </Ask>
  )
}
