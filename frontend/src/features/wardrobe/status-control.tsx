import { ChevronDown } from 'lucide-react'
import type { garmentSummary } from './garment-summary'
import './status-control.css'

type Summary = ReturnType<typeof garmentSummary>

export function StatusControl({
  summary,
  onOpen,
  disabled,
  card = false,
}: {
  summary: Summary
  onOpen: (el: HTMLButtonElement) => void
  disabled?: boolean
  card?: boolean
}) {
  const available = summary.state === 'available'
  return (
    <button
      type="button"
      className={
        card ? 'availability ' + (available ? 'available' : 'unavailable') : 'detail-state'
      }
      data-available={available}
      data-state={summary.state}
      aria-haspopup="dialog"
      aria-label={`修改${card ? summary.name : '单品'}状态，当前${summary.status}`}
      disabled={disabled}
      onClick={(e) => onOpen(e.currentTarget)}
    >
      {summary.status}
      <ChevronDown size={card ? 13 : 16} aria-hidden="true" />
    </button>
  )
}
