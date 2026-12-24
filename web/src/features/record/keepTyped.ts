import type { RecordData } from '@/schemas/formSchema'

/** 存檔途中又填了別的：動過的欄位留著，其他用後端存好的 */
export function keepTyped(sent: RecordData, now: RecordData, saved: RecordData): RecordData {
  const out = { ...saved }
  for (const k of Object.keys(now)) if (now[k] !== sent[k]) out[k] = now[k]
  return out
}
