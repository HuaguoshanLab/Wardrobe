import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { CircleCheck } from 'lucide-react'
import { Button } from '../../../components/ui/button'
import { SheetFooter } from '../../../components/ui/sheet'
import { waitForSheetCleanup } from '../../../components/ui/sheet-history'
import { actions } from './api'
import type { CareOperation } from './use-care-operation'

const completed = {
  mark_washing: '已标为待洗',
  wash_done: '已恢复可穿',
  tags_add: '已添加标签',
  tags_remove: '已移除标签',
  location_set: '已更新收纳位置',
  location_clear: '已清空收纳位置',
}

export function CareResults({
  operation,
  onRetry,
  returnTo,
  quick,
}: {
  operation: CareOperation
  onRetry: () => void
  returnTo: string
  quick?: { finish: () => void; view: (id: string) => void }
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
      feedback.current?.scrollIntoView({ block: 'start' })
    })
    return () => {
      cancelled = true
    }
  }, [saved, error])
  if (!pending && !saved && !error) return null
  const failed = saved?.result.items.filter((i) => !i.success) ?? []
  const succeeded = saved?.result.items.filter((i) => i.success) ?? []
  const done = quick && succeeded.length > 0 && !failed.length
  const name = (id: string) => saved?.selected.find((g) => g.id === id)?.name || '未命名单品'
  return (
    <div className="care-feedback" ref={feedback} tabIndex={-1} aria-label="批量操作反馈">
      {pending && (
        <section className="panel care-recovery" aria-label="待确认的批量请求">
          <span className="care-kicker">{operation.sending ? '处理中' : '结果待确认'}</span>
          <h2>{operation.sending ? '正在逐件处理…' : '这次操作还没有收到完整结果'}</h2>
          <p>
            <strong>{actions[pending.body.items[0].action]}</strong> · {pending.selected.length} 件
          </p>
          <details>
            <summary>查看本次处理的单品</summary>
            <ul>
              {pending.selected.map((g) => (
                <li key={g.id}>{g.name || '未命名单品'}</li>
              ))}
            </ul>
          </details>
          <p>刷新不会自动重发。使用原请求读取结果，已完成的单品不会重复处理。</p>
          {error && <p role="alert">{error.message}</p>}
          <div className="actions">
            <Button disabled={operation.sending} onClick={operation.resend}>
              {operation.sending ? '正在处理，请稍候' : '重发原批量请求'}
            </Button>
            {operation.rejected && (
              <Button variant="outline" onClick={operation.editRejected}>
                请求被拒绝，返回编辑
              </Button>
            )}
          </div>
        </section>
      )}
      {!pending && error && <p role="alert">{error.message}</p>}
      {saved && !pending && !error && (
        <section
          className={quick ? 'care-results quick-results' : 'panel care-results'}
          data-partial={!!failed.length}
          aria-label="批量操作结果"
        >
          {done ? (
            <p role="status" className="quick-done">
              <CircleCheck size={22} aria-hidden="true" />
              {succeeded.length} 件衣服{completed[saved.body.items[0].action]}
            </p>
          ) : (
            <>
              <span className="care-kicker">
                {failed.length ? '还有单品需要处理' : '本次处理完成'}
              </span>
              <h2>{actions[saved.body.items[0].action]}</h2>
              <p role="status" className="care-result-count">
                成功 {succeeded.length} 件，未成功 {failed.length} 件
              </p>
            </>
          )}
          {!!failed.length && (
            <>
              <p>成功项已移出选择。下面的单品保持原样，可查看状态后重新核对。</p>
              <ul className="care-failed-items">
                {failed.map((i) => (
                  <li key={i.id}>
                    <strong>{name(i.garment_id)}</strong>
                    <span>未成功 · {i.message}</span>
                    {quick ? (
                      <button className="text-link" onClick={() => quick.view(i.garment_id)}>
                        查看此单品状态
                      </button>
                    ) : (
                      <Link
                        className="text-link"
                        to={`/wardrobe/${i.garment_id}`}
                        state={{ careReturn: returnTo }}
                      >
                        查看此单品状态
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
              <Button variant="outline" disabled={operation.busy} onClick={onRetry}>
                只选未成功项，重新核对
              </Button>
            </>
          )}
          {!!succeeded.length && (
            <details className="care-success-details">
              <summary>查看 {succeeded.length} 件成功明细</summary>
              <ul>
                {succeeded.map((i) => (
                  <li key={i.id}>
                    <strong>{name(i.garment_id)}</strong>
                    <span>成功 · {i.changed ? i.message : '已符合设置，无需修改'}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {done ? (
            <SheetFooter>
              <div className="quick-done-actions">
                <Button variant="outline" onClick={operation.dismiss}>
                  继续多选
                </Button>
                <Button onClick={quick.finish}>完成</Button>
              </div>
            </SheetFooter>
          ) : (
            <div className="care-result-footer">
              <p className="care-help">此处保留当次结果，之后的修改以单品当前资料为准。</p>
              <Button variant="outline" disabled={operation.busy} onClick={operation.dismiss}>
                收起结果
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
