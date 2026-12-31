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
    /** 不輸出檔案：紀錄頁沒有「輸出」，表單設定也沒有「預設輸出格式」 */
    noExport: z.boolean().optional(),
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
        const miss = !fd.label.trim() && fd.type !== 'note'
          ? ['label', '標題不可空白']
          : ['radio', 'checks', 'select', 'checklist'].includes(fd.type) && !fd.options?.some((o) => o.trim())
            ? ['options', '至少要有一個選項']
            : fd.type === 'table' && !fd.cols?.length
              ? ['cols', '表格至少要有一欄']
              : null
        if (miss) {
          const at = `第 ${si + 1} 區段「${sec.title}」第 ${fi + 1} 欄${fd.label.trim() && `「${fd.label}」`}`
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${at}：${miss[1]}`, path: ['sections', si, 'fields', fi, miss[0]] })
        }
        if (fd.pattern) {
          if (!safePattern(fd.pattern)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `欄位「${fd.label || fd.k}」的正規表示式格式有誤或過於複雜`,
              path: ['sections', si, 'fields', fi, 'pattern'],
            })
          }
        }
      })
    })
  })

const PROPS: Record<string, string> = {
  k: '代號', label: '名稱', type: '類型', title: '名稱', g: '組別', options: '選項', items: '檢查項目', cols: '表格的欄',
  rows: '固定列', fields: '欄位', sections: '區段', req: '必填', wide: '整行寬度', off: '停用', hint: '提示', text: '說明文字',
  unit: '單位', auto: '自動帶入', multi: '可選多位', noteOn: '要寫原因的選項', show: '顯示條件', eq: '等於', in: '其中之一',
  min: '最小值', max: '最大值', int: '只能整數', maxLen: '字數上限', digits: '只能數字', pattern: '格式規則',
  patternMsg: '格式提醒', tap: '點選', add: '可加列', summary: '摘要欄位', periodKey: '期別欄位', monthExport: '月彙整', noExport: '不輸出檔案',
}
const KINDS: Record<string, string> = {
  string: '文字', number: '數字', integer: '整數', boolean: ' true 或 false', array: '清單（[ ]）', object: '一組設定（{ }）',
}

/** 檢查不過的原因換成中文，並指出是哪一區段、哪一欄 */
function issueText(x: z.ZodIssue, raw: unknown): string {
  if (x.code === 'custom') return x.message
  let at: unknown = raw
  let where = ''
  let prop = ''
  x.path.forEach((key, i) => {
    at = (at as Record<string | number, unknown> | undefined)?.[key]
    if (typeof key === 'string') return void (prop = PROPS[key] || key)
    const o = at as { title?: unknown; label?: unknown } | undefined
    const name = o?.title || o?.label
    const unit = { sections: '區段', fields: '欄', items: '個檢查項目', cols: '格' }[String(x.path[i - 1])]
    where += unit ? `第 ${key + 1} ${unit}${name ? `「${String(name)}」` : ''}` : `的${prop}第 ${key + 1} 個`
    prop = ''
  })
  const head = [where, prop && `${where ? '的' : ''}${prop}`].join('') || '欄位設定'
  // 上面自己寫的提醒已經是中文
  if (/[\u4e00-\u9fff]/.test(x.message)) return where ? `${where}：${x.message}` : x.message
  if (x.code === 'invalid_enum_value') {
    const can = x.options.map((o) => (FIELD_TYPE_LABELS[o as FieldType] ? `${o}（${FIELD_TYPE_LABELS[o as FieldType]}）` : o))
    return `${head}不能是「${x.received}」，可以用 ${can.join('、')}`
  }
  if (x.code === 'invalid_type') return x.received === 'undefined' ? `${head}沒有填` : `${head}要是${KINDS[x.expected] || x.expected}`
  return `${head}的格式不對`
}

/** 欄位設定檢查不過時要顯示的話；問題很多時先列三個 */
export function schemaErrorText(err: z.ZodError, raw: unknown): string {
  const list = [...new Set(err.issues.map((x) => issueText(x, raw)))]
  return list.slice(0, 3).join('；') + (list.length > 3 ? `；另外還有 ${list.length - 3} 個地方要改` : '')
}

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

/** 檢查正規表示式是否安全（長度上限 120、禁止巢狀量詞與反向參照，避免 ReDoS）。 */
export function safePattern(p: string): RegExp | null {
  if (!p || p.length > 120) return null
  if (/\\[1-9]/.test(p) || /([+*]|\{\d+,?\d*\})\s*\)[+*?{]/.test(p) || /\([^)]*\|[^)]*\)[+*]|\([^)]*[+*][^)]*\)[+*?{]/.test(p)) return null
  try {
    return new RegExp(p)
  } catch {
    return null
  }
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
    const re = safePattern(fd.pattern)
    if (re && !re.test(v)) return fd.patternMsg || `${lab}格式不對`
  }
  return ''
}

/** 檢查項目的名稱：同一組只有一項時用組名就夠 */
export function itemLabel(fd: FieldDef, it: ChecklistItem): string {
  if (!it.g) return it.label
  return (fd.items || []).filter((x) => x.g === it.g).length > 1 ? `${it.g}：${it.label}` : it.g
}

export type TableRow = Record<string, unknown>

/** 表格的每一列：固定列用列號當代號；可加列的有 _id 就用 _id，沒有才用列號 */
export function tableRows(fd: FieldDef, v: unknown): { id: string; name: string; row: TableRow }[] {
  if (fd.rows?.length) {
    const map = (v && typeof v === 'object' ? v : {}) as Record<number, TableRow>
    return fd.rows.map((name, i) => ({ id: String(i), name, row: map[i] || {} }))
  }
  return (Array.isArray(v) ? (v as TableRow[]) : []).map((r, i) => ({
    id: r?._id ? String(r._id) : String(i),
    name: `第 ${i + 1} 筆`,
    row: r || {},
  }))
}

export const isBlankRow = (fd: FieldDef, row: TableRow) => (fd.cols || []).every((c) => isEmptyVal(row[c.k]))

function cellMessage(c: TableCol, v: unknown, today: string): string {
  if (['select', 'date', 'time'].includes(c.type)) return ''
  return fieldRuleMessage(
    { ...c, type: c.type === 'number' ? 'number' : 'text' },
    v,
    today,
  )
}

/** 送審前整理：整張都空的表格、整列都空的列不送，免得後端當成有填 */
export function cleanForSubmit(schema: FormSchema, data: RecordData): RecordData {
  const out = { ...data }
  schema.sections.forEach((s) =>
    s.fields.forEach((fd) => {
      if (fd.type !== 'table') return
      const rows = tableRows(fd, data[fd.k])
      if (rows.every((r) => isBlankRow(fd, r.row))) delete out[fd.k]
      else if (!fd.rows?.length) out[fd.k] = rows.filter((r) => !isBlankRow(fd, r.row)).map((r) => r.row)
    }),
  )
  return out
}

/** 欄位、檢查項目或表格的一列在畫面上的代號 */
export const posId = (k: string, sub?: string | number) => (sub == null ? k : `${k}:${sub}`)

export interface CheckItem {
  /** 第幾個區段 */
  si: number
  pos: string
  text: string
  msg: string
  done: boolean
  /** 不是必填，但內容不符規定 */
  extra?: boolean
}

/** 逐項檢查：檢查表每一項、必填表格每一列各算一格，畫面能直接跳過去 */
export function checkItems(
  schema: FormSchema,
  data: RecordData,
  opts: { today: string; allReq?: boolean },
): CheckItem[] {
  const out: CheckItem[] = []
  const bare = (label: string, m: string) => m.replace(`「${label}」`, '')

  schema.sections.forEach((sec, si) =>
    sec.fields.forEach((fd) => {
      if (fd.type === 'note' || !isFieldShown(fd, data)) return
      const req = isFieldRequired(fd, opts.allReq)
      const v = data[fd.k]

      if (fd.type === 'checklist') {
        if (!req) return
        const map = (v || {}) as Record<string, { v?: string; note?: string }>
        ;(fd.items || []).forEach((it) => {
          const x = map[it.k] || {}
          const noNote = !!fd.noteOn && x.v === fd.noteOn && !String(x.note || '').trim()
          out.push({
            si,
            pos: posId(fd.k, it.k),
            text: itemLabel(fd, it),
            msg: x.v ? `請寫${fd.noteOn}的原因` : '還沒選',
            done: !!x.v && !noNote,
          })
        })
        return
      }

      if (fd.type === 'table') {
        const fixed = !!fd.rows?.length
        const rows = tableRows(fd, v)
        const used = rows.filter((r) => !isBlankRow(fd, r.row))
        const must = (fd.cols || []).filter((c) => c.req)
        const perRow = req && fixed && must.length > 0
        if (req && !perRow) {
          out.push({ si, pos: fd.k, text: fd.label, msg: fixed ? '還沒填' : '至少要有一筆', done: used.length > 0 })
        }
        // 固定列的表只要填了其中一格，每一列的必填格都要填；可加列的只看有填的列
        const look = fixed ? (perRow || used.length ? rows : []) : used
        look.forEach((r) => {
          const left = must.filter((c) => isEmptyVal(r.row[c.k]))
          if (perRow || left.length) {
            out.push({
              si,
              pos: posId(fd.k, r.id),
              text: fixed ? r.name : `${fd.label}${r.name}`,
              msg: left.length === must.length ? '還沒填' : `還差${left.map((c) => c.label).join('、')}`,
              done: !left.length,
              extra: !perRow,
            })
          }
          ;(fd.cols || []).forEach((c) => {
            const m = cellMessage(c, r.row[c.k], opts.today)
            if (m) out.push({ si, pos: posId(fd.k, r.id), text: `${r.name}，${c.label}`, msg: bare(c.label, m), done: false, extra: true })
          })
        })
        return
      }

      const empty = isEmptyVal(v)
      const rule = fieldRuleMessage(fd, v, opts.today)
      if (rule) out.push({ si, pos: fd.k, text: fd.label, msg: bare(fd.label, rule), done: false, extra: !req })
      else if (req) {
        out.push({
          si,
          pos: fd.k,
          text: fd.label,
          msg: ['radio', 'checks', 'select', 'staff'].includes(fd.type) ? '還沒選' : fd.type === 'files' ? '還沒加檔案' : '還沒填',
          done: !empty,
        })
      }
    }),
  )
  return out
}

const BAD_PICK = /^(有?異常|有?不合格|有?不符合|不通過|部分通過|未改善|不確實|未確實|不良)/

/** 內容裡的異常，審核的人先看這些。規則要和後端 Data.gs 的 badItems_ 一樣（審核清單、一鍵審核用那一份） */
export function badItems(schema: FormSchema, data: RecordData): string[] {
  // 檢查表和表格都沒有異常時，才看單選題有沒有選「有異常」「不通過」這類，免得同一件事列兩次
  const picks: string[] = []
  const list = schema.sections.flatMap((s) =>
    s.fields.flatMap((fd) => {
      if (!isFieldShown(fd, data)) return []
      if ((fd.type === 'radio' || fd.type === 'select') && BAD_PICK.test(String(data[fd.k] ?? ''))) {
        picks.push(`${fd.label}，${String(data[fd.k])}`)
      }
      if (fd.type === 'checklist') {
        const map = (data[fd.k] || {}) as Record<string, { v?: string; note?: string }>
        return (fd.items || [])
          .filter((it) => map[it.k]?.v === badOptionOf(fd))
          .map((it) => `${itemLabel(fd, it)}${map[it.k].note ? `，${map[it.k].note}` : ''}`)
      }
      if (fd.type !== 'table') return []
      const memo = fd.cols?.find((c) => /備[註注]|說明/.test(c.label))
      return tableRows(fd, data[fd.k]).flatMap((r) =>
        (fd.cols || [])
          .filter((c) => isTapCol(c) && /^[×✕✗Xx]$/.test(String(r.row[c.k] ?? '')))
          .map((c) => `${r.name}，${c.label}${memo && r.row[memo.k] ? `：${r.row[memo.k]}` : ''}`),
      )
    }),
  )
  return list.length ? list : picks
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
