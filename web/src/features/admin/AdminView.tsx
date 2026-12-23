import { useState } from 'react'
import type { BootData } from '@/api/types'
import { Ic, Row } from '@/components/ui/kit'
import { BackBar } from '@/features/record/RecordView'
import { AdminDutiesTab, AdminLogTab, AdminSettingsTab } from './AdminExtraTabs'
import { AdminFormsTab } from './AdminFormsTab'
import { AdminStaffTab } from './AdminStaffTab'
import { PermsView } from './PermsView'
import { adminSub, adminSubs } from './subs'

interface AdminViewProps {
  boot: BootData
  sub?: string
  onNavigate: (hash: string) => void
  onBack: (fallback: string) => void
  onOptsChanged: () => void
}

export function AdminView({ boot, sub, onNavigate, onBack, onOptsChanged }: AdminViewProps) {
  const [adding, setAdding] = useState(false)
  const has = (key: string) => !boot.perms || !!boot.perms[key]
  const cur = adminSub(sub, boot.perms)
  if (!cur) {
    return (
      <>
        <div className="head">
          <h1 className="t1" tabIndex={-1}>
            管理
          </h1>
        </div>
        <ul className="rows card">
          {adminSubs(boot.perms).map((s) => (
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
            {cur.id === 'forms' && (
              <AdminFormsTab
                today={boot.today}
                seeStaff={has('staff.view')}
                canDelete={has('forms.delete')}
                adding={adding}
                onAdded={() => setAdding(false)}
              />
            )}
            {cur.id === 'settings' && <AdminSettingsTab onOptsChanged={onOptsChanged} />}
            {cur.id === 'log' && <AdminLogTab />}
          </div>
        </>
      )}
    </>
  )
}
