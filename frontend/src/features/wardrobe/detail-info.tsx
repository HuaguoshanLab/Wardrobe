import { useQuery } from '@tanstack/react-query'
import { Button } from '../../components/ui/button'
import { getTags, getTaxonomy, type Garment, type GarmentDetail } from './api'
import { getSubtypes, labels } from './lifecycle-api'
import { StatusControl } from './status-control'
import { garmentSummary } from './garment-summary'

const properties = [
  ['occasion_codes', '场合'],
  ['style_codes', '风格'],
  ['material', '材质'],
  ['thickness', '厚度'],
  ['warmth', '保暖'],
  ['custom_tag_ids', '标签'],
] as const

export function useDetailInfo(item?: Garment) {
  const taxonomy = useQuery({ queryKey: ['taxonomies'], queryFn: getTaxonomy })
  const tags = useQuery({
    queryKey: ['tags'],
    queryFn: getTags,
    enabled: !!item?.custom_tag_ids.length,
  })
  const subtypes = useQuery({
    queryKey: ['garment-subtypes'],
    queryFn: getSubtypes,
    enabled: !!item?.subtype_id,
  })
  return { taxonomy, tags, subtypes }
}

type Info = ReturnType<typeof useDetailInfo>
type InfoProps = { item: GarmentDetail; info: Info }

export function DetailIdentity({
  item,
  info,
  disabled,
  onStatus,
}: InfoProps & { disabled: boolean; onStatus: (el: HTMLButtonElement) => void }) {
  const fields = info.taxonomy.data?.fields
  const summary = garmentSummary(item, fields)
  const subtype = info.subtypes.data?.find((s) => s.id === item.subtype_id)
  const colors = item.color_codes.map((c) => fields?.color_codes?.[c] ?? c).join('、')
  const parts = [
    summary.category !== summary.name && summary.category,
    subtype?.name,
    colors,
    summary.seasons,
  ].filter(Boolean)
  return (
    <div className="detail-identity">
      <div className="detail-title">
        <h2>{summary.name}</h2>
        <StatusControl summary={summary} onOpen={onStatus} disabled={disabled} />
      </div>
      <p>
        {parts.map((value, i) => (
          <span key={i}>{value}</span>
        ))}
      </p>
    </div>
  )
}

export function DetailFacts({ item, info }: InfoProps) {
  const { taxonomy, tags, subtypes } = info
  const fields = properties
    .map(([key, label]) => {
      const value = item[key]
      const values = Array.isArray(value) ? value : value ? [value] : []
      const text = values
        .map((code) =>
          key === 'custom_tag_ids'
            ? tags.data?.find((t) => t.id === code)?.name
            : (taxonomy.data?.fields[key]?.[code] ?? code),
        )
        .filter(Boolean)
        .join('、')
      return { key, label, text }
    })
    .filter((f) => f.text)
  const p = item.lifecycle
  const personal = item.manual_decision
  const extra = [
    [
      '状况',
      [
        p.condition !== 'unknown' &&
          !(p.condition === 'needs_repair' && p.unavailable_reason === 'repair') &&
          labels.condition[p.condition],
        p.fit !== 'unknown' && labels.fit[p.fit],
      ]
        .filter(Boolean)
        .join(' · '),
    ],
    [
      '来源',
      [p.source && labels.source[p.source], p.price !== null && '¥' + p.price, p.acquired_on]
        .filter(Boolean)
        .join(' · '),
    ],
    [
      '整理',
      personal?.state === 'observe'
        ? '继续观察'
        : personal?.state === 'keep' || personal?.state === 'pending'
          ? labels.decision[personal.state]
          : personal?.state !== 'repair' && personal?.state !== 'done' && p.decision !== 'undecided'
            ? '已记录 · ' + labels.decision[p.decision]
            : '',
    ],
    ['位置', item.ownership === 'retired' ? p.location : ''],
    ['备注', p.notes],
  ] as const
  const failed = [
    taxonomy,
    ...(item.custom_tag_ids.length ? [tags] : []),
    ...(item.subtype_id ? [subtypes] : []),
  ].filter((q) => q.isError)
  return (
    <>
      {(fields.length > 0 || extra.some(([, value]) => value)) && (
        <dl className="detail-attributes" aria-label="单品属性">
          {fields.map(({ key, label, text }) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{text}</dd>
            </div>
          ))}
          {extra.map(([key, text]) =>
            text ? (
              <div key={key}>
                <dt>{key}</dt>
                <dd>
                  {text.length > 60 && key === '备注' ? (
                    <details>
                      <summary>查看完整备注</summary>
                      {text}
                    </details>
                  ) : (
                    text
                  )}
                </dd>
              </div>
            ) : null,
          )}
        </dl>
      )}
      {failed.length > 0 && (
        <p role="alert" className="error">
          部分资料读取失败。
          <Button variant="outline" onClick={() => failed.forEach((q) => void q.refetch())}>
            重试
          </Button>
        </p>
      )}
    </>
  )
}
