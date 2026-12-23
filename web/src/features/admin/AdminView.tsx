import { useState } from 'react'
import type { BootData } from '@/api/types'
import { Ic, Row } from '@/components/ui/kit'
import { BackBar } from '@/features/record/RecordView'
import { AdminDutiesTab, AdminLogTab, AdminSettingsTab } from './AdminExtraTabs'
import { AdminFormsTab } from './AdminFormsTab'
import { AdminStaffTab } from './AdminStaffTab'
import { PermsView } from './PermsView'

const SUBS = [
  { id: 'perm', label: '職位權限', desc: '每個職位能看什麼、做什麼' },
  { id: 'staff', label: '人員', desc: '帳號、職位、職務、院區' },
  { id: 'duties', label: '職務負責人', desc: '哪個職務填哪些表、誰審核' },
  { id: 'forms', label: '表單設定', desc: '欄位、週期、範本、開放填寫' },
  { id: 'settings', label: '系統設定', desc: '通知、日曆、填寫選項' },
  { id: 'log', label: '操作紀錄', desc: '誰在什麼時候改了什麼' },
] as const

interface AdminViewProps {
  boot: BootData
  sub?: string
  onNavigate: (hash: string) => void
  onBack: (fallback: string) => void
  onOptsChanged: () => void
}

export function AdminView({ boot, sub, onNavigate, onBack, onOptsChanged }: AdminViewProps) {
  const [adding, setAdding] = useState(false)
  // 舊網址 admin/templates 已併進表單設定
  const cur = SUBS.find((s) => s.id === (sub === 'templates' ? 'forms' : sub))
  if (!cur) {
    return (
      <>
        <div className="head">
          <h1 className="t1" tabIndex={-1}>
            管理
          </h1>
        </div>
        <ul className="rows card">
          {SUBS.map((s) => (
            <Row key={s.id} title={s.label} info={s.desc} onClick={() => onNavigate(`admin/${s.id}`)} />
          ))}
        </ul>
      </>
    )
  }
  return (
    <>
      <BackBar label="管理" onClick={() => onBack('admin')}>
        {(cur.id === 'staff' || cur.id === 'forms') && (
          <button type="button" className="btn m-only" onClick={() => setAdding(true)}>
            <Ic n="plus" />
            {cur.id === 'staff' ? '新增人員' : '新增項次'}
          </button>
        )}
      </BackBar>
      {cur.id === 'perm' ? (
        <PermsView boot={boot} />
      ) : (
        <>
          <div className="head">
            <h1 className="t1" tabIndex={-1}>
              {cur.label}
            </h1>
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            {cur.id === 'staff' && <AdminStaffTab adding={adding} onAdded={() => setAdding(false)} />}
            {cur.id === 'duties' && <AdminDutiesTab />}
            {cur.id === 'forms' && <AdminFormsTab today={boot.today} adding={adding} onAdded={() => setAdding(false)} />}
            {cur.id === 'settings' && <AdminSettingsTab onOptsChanged={onOptsChanged} />}
            {cur.id === 'log' && <AdminLogTab />}
          </div>
        </>
      )}
    </>
  )
}
