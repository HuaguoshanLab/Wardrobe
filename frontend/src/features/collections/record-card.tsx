import { Link } from 'react-router'
import { Heart, MoreHorizontal, Shirt } from 'lucide-react'
import { Sheet } from '../../components/ui/sheet'
import { Button } from '../../components/ui/button'
import { useState } from 'react'
import type { Revision } from '../outfits'
import type { Favorite, History, Wear } from './api'
import type { RecordAction } from './action-form'
import { RecordPreview, RecordSource } from './preview'

export function RecordCard({
  revision,
  favorite,
  history,
  wear,
  returnTo,
  onAction,
  busy,
  favoritesReady,
  recordOn,
}: {
  revision: Revision
  favorite?: Favorite
  history?: History
  wear?: Wear
  returnTo: string
  onAction: (action: RecordAction) => void
  busy: boolean
  favoritesReady: boolean
  recordOn?: string
}) {
  const [more, setMore] = useState(false)
  const title =
    favorite?.name ||
    revision.items
      .filter((item) => item.source === 'wardrobe')
      .slice(0, 2)
      .map((item) => String(item.attributes.name || '单品'))
      .join(' · ') ||
    '一套搭配'
  const choose = (action: RecordAction) => {
    setMore(false)
    onAction(action)
  }
  return (
    <article className="record-card" data-worn={!!wear || undefined}>
      <Link
        className="record-card-link"
        to={`/collections/${revision.id}`}
        state={{ recordReturnTo: returnTo }}
        aria-label={`查看搭配：${title}`}
      >
        <RecordPreview revision={revision} showSource={false} />
        <div className="record-summary">
          <h3>{title}</h3>
          <RecordSource revision={revision} />
          {!wear && (
            <time dateTime={revision.created_at}>
              {new Intl.DateTimeFormat('zh-CN', {
                timeZone: 'Asia/Shanghai',
                hour: '2-digit',
                minute: '2-digit',
              }).format(new Date(revision.created_at))}
            </time>
          )}
        </div>
      </Link>
      {wear?.notes && <p className="record-notes">{wear.notes}</p>}
      <div className="record-card-actions">
        <button
          disabled={busy || !favoritesReady}
          onClick={() =>
            onAction({
              kind: favorite ? 'remove-favorite' : 'favorite',
              revision,
              ...(favorite ? { favorite } : {}),
            } as RecordAction)
          }
          aria-pressed={!!favorite}
          aria-label={favorite ? '取消收藏这套' : '收藏这套'}
        >
          <Heart size={17} fill={favorite ? 'currentColor' : 'none'} aria-hidden="true" />
          {favorite ? '已收藏' : favoritesReady ? '收藏' : '读取中'}
        </button>
        <button
          disabled={busy}
          onClick={() => onAction({ kind: 'wear', revision, wear, date: recordOn })}
        >
          {!wear && <Shirt size={16} aria-hidden="true" />}
          {wear ? '编辑记录' : recordOn ? '补记这套' : '记录穿着'}
        </button>
        {wear && (
          <Link to={`/collections/wear/${wear.id}/feedback`} state={{ recordReturnTo: returnTo }}>
            穿后反馈
          </Link>
        )}
        <Sheet
          title="搭配操作"
          open={more}
          onOpenChange={setMore}
          trigger={
            <button aria-label="更多搭配操作" disabled={busy}>
              <MoreHorizontal size={20} />
            </button>
          }
        >
          <div className="record-more">
            <Button variant="outline" onClick={() => choose({ kind: 'reuse', revision })}>
              以这套为基础搭配
            </Button>
            {favorite && (
              <Button
                variant="outline"
                onClick={() => choose({ kind: 'favorite', revision, favorite })}
              >
                修改收藏名称
              </Button>
            )}
            {history && (
              <Button
                variant="outline"
                onClick={() => choose({ kind: 'remove-history', revision, history })}
              >
                从历史移除
              </Button>
            )}
            {wear && (
              <Button
                variant="outline"
                onClick={() => choose({ kind: 'remove-wear', revision, wear })}
              >
                删除穿着记录
              </Button>
            )}
          </div>
        </Sheet>
      </div>
    </article>
  )
}
