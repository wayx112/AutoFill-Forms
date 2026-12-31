/**
 * 示範版的假後端：全部在瀏覽器裡，重新整理就還原。只有 `vite build --mode demo` 會用到，正式版不會打包進去。
 * 人名、住民都是假的，請不要放真的資料。
 */
import master from '../../../forms/表單欄位總表.json'
import type { FormTag, Mark, RecordHistoryItem, TagColor, StaffMember } from '@/api/types'
import { badItems, type FieldDef, type FormSchema, type RecordData } from '@/schemas/formSchema'
import { ApiError, formatError } from '@/api/client'
import type { ApproveManyResult } from '@/api/flow'
import { ADMIN_PERMS, samplePerms, type Grant } from '@/api/perms'
import { diffData, labelAt, posOf } from '@/features/record/flow'

const TODAY = '2026-12-22'
type Raw = { name: string; summary?: string[]; sections: (string | { title: string; fields: FieldDef[] })[] }
const shared = master['共用'] as unknown as Record<string, { title: string; fields: FieldDef[] }>
const FORMS = Object.fromEntries(
  Object.entries(master['表單'] as unknown as Record<string, Raw>).map(([no, f]) => [
    no,
    { name: f.name, schema: { sections: f.sections.map((s) => (typeof s === 'string' ? shared[s] : s)) } as FormSchema },
  ]),
)

/** 序號 → 週期、項次、負責、審核 */
const META: Record<string, [string, string, string[], string[]]> = {
  9: ['每月', 'A1', ['李小華', '王小明'], ['陳主任', '王小明']],
  10: ['每月', 'A1', ['王小明', '李小華'], ['陳主任']],
  55: ['發生時', 'A14', ['李小華', '王小明'], ['陳主任']],
  88: ['每年', 'B6', ['李小華'], ['陳主任']],
  117: ['每月', 'B12', ['林護理師', '王小明'], ['陳主任']],
  134: ['新入住', 'B16', ['林護理師', '李小華', '王小明'], ['陳主任']],
  170: ['發生時', 'B25', ['林護理師', '王小明'], ['陳主任']],
  173: ['每日', 'B25', ['李小華', '林護理師'], ['陳主任']],
  174: ['每年', 'B25', ['李小華', '林護理師'], ['陳主任']],
  183: ['每日', 'B27', ['李小華', '王小明', '張美玲'], ['陳主任', '王小明']],
  199: ['每日', 'C8', ['王小明', '張美玲'], ['陳主任']],
  223: ['發生時', 'C11', ['王小明'], ['陳主任']],
  226: ['每半年', 'C11', ['王小明'], ['陳主任']],
  262: ['每年', 'D9', ['李小華', '王小明'], ['陳主任']],
}
const EVENT = new Set(['發生時', '新入住'])
const TAGS: Record<string, FormTag> = { 226: '上傳' }

export const PEOPLE = [
  { id: 'wang', name: '王小明', title: '副主任', role: '系統管理員', level: 5, says: '王小明（系統管理員）' },
  { id: 'lee', name: '李小華', title: '社工行政', role: '填寫者', level: 1, says: '李小華（填寫者）' },
  { id: 'chen', name: '陳主任', title: '主任', role: '主任', level: 3, says: '陳主任（主任）' },
  { id: 'ma', name: '馬執行長', title: '執行長', role: '管理員', level: 4, says: '馬執行長（總部，看得到每個院區）' },
]
/** 院區：馬執行長在總部，其他人都在第一個院區。start 空白＝還沒啟用 */
const HQ = '總部'
const CAMPUSES = [
  { name: '民雄', org: '', start: '2026-12-01' },
  { name: '大林', org: '', start: '2026-12-14' },
  { name: '虎尾', org: '', start: '' },
  { name: '斗南', org: '', start: '' },
]
const MAIN = CAMPUSES[0].name
const campusOf = () => (me.id === 'ma' ? HQ : MAIN)
/** 看得到不只一個院區的人才有 */
const seen = () => (me.level >= 4 ? CAMPUSES.map((c) => c.name) : null)
interface DemoStaff extends Partial<StaffMember> {
  name: string
  title: string
}
const STAFF: DemoStaff[] = [
  ...PEOPLE.map(({ id, name, title, role }) => ({ id, name, title, role, dept: '行政組', campus: id === 'ma' ? HQ : MAIN, email: `${id}@example.com`, last: '2026-12-22 08:30' })),
  { name: '張美玲', title: '照服員', last: '2026-12-21 16:05', email: 'chang@example.com' },
  { name: '林護理師', title: '護理師', last: '2026-12-22 07:55', email: 'lin@example.com', titles: '護理師、感染管制人員' },
  { name: '黃照服員', title: '照服員', hasPw: false },
  { name: '周護理長', title: '護理長', role: '主任', last: '2026-12-22 08:02', email: 'chou@example.com', titles: '護理長、護理師、感染管制人員、藥品管理人員' },
  { name: '吳護理師', title: '護理師', last: '2026-12-20 15:40' },
  { name: '蔡照服員', title: '照服員', hasPw: false, hasCode: true },
  { name: '劉照服員', title: '照服員', last: '2026-11-30 09:12' },
  { name: '鄭總務', title: '總務', dept: '行政組', last: '2026-12-18 10:20', email: 'cheng@example.com', titles: '總務、防火管理人、設備維護人員' },
  { name: '郭營養師', title: '營養師', dept: '行政組', email: 'kuo@example.com' },
  { name: '高護理師', title: '護理師', campus: '大林', last: '2026-12-21 16:20' },
  { name: '趙司機', title: '司機', dept: '行政組', role: '' },
  { name: '孫照服員', title: '照服員', on: false, last: '2026-10-31 17:30' },
]
let me = PEOPLE[0]
export const loginAs = (id: string) => (me = PEOPLE.find((p) => p.id === id) || PEOPLE[0])

interface Rec {
  id: string
  rev: string
  no: string
  campus: string
  cycle: string
  label: string
  due: string
  status: string
  by: string
  byName: string
  updated: string
  submitted?: string
  reviewer?: string
  reviewed?: string
  comment?: string
  history: RecordHistoryItem[]
  data: RecordData
  base?: RecordData
}

const DUE: Record<string, [string, string]> = {
  每月: ['2026-12', '2026-12-31'],
  每半年: ['2026-H2', '2026-12-31'],
  每年: ['2026', '2026-12-31'],
}
const PREV: Record<string, [string, string][]> = {
  每月: [['2026-11', '2026-11-30'], ['2026-10', '2026-10-31']],
  每半年: [['2026-H1', '2026-06-30']],
  每年: [['2025', '2025-12-31']],
  每日: [21, 20, 19, 18, 17].map((d) => [`2026-12-${d}`, `2026-12-${d}`]),
}
const periodsOf = (cycle: string) => [DUE[cycle] || [TODAY, TODAY], ...(PREV[cycle] || [])]

const clone = <T,>(x: T): T => structuredClone(x)
const roleOf = (n: string) => STAFF.find((s) => s.name === n)?.title || ''
const h = (at: string, by: string, act: string, more: Partial<RecordHistoryItem> = {}): RecordHistoryItem => ({
  at: `2026-${at}:00`,
  by,
  role: roleOf(by),
  act,
  ...more,
})
const mark = (k: string, at: Partial<Mark>, text: string): Mark => ({ k, ...at, text })

const rooms = (over: Record<number, Record<string, string>> = {}) =>
  Object.fromEntries(
    Array.from({ length: 9 }, (_, i) => [
      i,
      { lighter: '✓', knife: '✓', scissors: '✓', cleaner: '✓', rope: '✓', needle: '✓', ...over[i] },
    ]),
  )

/** 沒有特別準備內容的紀錄，用欄位設定湊一份看得懂的 */
function sample(no: string, date: string, by: string): RecordData {
  const one = (fd: { type?: string; options?: string[]; auto?: string; label?: string }): unknown =>
    fd.auto === 'me'
      ? by
      : (({ date, time: '09:00', number: 3, radio: fd.options?.[0], select: fd.options?.[0], checks: fd.options?.slice(0, 1) }) as Record<string, unknown>)[
          fd.type || ''
        ] ?? '示範內容'
  return Object.fromEntries(
    FORMS[no].schema.sections.flatMap((s) =>
      s.fields
        .filter((fd) => !['files', 'note'].includes(fd.type) && !fd.show)
        .map((fd) => [
          fd.k,
          fd.type === 'checklist'
            ? Object.fromEntries((fd.items || []).map((it) => [it.k, { v: fd.options?.[0] || '正常' }]))
            : fd.type === 'staff'
              ? fd.multi
                ? [by]
                : by
              : fd.type === 'table'
                ? fd.rows
                  ? Object.fromEntries(fd.rows.map((_, i) => [i, Object.fromEntries((fd.cols || []).filter((c) => c.type === 'select').map((c) => [c.k, c.options?.[0]]))]))
                  : [{ _id: 'r1', ...Object.fromEntries((fd.cols || []).map((c) => [c.k, one(c)])) }]
                : one(fd),
        ]),
    ),
  )
}

let seq = 100
const rec = (no: string, label: string, status: string, byName: string, history: RecordHistoryItem[], data?: RecordData, base?: RecordData, campus = MAIN): Rec => {
  const cycle = META[no][0]
  const sent = [...history].reverse().find((x) => x.act === '送審')
  const judged = [...history].reverse().find((x) => /退回$|核可$/.test(x.act || ''))
  const day = String(sent?.at || `${TODAY} 08:00`).slice(0, 10)
  return {
    id: `demo${++seq}`,
    rev: 'v0',
    no,
    campus,
    cycle,
    label,
    due: periodsOf(cycle).find((p) => p[0] === label)?.[1] || '',
    status,
    by: PEOPLE.find((p) => p.name === byName)?.id || byName,
    byName,
    updated: String(history.at(-1)?.at || `${TODAY} 08:00:00`),
    submitted: sent?.at,
    reviewer: judged?.by,
    reviewed: judged?.at,
    comment: judged?.msg,
    history,
    data: data || sample(no, day, byName),
    base,
  }
}

const badRooms = rooms({ 3: { scissors: '×', memo: '抽屜有一把剪刀，已交護理站保管' } })
const seedRecs = (): Rec[] => [
  // 被退回：檢查表的一項加一個欄位
  rec('10', '2026-12', '退回', '王小明', [
    h('12-20 16:20', '王小明', '送審'),
    h('12-21 09:15', '陳主任', '退回', {
      marks: [
        mark('items', { item: 'ext' }, '勾了異常，但沒有寫原因，請補上。'),
        mark('date', {}, '請填實際檢查的日期，不是送出的日期。'),
      ],
    }),
  ], { date: '2026-12-20', who: '王小明', items: { ac: { v: '正常' }, heater: { v: '正常' }, cooker: { v: '正常' }, ext: { v: '異常' }, gas: { v: '正常' } } }),
  // 改過再送審：等王小明審
  rec('9', '2026-12', '送審', '李小華', [
    h('12-20 09:10', '李小華', '送審'),
    h('12-20 14:30', '王小明', '退回', { marks: [mark('rooms', { row: 3 }, '剪刀打了 ×，請在備註寫怎麼處理。')] }),
    h('12-21 16:40', '李小華', '送審', {
      msg: '已經問過住民，剪刀收到護理站了。',
      diffs: ['草莓房，備註：「（空）」→「抽屜有一把剪刀，已交護理站保管」', '異常處理紀錄：「待處理」→「已向住民說明並代為保管，下週再確認一次。」'],
    }),
  ], { date: '2026-12-21', who: '李小華', rooms: badRooms, result: '有異常', handle: '已向住民說明並代為保管，下週再確認一次。' },
  { date: '2026-12-21', who: '李小華', rooms: rooms({ 3: { scissors: '×' } }), result: '有異常', handle: '待處理' }),
  rec('183', '2026-12-21', '送審', '張美玲', [h('12-21 17:05', '張美玲', '送審')], {
    date: '2026-12-21',
    who: '張美玲',
    rows: [
      { _id: 'a1', resident: '示範住民甲', item: '腳踏器', memo: '10 分鐘' },
      { _id: 'a2', resident: '示範住民乙', item: '象棋' },
    ],
  }),
  rec('226', '2026-H2', '草稿', '王小明', [], { date: '2026-12-18', shift: '夜間', from: '19:00', staff: ['王小明', '林護理師'] }),
  rec('9', '2026-11', '核可', '王小明', [
    h('11-24 10:05', '王小明', '送審'),
    h('11-24 15:20', '陳主任', '退回', { marks: [mark('rooms', { row: 6 }, '縫紉針是哪一位住民的？請寫在備註。')] }),
    h('11-24 15:48', '陳主任', '留言', { msg: '不急，這週補好就可以。' }),
    h('11-25 08:40', '王小明', '送審', { msg: '已補上。', diffs: ['橘子房，備註：「（空）」→「縫扣子用，已交護理站保管」'] }),
    h('11-25 09:30', '陳主任', '核可', { msg: '謝謝，寫得很清楚。' }),
  ], { date: '2026-11-24', who: '王小明', rooms: rooms({ 6: { needle: '×', memo: '縫扣子用，已交護理站保管' } }), result: '有異常', handle: '已交護理站保管，要用時再借。' }),
  ...[
    ['173', TODAY, '李小華', '12-22 09:20', '12-22 10:05'],
    ['174', '2026', '李小華', '12-02 11:00', '12-03 09:10'],
    ['199', '2026-12-20', '王小明', '12-20 16:00', '12-21 09:00'],
    ['199', '2026-12-19', '王小明', '12-19 16:10', '12-20 09:00'],
    ['199', '2026-12-18', '張美玲', '12-18 16:05', '12-19 08:50'],
    ['117', '2026-11', '王小明', '11-27 14:10', '11-28 10:20'],
    ['10', '2026-11', '王小明', '11-20 11:00', '11-20 16:45'],
    ['55', '2026-12-10', '李小華', '12-10 15:00', '12-11 09:30'],
    ['223', '2026-07-08', '王小明', '07-08 15:00', '07-09 09:00'],
  ].map(([no, label, by, a, b]) => rec(no, label, '核可', by, [h(a, by, '送審'), h(b, '陳主任', '核可')])),
  // 大林的
  rec('10', '2026-12', '核可', '高護理師', [h('12-19 10:10', '高護理師', '送審'), h('12-19 15:00', '馬執行長', '核可')], undefined, undefined, '大林'),
  rec('183', '2026-12-21', '送審', '高護理師', [h('12-21 16:20', '高護理師', '送審')], undefined, undefined, '大林'),
]
let recs = seedRecs()
const perms = { ...samplePerms(), rev: 'p1' }
perms.roles.forEach((x, i) => (x.people = [8, 2, 2, 0, 1][i]))

const stamp = () => `${TODAY} ${new Date().toTimeString().slice(0, 8)}`
const fail = (err: string, detail: ApiError['detail'] = null): never => {
  throw new ApiError({ err, code: err.split(':')[0], detail })
}
/** 打開之後有沒有別人改過，和新版後端一樣用 rev 比 */
const fresh = (r: Rec, rev?: string) => {
  if (rev !== r.rev) fail('conflict', { by: r.byName, at: r.updated, status: r.status })
}
const bump = (r: Rec) => Object.assign(r, { rev: `v${++seq}`, updated: stamp() })
const meta = (r: Rec) => {
  const { data: _d, base: _b, ...m } = r
  return { name: FORMS[r.no].name, ...clone(m) }
}
const find = (id: string) => recs.find((r) => r.id === id) || fail('no_rec')
/** 以前的紀錄：表單、檔案數、從哪一年到哪一年 */
const OLD: [string, number, number, number][] = [
  ['9', 24, 2021, 2024],
  ['88', 6, 2019, 2023],
  ['170', 4, 2022, 2022],
]
const folderOf = (no: string) => (perms.grant[me.role]?.includes('records.folder') ? `#demo-folder-${no}` : '')
const formInfo = (no: string) => {
  const [cycle, item, fill, review] = META[no]
  return { no, name: FORMS[no].name, item, cycles: [cycle], resp: '', assignees: fill, reviewers: review, ready: true, event: EVENT.has(cycle), mine: fill.includes(me.name), sys: true, tag: TAGS[no] || '填寫' }
}
const canReview = (r: Rec) => mine(r) && r.status === '送審' && r.byName !== me.name && (META[r.no][3].includes(me.name) || me.level >= 3)
const queue = () => recs.filter(canReview)
/** 看得到這一份的院區 */
const mine = (r: Rec) => !seen() || seen()!.includes(r.campus)

/** 退回當下的內容要留著，重新送審時才比對得出改了哪裡 */
function openRecord(q: { id?: string; no?: string; cycle?: string; label?: string; pa?: string; isNew?: boolean; campus?: string }) {
  const no = q.id ? find(q.id).no : String(q.no)
  // 期別代號裡面有院區：「大林@2026-12」
  if (q.pa?.includes('@')) [q.campus, q.pa] = q.pa.split('@')
  const campus = q.id ? find(q.id).campus : q.campus || (campusOf() === HQ ? fail('need_campus') : campusOf())
  if (!FORMS[no]) fail('no_form')
  const cycle = META[no][0]
  const label = q.label || q.pa || (EVENT.has(cycle) ? '' : periodsOf(cycle)[0][0])
  const r = q.id ? find(q.id) : EVENT.has(cycle) ? undefined : recs.find((x) => x.no === no && x.campus === campus && x.label === label)
  const info = formInfo(no)
  const fill = info.mine || me.level >= 3
  const own = r?.by === me.id
  const open = !r || ['草稿', '退回', ''].includes(r.status)
  const prev = recs.find((x) => x.no === no && x.campus === campus && x.id !== r?.id && x.status === '核可' && x.label < (r?.label || label || '9'))
  return {
    form: info,
    schema: FORMS[no].schema,
    staff: STAFF.filter((s) => s.on !== false),
    rec: r ? meta(r) : { id: '', no, campus, cycle, label, due: periodsOf(cycle).find((p) => p[0] === label)?.[1] || '', status: '' },
    data: clone(r?.data || {}),
    base: r?.base ? clone(r.base) : r?.status === '退回' ? clone(r.data) : null,
    prev: prev ? { label: prev.label, by: prev.byName, data: clone(prev.data) } : null,
    can: {
      edit: fill && (open ? !r || own || me.level >= 5 : own && r!.status === '送審'),
      review: !!r && canReview(r),
      coedit: !!r && canReview(r),
      comment: !!r && (own || canReview(r) || me.level >= 3),
      del: !!r && own && r.status !== '核可',
      export: !!r,
    },
  }
}

/* ---------- 操作紀錄和還原：還原時整份換回那一次之前的樣子（正式的後端只換有改到的格子） ---------- */
interface Change {
  id: string
  at: string
  by: string
  byId: string
  act: string
  target: string
  what: string
  rec?: string
  /** 還原的是哪一筆 */
  of?: string
  plan: () => { lines: string[]; go: () => void }
}
const changes: Change[] = []
/** 正在還原哪一筆 */
let undoing: Change | null = null
const track = (act: string, target: string, what: string, plan: Change['plan'], rec?: string) =>
  changes.unshift({
    id: `u${++seq}`,
    at: stamp(),
    by: me.name,
    byId: me.id,
    act: undoing ? '還原' : act,
    target,
    what: undoing ? `改回 ${undoing.by} ${undoing.at.slice(0, 16)} 的「${undoing.act}」${what ? `：${what}` : ''}` : what,
    rec,
    of: undoing?.id,
    plan,
  })

const recNow = (id: string) => clone(recs.find((r) => r.id === id) ?? null) as Rec | null
/** 記下一份紀錄改之前的樣子；was 是 null＝原本沒有這一份 */
function trackRec(act: string, id: string, was: Rec | null) {
  const now = recNow(id)
  const r = (now || was)!
  const what = !was ? '新的一份' : !now ? '刪除整份' : was.status !== now.status ? `${was.status}→${now.status}` : '改了內容'
  track(act, `${FORMS[r.no].name} ${r.label}`, what, () => {
    const cur = recNow(id)
    if (!cur && was)
      return { lines: ['整份紀錄：「已刪除」→「救回來」'], go: () => { recs.unshift(clone(was)); trackRec('存檔', id, null) } }
    if (!cur) return { lines: [], go: () => undefined }
    if (!was) return { lines: ['整份紀錄：「有」→「刪掉」'], go: () => { recs = recs.filter((x) => x.id !== id); trackRec('刪除', id, cur) } }
    const lines = [
      ...(cur.status !== was.status ? [`狀態：「${cur.status}」→「${was.status}」`] : []),
      ...diffText(FORMS[r.no].schema, cur.data, was.data),
    ]
    return {
      lines,
      go: () => {
        const x = find(id)
        const { history: _h, ...old } = clone(was)
        Object.assign(x, old, { base: old.base })
        x.history.push({ at: stamp(), by: me.name, role: me.title, act: '還原', msg: `改回 ${undoing!.by} ${undoing!.at.slice(0, 16)} 的「${undoing!.act}」`, diffs: lines })
        bump(x)
        trackRec('存檔', id, cur)
      },
    }
  }, id)
}
const settings: Record<string, string> = { 標籤顏色: '凱琳：藍、填寫：灰、上傳：橘', 機構名稱: '示範機構', 通知方式: '日曆', 提前提醒天數: '3', 逾期通知主管天數: '3', 每日提醒時間: '7', 院區清單: '民雄、大林、虎尾、斗南', 啟用日期: '2026-12-01', 顯示全部打勾按鈕: '是', 全部欄位必填: '否', 按鈕留白: '否', 日曆通知: '是', 凱琳表單也提醒: '是', 表單頁顯示凱琳表單: '否', 管理者審核需他人複核: '否', 關閉審核: '否', 登入畫面: '滿版蓮花' }
const tagColors = () => Object.fromEntries(settings.標籤顏色.split('、').map((x) => x.split('：'))) as Record<FormTag, TagColor>
function trackSetting(k: string, was: string) {
  const now = settings[k]
  track('設定', '', `${k}：「${was}」→「${now}」`, () => ({
    lines: settings[k] === was ? [] : [`${k}：「${settings[k]}」→「${was}」`],
    go: () => {
      const old = settings[k]
      settings[k] = was
      trackSetting(k, old)
    },
  }))
}
// 放一筆現成的，打開操作紀錄就能試
trackSetting('提前提醒天數', '7')
changes[0].at = '2026-12-21 17:05:20'
function trackPerms(was: Grant) {
  const diff = (a: Grant, b: Grant) =>
    Object.keys(was).flatMap((role) =>
      perms.items
        .filter((x) => a[role].includes(x.key) !== b[role].includes(x.key))
        .map((x) => `${role}：${x.label}：「${a[role].includes(x.key) ? '開' : '關'}」→「${b[role].includes(x.key) ? '開' : '關'}」`),
    )
  track('職位權限', '', diff(was, clone(perms.grant)).join('；'), () => ({
    lines: diff(perms.grant, was),
    go: () => {
      const old = clone(perms.grant)
      Object.assign(perms.grant, clone(was))
      perms.rev = `p${++seq}`
      trackPerms(old)
    },
  }))
}
const doneIds = () => {
  const off = new Set<string>()
  changes.forEach((c) => c.of && !off.has(c.id) && off.add(c.of))
  return off
}
function undoInfo(id: string) {
  const c = changes.find((x) => x.id === id) || fail('undo_old')
  const { lines } = c.plan()
  return { id, at: c.at, by: c.by, act: c.act, target: c.target, lines: lines.map((text) => ({ text, later: false })), more: 0, notes: [], why: lines.length ? '' : '現在的內容已經和這次修改之前一樣，不用還原。', rev: JSON.stringify(lines) }
}
function undoChange({ id, rev }: { id: string; rev: string }) {
  if (undoInfo(id).rev !== rev) fail('conflict')
  undoing = changes.find((x) => x.id === id)!
  try {
    undoing.plan().go()
  } finally {
    undoing = null
  }
  return { ok: true, retime: false }
}

const blank = (v: string) => (v === '沒有填' ? '（空）' : v)
const diffText = (schema: FormSchema, a: RecordData, b: RecordData) =>
  diffData(schema, a, b).map((d) => `${d.label}：「${blank(d.from)}」→「${blank(d.to)}」`)

interface SaveIn {
  id?: string
  rev?: string
  no: string
  campus?: string
  cycle?: string
  label?: string
  data: RecordData
  action: string
  editNote?: string
}
function saveRecord(o: SaveIn) {
  const submit = o.action === 'submit'
  const schema = FORMS[o.no].schema
  const data = clone(o.data)
  schema.sections.forEach((s) =>
    s.fields.forEach((fd) => {
      const v = data[fd.k]
      if (fd.type === 'table' && Array.isArray(v)) v.forEach((r) => (r._id ||= `n${++seq}`))
    }),
  )
  let r = o.id ? find(o.id) : undefined
  const was = r ? recNow(r.id) : null
  // 新的一份：別人已經先開了同一期也算衝突
  const campus = o.campus || MAIN
  const taken = r || (EVENT.has(META[o.no][0]) ? undefined : recs.find((x) => x.no === o.no && x.campus === campus && x.label === o.label))
  if (taken) fresh(taken, o.rev)
  if (!r) {
    r = rec(o.no, o.label || TODAY, '草稿', me.name, [], data, undefined, campus)
    recs.unshift(r)
  }
  const old = r.data
  const add = (act: string, diffs?: string[]) =>
    r!.history.push({ at: stamp(), by: me.name, role: me.title, act, msg: o.editNote, diffs: diffs?.length ? diffs : undefined })
  if (o.action === 'draft' && r.status === '退回') r.base ||= clone(old)
  if (r.status === '退回') Object.assign(r, { by: me.id, byName: me.name })
  if (submit) {
    const back = r.history.some((x) => x.act === '退回')
    if (r.status === '退回') r.base = clone(old)
    add('送審', back && r.base ? diffText(schema, r.base, data) : undefined)
    r.status = '送審'
    r.submitted = stamp()
  } else if (o.action === 'coedit') add('代修', diffText(schema, old, data))
  r.data = data
  bump(r)
  trackRec(submit ? '送審' : o.action === 'coedit' ? '代修' : '存檔', r.id, was)
  return openRecord({ id: r.id })
}

function reviewRecord(id: string, ok: boolean | 'comment', comment = '', marks: Mark[] = [], rev?: string, bulk?: number) {
  const r = find(id)
  const was = recNow(id)
  if (ok !== 'comment') fresh(r, rev)
  if (ok !== 'comment') {
    if (!canReview(r)) fail('forbidden')
    r.status = ok ? '核可' : '退回'
    r.reviewer = me.name
    r.reviewed = stamp()
    r.comment = comment
    if (!ok) r.base = clone(r.data)
  }
  r.history.push({ at: stamp(), by: me.name, role: me.title, act: ok === 'comment' ? '留言' : ok ? '核可' : '退回', msg: comment || undefined, marks: marks.map((m) => ({ ...m, label: labelAt(FORMS[r.no].schema, posOf(m), r.data) })), bulk })
  if (ok !== 'comment') {
    bump(r)
    trackRec(ok ? '核可' : '退回', id, was)
  }
  return openRecord({ id })
}

const daysLeft = (due: string) => Math.round((Date.parse(due) - Date.parse(TODAY)) / 86_400_000)
function myTodo() {
  const out: Record<string, unknown[]> = { overdue: [], today: [], soon: [], later: [], back: [], draft: [], events: [] }
  Object.keys(META).forEach((no) => {
    const f = formInfo(no)
    if (!f.mine) return
    const cycle = f.cycles[0]
    if (f.event) return out.events.push({ no, name: f.name, cycle, item: f.item })
    periodsOf(cycle)
      .slice(0, 2)
      .forEach(([label, due], i) => {
        const r = recs.find((x) => x.no === no && x.campus === MAIN && x.label === label)
        // 退回的只給原本填的人改
        if (r && (r.status === '退回' ? r.by !== me.id : r.status !== '草稿')) return
        // 上一期只留「環境清潔」這張當逾期的例子
        if (i && no !== '199') return
        const card: Record<string, unknown> = { no, name: f.name, item: f.item, campus: MAIN, cycle, label, pa: label, due, status: r?.status || '', id: r?.id, days: daysLeft(due) }
        const back = [...(r?.history || [])].reverse().find((x) => x.act === '退回')
        if (back && r?.status !== '草稿') {
          const m = back.marks?.[0]
          const fd = FORMS[no].schema.sections.flatMap((s) => s.fields).find((x) => x.k === m?.k)
          const label1 = fd?.items?.find((x) => x.k === m?.item)
          out.back.push({
            ...card,
            reviewer: back.by,
            comment: back.msg,
            markCount: back.marks?.length || 0,
            firstMark: m && { label: label1?.g || label1?.label || (m.row != null ? fd?.rows?.[Number(m.row)] : '') || fd?.label || '', text: m.text },
          })
        } else out[daysLeft(due) < 0 ? 'overdue' : daysLeft(due) === 0 ? 'today' : daysLeft(due) <= 7 ? 'soon' : 'later'].push(card)
      })
  })
  return { ...out, reviews: queue().length }
}

function openForm(no: string, campus?: string) {
  if (!FORMS[no]) fail('no_form')
  const f = formInfo(no)
  const at = campus || campusOf()
  if (at === HQ) {
    const [label] = periodsOf(f.cycles[0])[0]
    return {
      form: { ...f, monthExport: false },
      canFill: true,
      periods: [],
      records: [],
      places: CAMPUSES.map((c) => {
        const own = recs.filter((r) => r.no === no && r.campus === c.name)
        const cur = { cycle: f.cycles[0], label, status: own.find((r) => r.label === label)?.status || '' }
        return { campus: c.name, start: c.start, cur: f.event ? null : cur, late: 0, count: own.length }
      }),
    }
  }
  const mine = recs.filter((r) => r.no === no && r.campus === at)
  const started = !!CAMPUSES.find((c) => c.name === at)?.start
  return {
    form: { ...f, monthExport: false },
    campus: at,
    canFill: f.mine || me.level >= 3,
    folder: folderOf(no),
    periods: f.event
      ? []
      : periodsOf(f.cycles[0]).map(([label, due]) => {
          const r = mine.find((x) => x.label === label)
          return { cycle: f.cycles[0], label, due, pa: `${at}@${label}`, status: r?.status || '', id: r?.id, by: r?.byName, late: started && due < TODAY && !['送審', '核可'].includes(r?.status || '') && no === '199' }
        }),
    records: f.event ? mine.map(meta) : [],
  }
}

function overviewOf(campus: string) {
  const own = recs.filter((r) => r.campus === campus)
  const start = CAMPUSES.find((c) => c.name === campus)?.start || ''
  const rows = Object.keys(META).map((no) => {
    const f = formInfo(no)
    const [label] = periodsOf(f.cycles[0])[0]
    const r = own.find((x) => x.no === no && x.label === label)
    const late = start && no === '199' && !own.some((x) => x.no === '199' && x.label === '2026-12-21') ? 1 : 0
    return { ...f, count: own.filter((x) => x.no === no).length, cur: f.event ? [] : [{ label, status: r?.status || '' }], late }
  })
  const regular = rows.filter((r) => !r.event)
  const tot = {
    forms: rows.length,
    regular: regular.length,
    done: regular.filter((r) => ['送審', '核可'].includes(r.cur[0].status)).length,
    late: rows.reduce((n, r) => n + r.late, 0),
    unassigned: 0,
    review: own.filter((r) => r.status === '送審').length,
  }
  return { campus, start, rows, tot }
}
function overview(campus?: string) {
  const places = seen()?.map(overviewOf).map((o) => ({ campus: o.campus, start: o.start, tot: o.start ? o.tot : null }))
  return { ...overviewOf(campus || (campusOf() === HQ ? MAIN : campusOf())), places }
}
const campusPage = () => ({
  rev: JSON.stringify(CAMPUSES),
  org: settings.機構名稱,
  hq: staffList().filter((s) => s.campus === HQ).length,
  list: CAMPUSES.map((c) => ({ ...c, people: staffList().filter((s) => s.on && s.campus === c.name).length })),
})

/* ---------- 管理頁只給看，不能存 ---------- */
const staffList = (): StaffMember[] =>
  STAFF.map((s, i) => ({ row: i + 2, campus: '民雄', dept: '護理組', id: `demo${i}`, role: '填寫者', titles: s.title, email: '', on: true, hasPw: true, last: '', ...s }))
/** 幾張表故意缺東西，才看得到提醒的樣子 */
const config = () => [
  ...Object.keys(META).map((no) => {
    const f = formInfo(no)
    const tpl = Number(no) < 100 ? `${f.name}.docx` : ''
    return { ...f, sup: '主任', hasSchema: true, ready: no !== '134', fmt: 'PDF', assign: no === '170' ? null : { fill: f.assignees.join('、'), review: '' }, assignees: no === '170' ? [] : f.assignees, tpl, tplName: tpl }
  }),
  ...[
    ['201', 'A7', '示範：滅火器自主檢查表', true],
    ['202', 'B3', '示範：凱琳已經有的表', false],
  ].map(([no, item, name, sys]) => ({ no, item, name, sys, cycles: ['每月'], resp: '', sup: '', assignees: sys ? ['鄭總務'] : [], reviewers: ['陳主任'], hasSchema: false, ready: false, fmt: 'PDF', assign: null, tpl: '', tplName: '', tag: TAGS[String(no)] || (sys ? '填寫' : '凱琳') })),
]
const DUTIES = { 主任: 1, 副主任: 2, 護理長: 3, 護理師: 9, 照服員: 6, 社工行政: 5, 總務: 4, 防火管理人: 3, 感染管制人員: 2, 藥品管理人員: 1, 復健師: 2, 志工隊長: 0 }
const ADMIN: Record<string, (...a: never[]) => unknown> = {
  listAccounts: staffList,
  listStaffPage: () => ({ list: staffList(), campuses: [...CAMPUSES.map((c) => c.name), HQ], hq: HQ, org: '示範機構', duties: Object.keys(DUTIES) }),
  listDuties: () => ({
    duties: Object.entries(DUTIES).map(([title, resp]) => ({ title, resp, sup: title === '主任' ? 14 : 0, people: staffList().filter((s) => s.on && s.titles.split('、').includes(title)).map((s) => s.row) })),
    // 帳號、職位、Email 刻意不給，和新版後端一樣
    staff: staffList()
      .filter((s) => s.on)
      .map(({ row, name, title, dept, campus, titles, role }) => ({ row, name, title, dept, campus, titles, canReview: !!perms.grant[role]?.includes('review.do') })),
  }),
  listFormConfig: config,
  getFormSchema: (no: string) => ({ no, name: FORMS[no]?.name || no, hasRecords: !!FORMS[no], hasCustom: true, ready: true, schema: clone(FORMS[no]?.schema || { sections: [] }), builtInPresets: [] }),
  getFieldRules: (no: string) => ({
    name: FORMS[no].name,
    fields: FORMS[no].schema.sections.flatMap((s) => s.fields.map((fd) => ({ k: fd.k, label: fd.label, section: s.title, type: fd.type || 'text', rules: { req: fd.req } }))),
  }),
  getSettings: () => ({
    values: { ...settings },
    notes: {},
    quota: 100,
    trigger: true,
  }),
  saveFormTag: ({ no, tag }: { no: string; tag: FormTag }) => ({ no, tag: (TAGS[no] = tag) }),
  getCampuses: campusPage,
  saveCampus: ({ campus, rev, ...next }: { campus: string; rev: string; org?: string; start?: string }) => {
    if (rev !== campusPage().rev) fail('conflict')
    Object.assign(CAMPUSES.find((c) => c.name === campus) || fail('no_campus'), next)
    return campusPage()
  },
  getLog: () => [
    ...changes.map((c) => [c.at, c.byId, c.by, c.act, c.target, c.what, c.id, doneIds().has(c.id) ? '1' : '']),
    [`${TODAY} 09:20:11`, 'lee', '李小華', '送審', '提供感官刺激及認知功能訓練紀錄 2026-12-22', ''],
    ['2026-12-21 16:40:02', 'lee', '李小華', '送審', '住民危險物品保管定期檢查表 2026-12', ''],
    ['2026-12-21 09:15:33', 'chen', '陳主任', '退回', '常用電器設備及瓦斯管路定期檢查表 2026-12', ''],
  ].sort((a, b) => (a[0] < b[0] ? 1 : -1)),
}

const API: Record<string, (...a: never[]) => unknown> = {
  ...ADMIN,
  login: () => session(),
  firstLogin: () => session(),
  changePassword: () => ({ token: me.id }),
  boot: () => ({
    who: { id: me.id, name: me.name, role: me.role, level: me.level, titles: [me.title], campus: campusOf() },
    campuses: seen(),
    hq: campusOf() === HQ,
    org: '雙福寶佛門老人長期照顧機構',
    opts: { tickAll: true, login: settings.登入畫面, tagColors: tagColors() },
    can: { review: me.level >= 2, overview: me.level >= 3, admin: Object.values(ADMIN_PERMS).some((k) => perms.grant[me.role]?.includes(k)) },
    today: TODAY,
    aliases: {},
    todo: myTodo(),
    features: { flow: true, perms: true, myRecords: true, undo: true, old: !!perms.grant[me.role]?.includes('records.old') },
    perms: Object.fromEntries(perms.items.map((x) => [x.key, perms.grant[me.role]?.includes(x.key)])),
  }),
  myTodo,
  listForms: () => Object.keys(META).map(formInfo),
  openForm,
  openRecord,
  saveRecord,
  reviewRecord,
  approveMany: ({ items }: { items: { id: string; rev: string }[] }) => {
    const out: ApproveManyResult = { done: [], skip: [] }
    items.forEach(({ id, rev }) => {
      try {
        reviewRecord(id, true, '', [], rev, 1)
        out.done.push({ id, status: '核可' })
      } catch (e) {
        out.skip.push({ id, code: (e as ApiError).code, msg: formatError(e) })
      }
    })
    return out
  },
  reviewQueue: () => queue().map((r) => ({ ...meta(r), bad: badItems(FORMS[r.no].schema, r.data) })),
  reviewHistory: () => recs.filter((r) => mine(r) && ['核可', '退回'].includes(r.status)).sort((a, b) => ((a.reviewed || '') < (b.reviewed || '') ? 1 : -1)).map(meta),
  overview,
  oldForms: () => OLD.map(([no, n, from, to]) => ({ no, alias: no, name: FORMS[no].name, item: META[no][1], n, from, to })),
  oldFiles: (no: string) => {
    const [, n, from, to] = OLD.find((x) => x[0] === no) || fail('no_form')
    const cycle = META[no][0]
    const files = Array.from({ length: n }, (_, i) => {
      const year = to - Math.floor((i * (to - from + 1)) / n)
      const mm = String(12 - ((i * 2) % 12)).padStart(2, '0')
      // 最後一個當作檔名沒寫時間的
      const [label, says] = i === n - 1 ? ['', '沒寫日期'] : cycle === '每年' ? [`${year}`, `${year - 1911}年度`] : cycle === '每月' ? [`${year}-${mm}`, `${year - 1911}年${mm}月`] : [`${year}-${mm}-08`, `${year - 1911}${mm}08`]
      return {
        name: `示範檔案 ${says}.${['pdf', 'docx', 'jpg'][i % 3]}`,
        dir: `示範資料夾/${year - 1911} 年`,
        year,
        date: `${year}-05-20`,
        size: 40_000 + i * 270_000,
        at: label ? { label, end: `${label}-31`.slice(0, 10) } : null,
        url: `#demo-old-${i}`,
      }
    })
    return { no, name: FORMS[no].name, folder: folderOf(no), files }
  },
  myRecords: () => recs.filter((r) => r.by === me.id && r.status !== '草稿').map(meta),
  deleteRecord: (id: string, rev?: string) => {
    fresh(find(id), rev)
    const was = recNow(id)
    recs = recs.filter((r) => r.id !== id)
    trackRec('刪除', id, was)
  },
  undoInfo,
  undoChange,
  recordChanges: (id: string) =>
    changes
      .filter((c) => c.rec === id)
      .map((c) => ({ id: c.id, at: c.at, by: c.by, act: c.act, what: c.what, done: doneIds().has(c.id), can: me.level >= 5 || !c.what.includes('→') })),
  uploadFile: ({ name }: { name: string }) => ({ id: `f${++seq}`, name, url: '#demo-file' }),
  exportRecord: () => fail('rule_bad:示範版不會真的輸出檔案。'),
  saveTagColors: ({ colors }: { colors: Partial<Record<FormTag, TagColor>> }) => {
    const was = settings.標籤顏色
    settings.標籤顏色 = Object.entries({ ...tagColors(), ...colors }).map((x) => x.join('：')).join('、')
    if (was !== settings.標籤顏色) trackSetting('標籤顏色', was)
    return { colors: tagColors() }
  },
  saveLoginLook: (look: string) => {
    const was = settings.登入畫面
    settings.登入畫面 = look
    if (was !== look) trackSetting('登入畫面', was)
    return { look }
  },
  getPerms: () => perms,
  savePerms: ({ rev, grant }: { rev: string; grant: Grant }) => {
    if (rev !== perms.rev) fail('conflict')
    perms.items.forEach((x) => {
      if (x.needs && Object.values(grant).some((l) => l.includes(x.key) && !l.includes(x.needs!))) fail('perm_needs')
    })
    const was = clone(perms.grant)
    Object.assign(perms.grant, grant)
    perms.rev = `p${++seq}`
    trackPerms(was)
    return perms
  },
}

export const session = () => ({ token: me.id, id: me.id, name: me.name, role: me.role, level: me.level })

export async function handle(fn: string, args: unknown[]): Promise<object> {
  await new Promise((r) => setTimeout(r, 120))
  try {
    if (!API[fn]) fail('rule_bad:示範版只能看，這裡的設定不會存。')
    return { res: clone(API[fn](...(args as never[])) ?? null) }
  } catch (e) {
    const x = e as ApiError
    return { err: x.message, code: x.code || 'unknown', msg: formatError(new Error(x.message)), detail: x.detail ?? null }
  }
}
