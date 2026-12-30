import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { apiCall, formatError } from '@/api/client'
import type { FormConfigItem, FormListItem, FormTag } from '@/api/types'
import { toast } from '@/components/ui/toast'

/** 標籤：這張表怎麼做。和後端 Data.gs 的 TAGS 一樣 */
export const TAGS: FormTag[] = ['凱琳', '填寫', '上傳']

export function Tag({ t }: { t?: FormTag }) {
  return t ? <span className="tag">{t}</span> : null
}

/** 直接在標籤上改，選了就存；不能改的人看到的是字 */
export function TagPick({ form: f, can }: { form: { no: string; name: string; tag?: FormTag }; can: boolean }) {
  const qc = useQueryClient()
  /** 正在存的那一個 */
  const [next, setNext] = useState<FormTag | null>(null)
  if (!f.tag || !can) return <Tag t={f.tag} />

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
    <select className="tag" aria-label={`標籤：${f.name}`} value={next || f.tag} disabled={!!next} onChange={(e) => void save(e.target.value as FormTag)}>
      {TAGS.map((t) => (
        <option key={t}>{t}</option>
      ))}
    </select>
  )
}
