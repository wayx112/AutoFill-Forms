import { z } from 'zod'
import { FIELD_TYPE_LABELS, FIELD_TYPES, type FieldType } from './formSchema'

/* 檢查欄位設定的規則。只有管理頁的「編輯欄位」會用到，和填寫頁用的 formSchema.ts 分開，填寫的人才不用下載 zod */

const ShowCondZ = z.object({
  k: z.string().min(1),
  eq: z.string().optional(),
  in: z.array(z.string()).optional(),
})

export const ChecklistItemZ = z.object({
  k: z.string().min(1, '項目代號不可空白'),
  g: z.string().optional(),
  label: z.string().min(1, '項目名稱不可空白'),
})

export const TableColZ = z.object({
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

export const FieldDefZ = z.object({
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
  items: z.array(ChecklistItemZ).optional(),
  cols: z.array(TableColZ).optional(),
  rows: z.array(z.string()).optional(),
  add: z.boolean().optional(),
  show: ShowCondZ.optional(),
  min: z.union([z.number(), z.string()]).optional(),
  max: z.union([z.number(), z.string()]).optional(),
  int: z.boolean().optional(),
  maxLen: z.number().int().positive().optional(),
  digits: z.boolean().optional(),
  pattern: z.string().optional(),
  patternMsg: z.string().optional(),
})

const SectionDefZ = z.object({
  title: z.string().min(1, '區段名稱不可空白'),
  fields: z.array(FieldDefZ),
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
    sections: z.array(SectionDefZ).min(1, '至少需要一個區段'),
  })
  .superRefine((schema, ctx) => {
    const keys = new Set<string>()
    schema.sections.forEach((sec, si) => {
      sec.fields.forEach((fd, fi) => {
        if (keys.has(fd.k)) {
          ctx.addIssue({
            code: 'custom',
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
          ctx.addIssue({ code: 'custom', message: `${at}：${miss[1]}`, path: ['sections', si, 'fields', fi, miss[0]] })
        }
        if (fd.pattern) {
          try {
            new RegExp(fd.pattern)
          } catch {
            ctx.addIssue({
              code: 'custom',
              message: `欄位「${fd.label || fd.k}」的正規表示式格式有誤`,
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
  string: '文字', number: '數字', int: '整數', boolean: ' true 或 false', array: '清單（[ ]）', object: '一組設定（{ }）',
}

/** 檢查不過的原因換成中文，並指出是哪一區段、哪一欄 */
function issueText(x: z.core.$ZodIssue, raw: unknown): string {
  if (x.code === 'custom') return x.message
  let at: unknown = raw
  let where = ''
  let prop = ''
  x.path.forEach((key, i) => {
    at = (at as Record<PropertyKey, unknown> | undefined)?.[key]
    if (typeof key === 'string') return void (prop = PROPS[key] || key)
    const o = at as { title?: unknown; label?: unknown } | undefined
    const name = o?.title || o?.label
    const unit = { sections: '區段', fields: '欄', items: '個檢查項目', cols: '格' }[String(x.path[i - 1])]
    where += unit ? `第 ${Number(key) + 1} ${unit}${name ? `「${String(name)}」` : ''}` : `的${prop}第 ${Number(key) + 1} 個`
    prop = ''
  })
  const head = [where, prop && `${where ? '的' : ''}${prop}`].join('') || '欄位設定'
  // 上面自己寫的提醒已經是中文
  if (/[\u4e00-\u9fff]/.test(x.message)) return where ? `${where}：${x.message}` : x.message
  if (x.code === 'invalid_value') {
    const can = x.values.map((o) => (FIELD_TYPE_LABELS[o as FieldType] ? `${String(o)}（${FIELD_TYPE_LABELS[o as FieldType]}）` : String(o)))
    return `${head}不能是「${String(at)}」，可以用 ${can.join('、')}`
  }
  if (x.code === 'invalid_type') return at === undefined ? `${head}沒有填` : `${head}要是${KINDS[x.expected] || x.expected}`
  return `${head}的格式不對`
}

/** 欄位設定檢查不過時要顯示的話；問題很多時先列三個 */
export function schemaErrorText(err: z.ZodError, raw: unknown): string {
  const list = [...new Set(err.issues.map((x) => issueText(x, raw)))]
  return list.slice(0, 3).join('；') + (list.length > 3 ? `；另外還有 ${list.length - 3} 個地方要改` : '')
}
