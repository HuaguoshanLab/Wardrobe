import { useEffect, useRef } from 'react'
import { ChevronRight } from 'lucide-react'
import { Button } from '../../../components/ui/button'
import { waitForSheetCleanup } from '../../../components/ui/sheet-history'
import { actions } from './api'
import type { CareOperation } from './use-care-operation'

export function CareResults({
  operation,
  onRetry,
  onView,
}: {
  operation: CareOperation
  onRetry: () => void
  onView: (id: string) => void
}) {
  const { pending, saved, error } = operation
  const feedback = useRef<HTMLDivElement>(null)
  const previous = useRef({ saved, error })
  useEffect(() => {
    const changed = previous.current.saved !== saved || previous.current.error !== error
    previous.current = { saved, error }
    if (!changed || (!saved && !error)) return
    let cancelled = false
    void waitForSheetCleanup().then(() => {
      if (cancelled) return
      feedback.current?.focus({ preventScroll: true })
      feedback.current?.scrollIntoView({ block: 'nearest' })
    })
    return () => {
      cancelled = true
    }
  }, [saved, error])

  if (operation.sending) return <p role="status">处理中…</p>
  if (!pending && !saved && !error) return null
  const failed = saved?.result.items.filter((item) => !item.success) ?? []
  const succeeded = (saved?.result.items.length ?? 0) - failed.length
  return (
    <div className="care-feedback" ref={feedback} tabIndex={-1} aria-label="批量操作反馈">
      {pending && (
        <section className="care-recovery" aria-label="待确认的批量请求">
          <details>
            <summary>
              {actions[pending.body.items[0].action]} · {pending.selected.length} 件待确认
            </summary>
            <ul>
              {pending.selected.map((g) => (
                <li key={g.id}>{g.name || '未命名单品'}</li>
              ))}
            </ul>
          </details>
          {error && <p role="alert">{error.message}</p>}
          <div className="actions">
            <Button onClick={operation.resend}>重试原操作</Button>
            {operation.rejected && (
              <Button variant="outline" onClick={operation.editRejected}>
                返回编辑
              </Button>
            )}
          </div>
        </section>
      )}
      {!pending && error && <p role="alert">{error.message}</p>}
      {saved && !pending && !error && (
        <section className="care-results" aria-label="批量操作结果">
          <div className="care-result-heading">
            <strong role="status">
              {succeeded > 0 && `${succeeded} 件成功 · `}
              {failed.length} 件失败
            </strong>
          </div>
          <ul className="care-failed-items">
            {failed.map((item) => {
              const name =
                saved.selected.find((g) => g.id === item.garment_id)?.name || '未命名单品'
              return (
                <li key={item.id}>
                  <button type="button" onClick={() => onView(item.garment_id)}>
                    <span>
                      <strong>{name}</strong>
                      {item.message}
                    </span>
                    <ChevronRight size={17} aria-hidden="true" />
                  </button>
                </li>
              )
            })}
          </ul>
          <Button variant="outline" onClick={onRetry}>
            重新核对失败项
          </Button>
        </section>
      )}
    </div>
  )
}
