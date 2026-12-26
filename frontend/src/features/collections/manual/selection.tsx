import type { RefObject } from 'react'
import { Plus, Shirt, X } from 'lucide-react'
import { Button } from '../../../components/ui/button'
import { RecordImage } from '../preview'
import type { Picked } from './state'

export function ManualSelection({
  items,
  busy,
  ready,
  buttonRef,
  onOpen,
  onRemove,
  onRefresh,
}: {
  items: Picked[]
  busy: boolean
  ready: boolean
  buttonRef: RefObject<HTMLButtonElement | null>
  onOpen: () => void
  onRemove: (id: string) => void
  onRefresh: () => void
}) {
  return (
    <section className="manual-composition" aria-labelledby="manual-selection-title">
      <div className="manual-section-heading" data-empty={!items.length}>
        <div>
          <h2 id="manual-selection-title">这套搭配</h2>
          <p className="muted">
            {items.length ? `已选 ${items.length} 件 · 最多 20 件` : '草稿自动保留'}
          </p>
        </div>
        <Button
          ref={buttonRef}
          variant="outline"
          aria-label="选择衣服"
          className={!items.length ? 'manual-empty' : undefined}
          disabled={busy || !ready}
          onClick={onOpen}
        >
          {items.length ? (
            <Plus size={18} aria-hidden="true" />
          ) : (
            <Shirt size={34} strokeWidth={1.5} aria-hidden="true" />
          )}
          <span>选择衣服</span>
          {!items.length && <small>从衣橱挑一件或多件</small>}
        </Button>
      </div>
      <div className="manual-selected">
        {items.map((item, index) => (
          <article key={item.id} className="manual-selected-item" data-issue={!!item.issue}>
            <div className="manual-garment-image">
              <RecordImage src={item.image_url} name={item.name} />
            </div>
            <div className="manual-garment-meta">
              <span className="manual-item-number">{String(index + 1).padStart(2, '0')}</span>
              <h3>{item.name}</h3>
              <span className={item.issue ? 'error' : 'muted'}>
                {item.issue ||
                  (item.availability === 'available' ? '可穿' : '暂不可用 · 仅可补记实际穿着')}
              </span>
              <Button
                variant="outline"
                className="manual-text-action"
                disabled={busy}
                aria-label={`移除：${item.name}`}
                onClick={() => onRemove(item.id)}
              >
                <X size={16} aria-hidden="true" />
                移除
              </Button>
            </div>
          </article>
        ))}
      </div>
      {!!items.length && (
        <Button
          variant="outline"
          className="manual-text-action"
          disabled={busy}
          onClick={onRefresh}
        >
          重新核对所选衣服
        </Button>
      )}
    </section>
  )
}
