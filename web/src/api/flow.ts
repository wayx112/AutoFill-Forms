import { apiCall } from './client'
import type { Mark, MyRecordItem, OpenRecordData } from './types'
import type { RecordData } from '@/schemas/formSchema'

/**
 * 送審、審核、退回的呼叫都集中在這裡。
 * 後端改版後參數如果改成具名物件，只要改這個檔，畫面不用動。
 */

/** 後端 editNote、審核意見的字數上限，超過會被截掉 */
export const NOTE_MAX = 300
export const COMMENT_MAX = 1000

export interface SaveArgs {
  id?: string
  /** 打開時的版本；新的一份是空字串 */
  rev?: string
  no: string
  /** 哪個院區的；開新的一份時才有用 */
  campus?: string
  cycle?: string
  label?: string
  data: RecordData
  /** coedit＝審核的人代為修改 */
  action: 'draft' | 'submit' | 'coedit'
  note?: string
}

export const saveRecord = ({ note, rev = '', ...o }: SaveArgs) =>
  apiCall<OpenRecordData>('saveRecord', { ...o, rev, editNote: note || undefined })

export const approveRecord = (id: string, rev = '') =>
  apiCall<OpenRecordData>('reviewRecord', id, true, '', [], rev)

/** 一鍵審核：不用打開，一次核可多份；不能核可的會說明原因，不影響其他份 */
export interface ApproveManyResult {
  done: { id: string; status: string }[]
  skip: { id: string; code: string; msg: string }[]
}
export const approveMany = (items: { id: string; rev?: string }[]) =>
  apiCall<ApproveManyResult>('approveMany', { items: items.map(({ id, rev }) => ({ id, rev })) })

export const commentRecord = (id: string, text: string, rev = '') =>
  apiCall<OpenRecordData>('reviewRecord', id, 'comment', text, [], rev)

export const deleteRecord = (id: string, rev = '') => apiCall('deleteRecord', id, rev)

export function sendBackRecord(
  id: string,
  comment: string,
  marks: (Mark & { label: string })[],
  rev = '',
) {
  return apiCall<OpenRecordData>(
    'reviewRecord',
    id,
    false,
    comment,
    marks.map(({ label: _label, ...m }) => m),
    rev,
  )
}

export const myRecords = () => apiCall<MyRecordItem[]>('myRecords')
