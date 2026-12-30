import { z } from 'zod'
import { CalendarCheck, Heart, Layers, Pencil } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useParams } from 'react-router'
import { Button } from '../../components/ui/button'
import { PageHeader } from '../../components/ui/page-header'
import { getAllFavorites, getRevision, recordDay, isPastDay } from './api'
import { useRecordActions } from './actions'
import { Snapshot } from './snapshot'
import './records.css'
export { Snapshot } from './snapshot'

export function RevisionPage() {
  const { revisionId = '' } = useParams()
  const state = useLocation().state as {
    recordReturnTo?: unknown
    referenceId?: unknown
  } | null
  const referenceId = z.uuid().safeParse(state?.referenceId)
  const fromReference = referenceId.success && z.uuid().safeParse(revisionId).success
  const returnTo =
    typeof state?.recordReturnTo === 'string' && /^\/collections(?:\?|$)/.test(state.recordReturnTo)
      ? state.recordReturnTo
      : '/collections'
  const params = new URLSearchParams(returnTo.split('?')[1])
  const recordOn =
    params.get('record_on') ?? (params.get('view') === 'calendar' ? params.get('date') : null) ?? ''
  const query = useQuery({
    queryKey: ['revision', revisionId],
    queryFn: () => getRevision(revisionId),
  })
  const favorites = useQuery({
    queryKey: ['favorites', 'all'],
    queryFn: getAllFavorites,
    staleTime: 30_000,
  })
  const favorite = favorites.data?.find((item) => item.revision_id === revisionId)
  const actions = useRecordActions()
  const revision = query.data
  return (
    <section className="record-detail subpage">
      <PageHeader
        title="搭配详情"
        backTo={
          fromReference ? `/collections/reference/${referenceId.data}?look=${revisionId}` : returnTo
        }
        backLabel={fromReference ? '返回参考图搭配' : '返回穿搭记录'}
        backInHistory={fromReference}
      />
      {query.isPending && (
        <div className="record-skeleton" role="status">
          正在读取搭配…
        </div>
      )}
      {query.error && (
        <p className="error" role="alert">
          {query.error.message}
          <Button variant="outline" onClick={() => void query.refetch()}>
            重新读取搭配
          </Button>
        </p>
      )}
      {actions.feedback}
      {revision && (
        <>
          <div className="record-detail-heading">
            <div>
              <span className="eyebrow">{recordDay(revision.created_at)}</span>
              <h2>{favorite?.name || '保存的搭配'}</h2>
            </div>
            {revision.source === 'manual' && <span className="record-simulation">手动搭配</span>}
            {revision.provider_mode === 'fake' && (
              <span className="record-simulation">模拟搭配</span>
            )}
          </div>
          <p className="muted">点单品查看保存时的属性。</p>
          <Snapshot revision={revision} />
          {favorites.error && (
            <p className="error" role="alert">
              收藏状态读取失败。
              <Button variant="outline" onClick={() => void favorites.refetch()}>
                重试收藏状态
              </Button>
            </p>
          )}
          <div className="record-detail-actions">
            <Button
              variant="outline"
              disabled={actions.busy || !favorites.isSuccess}
              onClick={() => actions.open({ kind: 'favorite', revision, favorite })}
            >
              <Heart size={18} fill={favorite ? 'currentColor' : 'none'} aria-hidden="true" />
              {favorite ? '已收藏 · 改名' : favorites.isPending ? '读取收藏状态…' : '收藏这套'}
            </Button>
            <Button
              disabled={actions.busy}
              onClick={() =>
                actions.open({
                  kind: 'wear',
                  revision,
                  date: isPastDay(recordOn) ? recordOn : undefined,
                })
              }
            >
              <CalendarCheck size={18} aria-hidden="true" />
              <span>
                记录穿着
                {isPastDay(recordOn) && <time dateTime={recordOn}>{recordOn}</time>}
              </span>
            </Button>
          </div>
          <div className="record-secondary-actions">
            {revision.source === 'manual' && (
              <Link
                className="button button-outline"
                to={`/collections/manual?from=${revision.id}`}
                state={{ manualReturn: returnTo }}
              >
                <Pencil size={16} aria-hidden="true" />
                修改为新搭配
              </Link>
            )}
            <Button
              variant="outline"
              disabled={actions.busy}
              onClick={() => actions.open({ kind: 'reuse', revision })}
            >
              <Layers size={17} aria-hidden="true" />
              以这套为基础搭配
            </Button>
            {favorite && (
              <button
                className="text-link"
                disabled={actions.busy}
                onClick={() => actions.open({ kind: 'remove-favorite', revision, favorite })}
              >
                取消收藏
              </button>
            )}
          </div>
        </>
      )}
      {actions.panel}
    </section>
  )
}
