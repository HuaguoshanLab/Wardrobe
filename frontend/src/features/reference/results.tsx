import { ChevronRight, Sparkles } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { clueSchema, getRevision, type MatchOutcome, type Reference } from './api'
import { OutfitNotes, OutfitSummary } from '../outfits'
import { OutfitActions } from '../collections'
import { GarmentImage } from '../wardrobe'
import { Button } from '../../components/ui/button'

const missing: Record<NonNullable<MatchOutcome['no_match_reason']>, string> = {
  empty_wardrobe: '衣橱里暂时没有可穿的单品。',
  missing_top: '还缺一件可穿的上装或连衣裙。',
  missing_bottom: '还缺一件可穿的下装或连衣裙。',
  missing_base: '还需要一套可穿的上下装或一件连衣裙。',
  no_shared_category: '可穿的单品里没有参考图中的品类。',
}

export function ReferenceGenerate({
  noMatch,
  disabled,
  onGenerate,
}: {
  noMatch?: MatchOutcome
  disabled: boolean
  onGenerate: () => void
}) {
  const reason = noMatch?.no_match_reason
  const empty = reason === 'empty_wardrobe'
  return (
    <div className="panel ref-generate">
      <h2>用我的衣橱搭配</h2>
      {noMatch ? (
        <p role="status">{reason ? missing[reason] : '这次没有找到相似搭配。'}</p>
      ) : (
        <p>按已确认的单品找相似搭配，最多 3 套。</p>
      )}
      <div className="action-grid">
        {reason && (
          <Link className="button button-primary" to={empty ? '/imports' : '/wardrobe'}>
            {empty ? '录入衣服' : '查看衣橱'}
          </Link>
        )}
        <Button disabled={disabled} variant={reason ? 'outline' : 'default'} onClick={onGenerate}>
          {!reason && <Sparkles size={17} aria-hidden="true" />}
          生成近似搭配
        </Button>
      </div>
    </div>
  )
}

export function PreviousReferenceResults({ value }: { value: Reference }) {
  const [opened, setOpened] = useState(false)
  return (
    <details onToggle={(event) => setOpened(event.currentTarget.open)}>
      <summary>查看上次搭配</summary>
      {opened && <ReferenceResults value={value} previous />}
    </details>
  )
}

export function ReferenceResults({
  value,
  previous = false,
  regenerate,
}: {
  value: Reference
  previous?: boolean
  regenerate?: ReactNode
}) {
  const ids = value.revision_ids
  const [params, setParams] = useSearchParams()
  const index = Math.max(0, ids.indexOf(params.get('look') ?? ''))
  const id = ids[index]
  const query = useQuery({ queryKey: ['reference-revision', id], queryFn: () => getRevision(id) })
  const revision = query.data
  const snapshot = clueSchema.array().safeParse(revision?.request_snapshot.reference_clues)
  const stale =
    previous ||
    !value.confirmed ||
    (snapshot.success && JSON.stringify(snapshot.data) !== JSON.stringify(value.clues))
  return (
    <section className="reference-results" aria-label="衣橱里的近似搭配">
      {stale && !previous && <p className="notice">这是上次的搭配，单品有变化。</p>}
      {stale && regenerate}
      {ids.length > 1 && (
        <div className="ref-tabs" role="group" aria-label="切换搭配">
          {ids.map((item, i) => (
            <button
              type="button"
              key={item}
              aria-pressed={id === item}
              onClick={() => setParams({ look: item }, { replace: true, preventScrollReset: true })}
            >
              方案 {i + 1}
            </button>
          ))}
        </div>
      )}
      <article className="panel" key={id}>
        {query.isPending && <p role="status">正在读取搭配…</p>}
        {query.error && (
          <p role="alert">
            {query.error.message}
            <Button onClick={() => void query.refetch()}>重试</Button>
          </p>
        )}
        {revision && (
          <>
            <div className="ref-result-heading">
              <h2>
                {stale ? '上次搭配' : '衣橱里的近似搭配'}
                {revision.provider_mode === 'fake' ? ' · 模拟结果' : ''}
              </h2>{' '}
              <Link
                className="ref-detail-link"
                aria-label="查看搭配详情"
                to={`/collections/${revision.id}`}
                state={{ referenceId: value.id }}
              >
                详情 <ChevronRight aria-hidden="true" size={16} />
              </Link>
            </div>
            <div className="reference-pieces" data-count={revision.items.length}>
              {revision.items.map((item) => (
                <div key={item.item_id}>
                  <GarmentImage
                    src={item.image_url ?? ''}
                    alt={String(item.attributes.name || '衣橱单品')}
                  />
                  <span>{String(item.attributes.name || '衣橱单品')}</span>
                </div>
              ))}
            </div>
            <OutfitSummary revision={revision} />
            {!previous && <OutfitActions revision={revision} />}
            <OutfitNotes revision={revision} />
          </>
        )}
      </article>
      {!stale && regenerate}
    </section>
  )
}
