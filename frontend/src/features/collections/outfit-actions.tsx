import { useQuery } from '@tanstack/react-query'
import { createPortal } from 'react-dom'
import { CalendarCheck, Heart, RefreshCw } from 'lucide-react'
import type { Revision } from '../outfits'
import { getAllFavorites } from './api'
import { useRecordActions } from './actions'
import './records.css'

/** Kept on the lookbook so saving never loses the preview or its scroll position. */
export function OutfitActions({
  revision,
  feedbackContainer,
}: {
  revision: Revision
  feedbackContainer?: HTMLElement | null
}) {
  const favorites = useQuery({
    queryKey: ['favorites', 'all'],
    queryFn: getAllFavorites,
    staleTime: 30_000,
  })
  const favorite = favorites.data?.find((item) => item.revision_id === revision.id)
  const actions = useRecordActions(undefined, revision.id)
  return (
    <div className="outfit-save-actions">
      {favorites.isError ? (
        <button
          className="lookbook-utility"
          disabled={favorites.isFetching}
          onClick={() => void favorites.refetch()}
        >
          <RefreshCw size={18} aria-hidden="true" />
          重试收藏状态
        </button>
      ) : (
        <button
          className="lookbook-utility"
          disabled={actions.busy || favorites.isPending}
          aria-pressed={!!favorite}
          aria-label={favorite ? '取消收藏这套' : undefined}
          onClick={() =>
            actions.open(
              favorite
                ? { kind: 'remove-favorite', revision, favorite }
                : { kind: 'favorite', revision },
            )
          }
        >
          <Heart size={18} aria-hidden="true" fill={favorite ? 'currentColor' : 'none'} />
          {favorite ? '已收藏' : favorites.isPending ? '读取中' : '收藏'}
        </button>
      )}
      <button
        className="lookbook-utility"
        disabled={actions.busy}
        onClick={() => actions.open({ kind: 'wear', revision })}
      >
        <CalendarCheck size={18} aria-hidden="true" />
        记录穿着
      </button>
      {feedbackContainer ? createPortal(actions.feedback, feedbackContainer) : actions.feedback}
      {actions.panel}
    </div>
  )
}
