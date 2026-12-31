import type { FormSchema, RecordData } from '@/schemas/formSchema'

export interface SessionInfo {
  token: string
  id: string
  name: string
  role: string
  level?: number
  /** 這台裝置是什麼時候登入的 */
  at?: number
}

export interface BootOpts {
  roomy?: boolean
  tickAll?: boolean
  allReq?: boolean
  calOn?: boolean
  remindSys?: boolean
  showSys?: boolean
  /** 登入畫面用哪一種 */
  login?: string
  tagColors?: Record<FormTag, TagColor>
}

export interface BootData {
  who: {
    id: string
    name: string
    role: string
    level: number
    titles?: string[]
    /** 自己的院區，或「總部」 */
    campus?: string
  }
  org: string
  opts: BootOpts
  can: {
    review: boolean
    overview: boolean
    admin: boolean
  }
  today: string
  aliases: Record<string, string>
  /** 看得到不只一個院區的人才有：看得到哪幾個。有的時候，清單和紀錄要寫明是哪個院區的 */
  campuses?: string[] | null
  /** 總部的人：沒有自己的院區，打開表單要先選是哪個院區的 */
  hq?: boolean
  todo?: TodoData
  /** 新版後端才有的功能；沒給就當作還沒接上，畫面走原本的做法 */
  features?: Features
  /** 每一項權限有沒有（新版後端提供）；沒給就照 can 判斷 */
  perms?: Record<string, boolean>
}

export interface Features {
  /** 退回時可以標出位置、openRecord 會給退回當下的內容（base） */
  flow?: boolean
  /** 細分的職位權限可以讀寫 */
  perms?: boolean
  /** 有 myRecords（我送出過的紀錄） */
  myRecords?: boolean
  /** 修改可以還原（undoInfo、undoChange、recordChanges） */
  undo?: boolean
  /** 有以前的紀錄可以看（oldForms、oldFiles），而且這個人有權限 */
  old?: boolean
}

/** 有舊檔案的表單：幾個、從哪一年到哪一年 */
export interface OldForm {
  no: string
  alias: string
  name: string
  item: string
  n: number
  from: number
  to: number
}
export interface OldFile {
  name: string
  dir: string
  year: number
  date: string
  size: number
  /** 檔名寫得清楚才有：期別（格式和 OpenFormData 的 label 相同）和最後一天 */
  at?: { label: string; end: string } | null
  /** 十分鐘後失效 */
  url: string
}
export interface OldFormFiles {
  no: string
  name: string
  /** 和 OpenFormData 的相同 */
  folder?: string
  files: OldFile[]
}

/** 退回時標的位置：欄位、檢查表的一項，或表格的一列（固定列用列號，可加列的用那一列的 _id） */
export interface Mark {
  k: string
  item?: string
  row?: number | string
  text: string
  /** 退回當時的名稱，後端組好的；那一格後來不在了就顯示這個 */
  label?: string
}

/** 標籤：這張表怎麼做 */
export type FormTag = '凱琳' | '填寫' | '上傳'
export type TagColor = '灰' | '紅' | '橘' | '黃' | '綠' | '藍' | '紫' | '粉'

/** 資料在凱琳系統的表單：連結，和對應的功能名稱 */
export interface Kai {
  url: string
  fn: string
}

export interface TodoCardItem {
  no: string
  /** 在凱琳系統做，回來按確認 */
  kai?: boolean
  name: string
  campus?: string
  cycle: string
  label: string
  item?: string
  due?: string
  days?: number
  status?: string
  summary?: string
  id?: string
  pa?: string
  group?: boolean | string[]
  /** 以下只有被退回的卡片才有，新版後端提供 */
  reviewer?: string
  comment?: string
  markCount?: number
  firstMark?: { label: string; text: string } | null
}

export interface TodoData {
  overdue: TodoCardItem[]
  today: TodoCardItem[]
  soon: TodoCardItem[]
  later: TodoCardItem[]
  draft: TodoCardItem[]
  back: TodoCardItem[]
  events: { no: string; name: string; cycle: string; item?: string; kai?: boolean }[]
  reviews: number
}

export interface FormListItem {
  no: string
  item: string
  name: string
  cycles: string[]
  resp: string
  sup?: string
  assignees: string[]
  ready: boolean
  event: boolean
  mine: boolean
  sys?: boolean
  kai?: Kai | null
  note?: string
  /** 沒有這一欄＝後端還是舊版，先不顯示 */
  tag?: FormTag
}

/** 一張表在一個院區的情形：這一期做到哪裡、逾期幾期，或（有需要時填的表）共幾筆 */
export interface CampusPlace {
  campus: string
  /** 從哪一天開始用；空白＝還沒開始 */
  start: string
  cur: { cycle: string; label: string; status: string } | null
  late: number
  count: number
}

export interface OpenFormData {
  form: FormListItem & {
    reviewers: string[]
    monthExport?: boolean
  }
  /** 這是哪個院區的 */
  campus?: string
  /** 還沒選院區時才有：各院區的情形，periods 和 records 是空的 */
  places?: CampusPlace[]
  canFill: boolean
  /** 這張表單的雲端資料夾；沒有權限或還沒建好是空字串 */
  folder?: string
  periods: {
    cycle: string
    label: string
    due: string
    late?: boolean
    status?: string
    by?: string
    id?: string
    pa?: string
  }[]
  records: {
    id: string
    label: string
    summary?: string
    status?: string
    byName?: string
  }[]
}

export interface RecordHistoryItem {
  at?: string
  by?: string
  role?: string
  act?: string
  msg?: string
  diffs?: string[]
  marks?: Mark[]
  /** 1＝在清單上直接核可的（一鍵審核） */
  bulk?: number
}

export interface OpenRecordData {
  form: {
    no: string
    name: string
    event?: boolean
    item?: string
    cycles?: string[]
    reviewers?: string[]
    kai?: Kai | null
  }
  rec: {
    id?: string
    /** 打開時的版本，存檔、審核、刪除要送回去，後端才知道中間有沒有別人改過 */
    rev?: string
    campus?: string
    cycle?: string
    label?: string
    due?: string
    status?: string
    /** 填寫人帳號 */
    by?: string
    byName?: string
    updated?: string
    submitted?: string
    reviewer?: string
    reviewed?: string
    checker?: string
    checked?: string
    comment?: string
    history?: RecordHistoryItem[]
  }
  schema: FormSchema
  data: RecordData
  /** 最近一次退回當下的內容，用來比對這次改了哪裡；新版後端提供 */
  base?: RecordData | null
  staff: { name: string; title: string }[]
  can: {
    edit: boolean
    coedit?: boolean
    comment?: boolean
    review: boolean
    export: boolean
    del: boolean
  }
  prev?: {
    label: string
    by: string
    data: RecordData
  } | null
}

export interface ReviewItem {
  id: string
  name: string
  campus?: string
  label: string
  summary?: string
  status: string
  byName: string
  submitted?: string
  reviewer?: string
  reviewed?: string
  comment?: string
  history?: RecordHistoryItem[]
  /** 待審核清單才有：內容裡的異常，和一鍵審核要帶回去的版本 */
  bad?: string[]
  rev?: string
}

/** 我送出過的紀錄 */
export interface MyRecordItem {
  id: string
  no: string
  name: string
  campus?: string
  label: string
  status: string
  updated?: string
}

export interface OverviewTotal {
  forms: number
  /** 定期的表單有幾張 */
  regular?: number
  done: number
  late: number
  unassigned: number
  review: number
}
export interface OverviewData {
  /** 下面這些是哪個院區的 */
  campus?: string
  /** 看得到不只一個院區的人才有；tot 是 null＝還沒開始 */
  places?: { campus: string; start: string; tot: OverviewTotal | null }[]
  tot: OverviewTotal
  rows: {
    no: string
    item: string
    name: string
    cycles: string[]
    ready: boolean
    kai?: boolean
    event: boolean
    count?: number
    cur: { label: string; status: string }[]
    late: number
    assignees: string[]
  }[]
}

export interface StaffMember {
  /** 讀到的版本，存檔時送回去，後端才知道中間有沒有別人改過 */
  rev?: string
  row: number
  name: string
  title: string
  campus: string
  dept: string
  id: string
  role: string
  titles: string
  email: string
  on: boolean
  hasPw: boolean
  hasCode?: boolean
  last?: string
  /** 有沒有審核權；只有新版後端的 listDuties 會給 */
  canReview?: boolean
}

export interface StaffPageData {
  list: StaffMember[]
  /** 可以選的院區，最後一個是「總部」 */
  campuses: string[]
  /** 「總部」這個院區的名稱 */
  hq?: string
  org?: string
  /** 全部職務的名稱，由高到低 */
  duties?: string[]
}

export interface FirstCodeResult {
  name: string
  id: string
  code: string
  expires: string
  emailed?: boolean
}

export interface DutyItem {
  title: string
  resp: number
  respSys?: number
  sup: number
  people: number[]
  /** 加到職位權限的才有：勾了哪些權限 */
  perm?: string[]
}

export interface DutiesPageData {
  duties: DutyItem[]
  /** 能不能把職務加到職位權限（只有系統管理員） */
  perms?: boolean
  staff: StaffMember[]
}

export interface FormConfigItem {
  /** 讀到的版本，存檔時送回去，後端才知道中間有沒有別人改過 */
  rev?: string
  no: string
  item: string
  name: string
  cycles: string[]
  resp: string
  sup: string
  sys: boolean
  /** 有凱琳連結：在凱琳做，回來按確認 */
  kai?: boolean
  hasSchema: boolean
  ready: boolean
  tpl?: string
  tplName?: string
  tplType?: string
  fmt: string
  /** 這張表不輸出檔案 */
  noExport?: boolean
  sched?: {
    start?: string
    interval?: string
    dom?: string
    md?: string
  }
  schedText?: string
  /** 沒有這一欄＝後端還是舊版，先不顯示 */
  tag?: FormTag
  assign?: { fill: string; review: string } | null
  assignees: string[]
  reviewers: string[]
}

export interface FormSchemaPayload {
  /** 讀到的版本，存檔時送回去，後端才知道中間有沒有別人改過 */
  rev?: string
  no: string
  name: string
  hasRecords: boolean
  hasCustom: boolean
  ready: boolean
  schema: FormSchema
  builtInPresets: { name: string; schema: FormSchema }[]
}

export interface SettingsPageData {
  /** 讀到的版本，存檔時送回去，後端才知道中間有沒有別人改過 */
  rev?: string
  values: Record<string, string>
  notes: Record<string, string>
  url?: string
  trigger?: boolean
  calendar?: string
  quota: number
  worker?: string
}

/** 系統設定的「院區」 */
export interface CampusSettings {
  /** 讀到的版本，存檔時送回去，後端才知道中間有沒有別人改過 */
  rev: string
  /** 共用的機構名稱；院區自己沒填的時候用這個 */
  org: string
  /** 總部有幾個人 */
  hq: number
  list: { name: string; org: string; start: string; people: number }[]
}

export interface ExportFileItem {
  name: string
  url: string
}

export interface FieldRuleItem {
  k: string
  label: string
  section: string
  type: string
  rules: {
    req?: boolean
    min?: string | number
    max?: string | number
    int?: boolean
    maxLen?: string | number
    digits?: boolean
    pattern?: string
    patternMsg?: string
  }
}

export interface FieldRulesPayload {
  /** 讀到的版本，存檔時送回去，後端才知道中間有沒有別人改過 */
  rev?: string
  name: string
  fields: FieldRuleItem[]
}

export interface SyncCalendarResult {
  created?: number
  updated?: number
  removed?: number
  calendar?: string
  shared?: string[]
  noEmail?: string[]
  shareNoEmail?: string[]
  shareErrors?: string[]
}
