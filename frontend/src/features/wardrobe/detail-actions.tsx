import { useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import {
  ChevronDown,
  ChevronRight,
  History,
  MapPin,
  Sparkles,
  Undo2,
  Wind,
  Wrench,
} from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '../../components/ui/button'
import type { Garment } from './api'
import { wearState } from './garment-summary'
import { getLifecycle, getSubtypes, labels } from './lifecycle-api'
import { LifecycleTimeline } from './lifecycle-timeline'
import type { DetailChange } from './detail-quick'
import './lifecycle.css'
import './detail-actions.css'

type ActionProps = {
  item: Garment
  returnState: unknown
  disabled: boolean
  change: DetailChange
}

export function DetailActions({
  item,
  returnState,
  disabled,
  change,
  onComplete,
}: ActionProps & { onComplete: (el: HTMLElement) => void }) {
  const state = wearState(item)
  if (state === 'retired' || (state === 'available' && (item.is_demo || disabled))) return null
  return (
    <div className="detail-main-actions">
      {state === 'available' ? (
        <Link
          className="button button-primary"
          to={`/outfits/prepare?anchor=${item.id}`}
          state={{ garmentReturnId: item.id, garmentState: returnState }}
        >
          <Sparkles size={18} aria-hidden="true" />
          围绕这件搭配
        </Link>
      ) : state === 'repair' ? (
        <Button disabled={disabled} onClick={(e) => onComplete(e.currentTarget)}>
          <Wrench size={18} aria-hidden="true" />
          完成维修
        </Button>
      ) : (
        <Button disabled={disabled} onClick={() => change.restore(item)}>
          <Wind size={18} aria-hidden="true" />
          {state === 'washing' ? '洗好了，恢复可穿' : '恢复可穿'}
        </Button>
      )}
    </div>
  )
}

export function DetailManagement({
  item,
  disabled,
  change,
  onLocation,
}: ActionProps & { onLocation: (el: HTMLElement) => void }) {
  const retired = item.ownership === 'retired'
  const p = item.lifecycle
  const [expanded, setExpanded] = useState(false)
  const history = useInfiniteQuery({
    queryKey: ['lifecycle', item.id],
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) => getLifecycle(item.id, pageParam),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
    enabled: expanded || retired,
  })
  const subtypes = useQuery({
    queryKey: ['garment-subtypes'],
    queryFn: getSubtypes,
    enabled: expanded,
  })
  const events = history.data?.pages.flatMap((page) => page.items) ?? []
  const stats = history.data?.pages[0]
  const lastExit = stats?.last_exit_event_id
  return (
    <>
      {retired && (
        <div className="item-retired">
          <span>
            {[p.exited_on, p.exit_reason && labels.exit_reason[p.exit_reason]]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <Button
            variant="outline"
            disabled={disabled || !lastExit || history.isFetching || history.isError}
            onClick={(e) => change.open(item, 'restore', e.currentTarget, lastExit)}
          >
            <Undo2 size={16} aria-hidden="true" />
            撤销退出
          </Button>
        </div>
      )}
      <section className="detail-management" aria-label="单品管理">
        {!retired && (
          <button disabled={disabled} onClick={(e) => onLocation(e.currentTarget)}>
            <MapPin size={18} aria-hidden="true" />
            收纳位置
            <span title={p.location || undefined}>
              {[p.storage === 'stored' && '换季收纳', p.location].filter(Boolean).join(' · ') ||
                '添加位置'}
            </span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        )}
        <button
          aria-expanded={expanded}
          aria-controls="item-history"
          onClick={() => setExpanded((v) => !v)}
        >
          <History size={18} aria-hidden="true" />
          穿着与变更记录
          <span>{stats?.wear_days ? `穿过 ${stats.wear_days} 天` : ''}</span>
          <ChevronDown size={17} aria-hidden="true" />
        </button>
        <div hidden={!expanded} id="item-history">
          {expanded && (
            <>
              {history.isPending && <p role="status">正在读取记录…</p>}
              {stats && (
                <div className="item-history-summary">
                  <span>
                    {stats.last_worn_on ? `最近穿着 ${stats.last_worn_on}` : '暂无穿着记录'}
                  </span>
                  {item.created_at && (
                    <span>{new Date(item.created_at).toLocaleDateString('zh-CN')} 录入</span>
                  )}
                </div>
              )}
              {!!events.length && (
                <LifecycleTimeline
                  events={events}
                  subtypes={subtypes.data ?? []}
                  busy={disabled}
                  onCorrect={(event) => change.correct(item, event)}
                />
              )}
              {history.hasNextPage && (
                <Button
                  variant="outline"
                  disabled={history.isFetching}
                  onClick={() => void history.fetchNextPage()}
                >
                  加载更早记录
                </Button>
              )}
              {subtypes.error && (
                <Button variant="outline" onClick={() => void subtypes.refetch()}>
                  重试读取子类
                </Button>
              )}
            </>
          )}
        </div>
        {(expanded || retired) && history.error && (
          <p role="alert">
            {history.error.message}
            <Button variant="outline" onClick={() => void history.refetch()}>
              重试记录
            </Button>
          </p>
        )}
      </section>
    </>
  )
}
