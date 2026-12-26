import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '../../components/ui/button'
import { getExitImpact } from './organization/api'
import { ExitImpactView } from './organization/exit-impact'
import { LifecycleForm } from './lifecycle-form'
import type { DetailChange } from './detail-quick'
import './organization/organization.css'

export function ExitCheck({ id, change }: { id: string; change: DetailChange }) {
  const { op, draft } = change
  const [checked, setChecked] = useState<string | null>(null)
  const impact = useQuery({
    queryKey: ['exit-impact', id],
    queryFn: () => getExitImpact(id),
    // A successful exit invalidates the wardrobe. Retired items no longer have an exit preview.
    enabled: !op.busy,
    refetchOnWindowFocus: false,
  })
  if (!draft) return null
  const confirmed =
    !!impact.data && checked === impact.data.token && !impact.isFetching && !impact.error
  return (
    <>
      {impact.isFetching && <p role="status">正在核对退出影响…</p>}
      {impact.error && <p role="alert">{impact.error.message}</p>}
      {impact.data && <ExitImpactView impact={impact.data} />}
      <Button
        variant="outline"
        disabled={op.busy || impact.isFetching}
        onClick={() => {
          setChecked(null)
          void impact.refetch()
        }}
      >
        重新核对退出影响
      </Button>
      <label className="organization-check">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={!impact.data || impact.isFetching || !!impact.error || op.busy}
          onChange={(e) => setChecked(e.target.checked ? (impact.data?.token ?? null) : null)}
        />
        已核对全部季节影响，确认实际退出
      </label>
      <LifecycleForm
        draft={draft}
        subtypes={[]}
        busy={op.busy}
        setDraft={change.edit}
        submitDisabled={!confirmed}
        onSave={() => {
          if (!confirmed || !impact.data) return
          op.send(`/organization/${id}/process`, 'POST', {
            garment_version: impact.data.garment_version,
            impact_token: impact.data.token,
            action: draft.changes.exit_reason ?? 'other',
            occurred_on: draft.occurred_on,
            reason: draft.reason,
          })
        }}
      />
    </>
  )
}
