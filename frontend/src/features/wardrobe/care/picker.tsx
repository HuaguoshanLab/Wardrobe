import { Link } from 'react-router'
import { ChevronRight } from 'lucide-react'
import { GarmentImage } from '../image'
import type { Garment } from '../api'
import { garmentSummary } from '../garment-summary'

export function CarePicker({
  items,
  selected,
  busy,
  onToggle,
  returnTo,
  fields,
}: {
  items: Garment[]
  selected: Garment[]
  busy: boolean
  onToggle: (g: Garment) => void
  returnTo: string
  fields?: Record<string, Record<string, string>>
}) {
  return (
    <div className="care-items">
      {items.map((g) => {
        const checked = selected.some((s) => s.id === g.id)
        const { name, status } = garmentSummary(g, fields)
        return (
          <article className="care-item" data-selected={checked} key={g.id}>
            <label className="care-item-select" data-selected={checked}>
              <input
                type="checkbox"
                checked={checked}
                disabled={busy || (!checked && selected.length >= 20)}
                onChange={() => onToggle(g)}
                aria-label={`选择：${name}`}
              />
              <GarmentImage className="care-image" src={g.image_url} alt="" retry={false} />
              <span>
                <strong>{name}</strong>
                <small className="care-status">
                  {status}
                  {checked && <span className="care-selected-label"> · 已选</span>}
                </small>
                <small>位置：{g.lifecycle.location || '未填写'}</small>
              </span>
            </label>
            <Link
              className="text-link care-detail"
              aria-label="查看状态与资料"
              title="查看状态与资料"
              to={`/wardrobe/${g.id}`}
              state={{ careReturn: returnTo }}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          </article>
        )
      })}
    </div>
  )
}
