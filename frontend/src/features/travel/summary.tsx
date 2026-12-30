import { MapPin, Pencil, ChevronDown } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { getTaxonomy } from '../wardrobe'
import type { TravelInput } from './api'

export function TravelSummary({
  draft,
  disabled,
  onEdit,
  children,
}: {
  draft: TravelInput
  disabled: boolean
  onEdit: () => void
  children: ReactNode
}) {
  const taxonomy = useQuery({ queryKey: ['taxonomies'], queryFn: getTaxonomy })
  return (
    <section className="travel-brief" aria-label="已保存行程条件">
      <div className="trip-label trip-edit">
        <button type="button" disabled={disabled} onClick={onEdit}>
          <Pencil size={15} aria-hidden="true" />
          编辑行程
        </button>
      </div>
      <details>
        <summary aria-label="行程详情与管理" title="行程详情与管理">
          <MapPin size={16} aria-hidden="true" />
          <span>
            {draft.city.name} · {draft.days[0].date.slice(5).replace('-', '/')}
            {draft.days.length > 1 && ' – ' + draft.days.at(-1)!.date.slice(5).replace('-', '/')}
          </span>
          <ChevronDown size={16} aria-hidden="true" />
        </summary>
        <div className="travel-facts">
          <span>期望 {draft.target_count} 件</span>
          {!!draft.required_garment_ids.length && (
            <span>必带 {draft.required_garment_ids.length} 件</span>
          )}
          <span>{draft.allow_repeat ? '允许基础衣物重复穿' : '基础衣物不重复穿'}</span>
        </div>
        <ul>
          {draft.days.map((day) => (
            <li key={day.date}>
              {day.date} · {taxonomy.data?.fields.occasion_codes?.[day.occasion] ?? day.occasion} ·{' '}
              {day.weather
                ? `${day.weather.condition} ${day.weather.temperature_c}℃`
                : draft.city.source === 'qweather'
                  ? '按预报'
                  : '天气未知'}
            </li>
          ))}
        </ul>
        {draft.notes && <p className="travel-notes">{draft.notes}</p>}
        <div className="travel-actions action-grid">{children}</div>
      </details>
    </section>
  )
}
