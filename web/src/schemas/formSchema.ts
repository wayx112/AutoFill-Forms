import { z } from 'zod'

export const FIELD_TYPES = [
  'text',
  'textarea',
  'number',
  'date',
  'time',
  'radio',
  'checks',
  'select',
  'staff',
  'files',
  'note',
  'checklist',
  'table',
] as const

export type FieldType = (typeof FIELD_TYPES)[number]

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: '單行文字',
  textarea: '多行文字',
  number: '數字（可加單位）',
  date: '日期',
  time: '時間',
  radio: '單選按鈕',
  checks: '多選核取',
  select: '下拉選單',
  staff: '選擇同仁',
  files: '附件（照片／PDF）',
  note: '說明文字',
  checklist: '檢查表（逐項檢核）',
  table: '表格（固定列或可加列）',
}

export const ShowCondSchema = z.object({
  k: z.string().min(1),
  eq: z.string().optional(),
  in: z.array(z.string()).optional(),
})

export const ChecklistItemSchema = z.object({
  k: z.string().min(1, '項目代號不可空白'),
  g: z.string().optional(),
  label: z.string().min(1, '項目名稱不可空白'),
})

export const TableColSchema = z.object({
  k: z.string().min(1, '欄代號不可空白'),
  label: z.string().min(1, '欄名不可空白'),
  type: z.enum(['text', 'number', 'date', 'time', 'select']).optional().default('text'),
  options: z.array(z.string()).optional(),
  tap: z.boolean().optional(),
  req: z.boolean().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  int: z.boolean().optional(),
  maxLen: z.number().int().positive().optional(),
  digits: z.boolean().optional(),
  pattern: z.string().optional(),
  patternMsg: z.string().optional(),
})

export const FieldDefSchema = z.object({
  k: z.string().min(1, '欄位代號不可空白'),
  label: z.string().default(''),
  type: z.enum(FIELD_TYPES).optional().default('text'),
  req: z.boolean().optional(),
  wide: z.boolean().optional(),
  /** 已停用：不顯示於填寫頁、不檢查必填與規則；資料保留，可復原。 */
  off: z.boolean().optional(),
  hint: z.string().optional(),
  text: z.string().optional(),
  unit: z.string().optional(),
  auto: z.enum(['me', 'today', 'now']).optional(),
  multi: z.boolean().optional(),
  options: z.array(z.string()).optional(),
  noteOn: z.string().optional(),
  items: z.array(ChecklistItemSchema).optional(),
  cols: z.array(TableColSchema).optional(),
  rows: z.array(z.string()).optional(),
  add: z.boolean().optional(),
  show: ShowCondSchema.optional(),
  min: z.union([z.number(), z.string()]).optional(),
  max: z.union([z.number(), z.string()]).optional(),
  int: z.boolean().optional(),
  maxLen: z.number().int().positive().optional(),
  digits: z.boolean().optional(),
  pattern: z.string().optional(),
  patternMsg: z.string().optional(),
})

export const SectionDefSchema = z.object({
  title: z.string().min(1, '區段名稱不可空白'),
  fields: z.array(FieldDefSchema),
})

export const FormSchemaZ = z
  .object({
    monthExport: z.boolean().optional(),
    summary: z.array(z.string()).optional(),
    periodKey: z.string().optional(),
    /** 已配發過的最大 f 編號：刪除（或停用後永久刪除）的代號不再重用，避免舊回覆錯配到新欄位。 */
    keySeq: z.number().int().nonnegative().optional(),
    sections: z.array(SectionDefSchema).min(1, '至少需要一個區段'),
  })
  .superRefine((schema, ctx) => {
    const keys = new Set<string>()
    schema.sections.forEach((sec, si) => {
      sec.fields.forEach((fd, fi) => {
        if (keys.has(fd.k)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `欄位代號「${fd.k}」重複（第 ${si + 1} 區段第 ${fi + 1} 欄）`,
            path: ['sections', si, 'fields', fi, 'k'],
          })
        }
        keys.add(fd.k)
        if (fd.pattern) {
          try {
            new RegExp(fd.pattern)
          } catch {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `欄位「${fd.label || fd.k}」的正規表示式格式有誤`,
              path: ['sections', si, 'fields', fi, 'pattern'],
            })
          }
        }
      })
    })
  })

export type ShowCond = z.infer<typeof ShowCondSchema>
export type ChecklistItem = z.infer<typeof ChecklistItemSchema>
export type TableCol = z.infer<typeof TableColSchema>
export type FieldDef = z.infer<typeof FieldDefSchema>
export type SectionDef = z.infer<typeof SectionDefSchema>
export type FormSchema = z.infer<typeof FormSchemaZ>

export type RecordData = Record<string, unknown>

const SYM_RE = /^[✓✔○◯×✕✗XVv△－-]$/

export function isSymCol(c: TableCol): boolean {
  return c.type === 'select' && Array.isArray(c.options) && c.options.length > 0 && c.options.every((o) => SYM_RE.test(o))
}

export function isTapCol(c: TableCol): boolean {
  return c.type === 'select' && (!!c.tap || isSymCol(c))
}

export function isSegCol(c: TableCol): boolean {
  return c.type === 'select' && !isTapCol(c) && (c.options?.length ?? 0) <= 5
}

/** 下一個可用的 f 編號（大於已用過的最大編號與 keySeq，故已刪除的代號不會再出現）。 */
export function nextFieldNumber(schema: { keySeq?: number; sections: { fields: { k: string }[] }[] }): number {
  let max = schema.keySeq ?? 0
  schema.sections.forEach((s) =>
    s.fields.forEach((f) => {
      const m = /^f(\d+)$/.exec(f.k)
      if (m) max = Math.max(max, Number(m[1]))
    }),
  )
  return max + 1
}

export function isFieldShown(fd: FieldDef, data: RecordData): boolean {
  if (fd.off) return false
  if (!fd.show) return true
  const v = data[fd.show.k]
  const want = fd.show.in || (fd.show.eq !== undefined ? [fd.show.eq] : [])
  return Array.isArray(v) ? v.some((x) => want.includes(String(x))) : want.includes(String(v ?? ''))
}

export function isEmptyVal(v: unknown): boolean {
  if (v == null || v === '') return true
  if (Array.isArray(v)) return v.length === 0
  if (typeof v === 'object') return Object.keys(v as object).length === 0
  return false
}

export function badOptionOf(fd: FieldDef): string {
  return fd.noteOn || fd.options?.[1] || '異常'
}

export function isFieldRequired(fd: FieldDef, allReq = false): boolean {
  return !!fd.req || (allReq && fd.type !== 'note' && fd.type !== 'files' && !/備[註注]/.test(fd.label || ''))
}

export function fieldRuleMessage(fd: FieldDef, v: unknown, today: string): string {
  if (isEmptyVal(v) || fd.type === 'note' || fd.type === 'files') return ''
  const lab = `「${fd.label}」`
  if (fd.type === 'number') {
    const n = Number(v)
    if (!Number.isFinite(n)) return `${lab}要填數字`
    if (fd.int && !Number.isInteger(n)) return `${lab}只能填整數`
    if (fd.min != null && fd.min !== '' && n < Number(fd.min)) return `${lab}不能小於 ${fd.min}`
    if (fd.max != null && fd.max !== '' && n > Number(fd.max)) return `${lab}不能大於 ${fd.max}`
    return ''
  }
  if (fd.type === 'date' && typeof v === 'string') {
    const lo = fd.min === 'today' ? today : String(fd.min || '')
    const hi = fd.max === 'today' ? today : String(fd.max || '')
    if (lo && v < lo) return `${lab}不能早於 ${lo}`
    if (hi && v > hi) return `${lab}不能晚於 ${hi}`
    return ''
  }
  if (typeof v !== 'string') return ''
  if (fd.maxLen && [...v].length > fd.maxLen) return `${lab}最多 ${fd.maxLen} 字`
  if (fd.digits && !/^\d+$/.test(v)) return `${lab}只能填數字`
  if (fd.pattern) {
    try {
      if (!new RegExp(fd.pattern).test(v)) return fd.patternMsg || `${lab}格式不對`
    } catch {
      return ''
    }
  }
  return ''
}

export function tableRuleMessages(fd: FieldDef, data: RecordData, today: string): string[] {
  const out: string[] = []
  const v = data[fd.k]
  if (!v || typeof v !== 'object' || !fd.cols) return out
  const rows: [string, Record<string, unknown>][] = fd.rows
    ? fd.rows.map((name, i) => [name, ((v as Record<number, Record<string, unknown>>)[i] || {})])
    : (Array.isArray(v) ? v : []).map((r, i) => [`第 ${i + 1} 列`, (r || {}) as Record<string, unknown>])

  rows.forEach(([name, row]) => {
    fd.cols?.forEach((c) => {
      if (c.req && isEmptyVal(row[c.k])) {
        out.push(`「${fd.label}・${name}・${c.label}」必填`)
        return
      }
      if (isTapCol(c) || isSegCol(c) || c.type === 'select' || c.type === 'date' || c.type === 'time') return
      const msg = fieldRuleMessage(
        {
          k: c.k,
          label: `${fd.label}・${name}・${c.label}`,
          type: c.type === 'number' ? 'number' : 'text',
          min: c.min,
          max: c.max,
          int: c.int,
          maxLen: c.maxLen,
          digits: c.digits,
          pattern: c.pattern,
          patternMsg: c.patternMsg,
        },
        row[c.k],
        today,
      )
      if (msg) out.push(msg)
    })
  })
  return out
}

export interface RecordCheckResult {
  done: number
  total: number
  probs: { k: string; row?: string; text: string }[]
  flags: { label: string; note: string }[]
}

export function checkRecordData(
  schema: FormSchema,
  data: RecordData,
  opts: { today: string; allReq?: boolean },
): RecordCheckResult {
  let done = 0
  let total = 0
  const probs: { k: string; row?: string; text: string }[] = []
  const flags: { label: string; note: string }[] = []

  schema.sections.forEach((sec) => {
    sec.fields.forEach((fd) => {
      if (!isFieldShown(fd, data) || fd.type === 'note') return
      if (fd.type === 'checklist') {
        const valMap = (data[fd.k] || {}) as Record<string, { v?: string; note?: string }>
        const bad = badOptionOf(fd)
        ;(fd.items || []).forEach((it) => {
          const entry = valMap[it.k] || {}
          if (entry.v === bad) flags.push({ label: it.label, note: entry.note || '' })
          if (!isFieldRequired(fd, opts.allReq)) return
          total++
          if (!entry.v) {
            probs.push({ k: fd.k, row: `${fd.k}:${it.k}`, text: `「${it.label}」還沒選結果` })
          } else {
            done++
            if (fd.noteOn && entry.v === fd.noteOn && !String(entry.note || '').trim()) {
              probs.push({ k: fd.k, row: `${fd.k}:${it.k}`, text: `「${it.label}」選了${fd.noteOn}，請寫說明` })
            }
          }
        })
        return
      }
      if (fd.type === 'table') {
        tableRuleMessages(fd, data, opts.today).forEach((m) => probs.push({ k: fd.k, text: m }))
      }
      const rm = fieldRuleMessage(fd, data[fd.k], opts.today)
      if (rm) probs.push({ k: fd.k, text: rm })
      if (!isFieldRequired(fd, opts.allReq)) return
      total++
      if (isEmptyVal(data[fd.k])) {
        probs.push({ k: fd.k, text: `「${fd.label}」必填` })
      } else {
        done++
      }
    })
  })

  return { done, total, probs, flags }
}

/** 產生 Word／Excel 輸出範本可直接貼上的佔位符清單 */
export function extractPlaceholders(schema: FormSchema): { token: string; desc: string }[] {
  const list: { token: string; desc: string }[] = [
    { token: '{{表單名稱}}', desc: '表單標題' },
    { token: '{{期別}}', desc: '填寫期別或日期' },
    { token: '{{填寫人}}', desc: '填寫同仁姓名' },
    { token: '{{審核人}}', desc: '審核主管姓名' },
  ]
  schema.sections.forEach((sec) => {
    sec.fields.forEach((fd) => {
      if (fd.type === 'note') return
      if (fd.type === 'checklist') {
        ;(fd.items || []).forEach((it) => {
          list.push({ token: `{{${fd.k}.${it.k}}}`, desc: `${fd.label}：${it.label}（結果）` })
          list.push({ token: `{{${fd.k}.${it.k}.note}}`, desc: `${fd.label}：${it.label}（說明）` })
        })
      } else if (fd.type === 'table') {
        list.push({ token: `{{${fd.k}}}`, desc: `${fd.label}（整張表格自動填入）` })
      } else {
        list.push({ token: `{{${fd.k}}}`, desc: `${sec.title} · ${fd.label}` })
      }
    })
  })
  return list
}
