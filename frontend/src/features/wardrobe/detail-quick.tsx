import { useLayoutEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { ItemEditor } from './use-item-editor'
import { ItemStatusForm } from './item-editor'
import { Button } from '../../components/ui/button'
import { ApiError } from '../../lib/http'
import { Sheet } from '../../components/ui/sheet'
import { useOperation } from '../../lib/use-operation'
import { garmentSchema, getGarment, type Garment } from './api'
import { draftFor, LifecycleForm, type LifeDraft } from './lifecycle-form'
import { getLifecycle, lifecycleNames, type LifecycleEvent } from './lifecycle-api'
import { ExitCheck } from './exit-check'

type QuickAction = 'restore' | 'retire'

export function useDetailChange(id: string, notify: (message: string) => void, onSaved = notify) {
  const client = useQueryClient()
  const [draft, setDraft] = useState<LifeDraft | null>(null)
  const [dirty, setDirty] = useState(false)
  const [reading, setReading] = useState(false)
  const [readError, setReadError] = useState('')
  const focus = useRef<HTMLElement | null>(null)
  const reset = () => {
    setDraft(null)
    setReadError('')
    setDirty(false)
  }
  const op = useOperation(`garment-detail.${id}`, (data) => {
    // A retry can return an older receipt than the active query's most recent read.
    const result = garmentSchema.safeParse(data)
    if (result.success && result.data.id === id) {
      client.setQueryData<Garment>(['garment', id], (old) =>
        old && old.version >= result.data.version ? old : result.data,
      )
    }
    reset()
    onSaved('已保存')
  })
  function send(change: LifeDraft) {
    setReadError('')
    const { version, action, occurred_on, reason, changes } = change
    op.send(`/garments/${id}/lifecycle`, 'POST', {
      expected_version: version,
      action,
      occurred_on,
      reason,
      changes,
      ...(change.related_event_id ? { related_event_id: change.related_event_id } : {}),
    })
  }
  function open(
    item: Garment,
    action: QuickAction,
    trigger?: HTMLElement,
    related?: string | null,
  ) {
    if (trigger) focus.current = trigger
    setDraft({ ...draftFor(item, action), related_event_id: related ?? null })
    setDirty(false)
    notify('')
  }
  function restore(item: Garment) {
    notify('')
    send({
      ...draftFor(item, 'availability'),
      changes: { availability: 'available', unavailable_reason: null },
    })
  }
  async function refresh() {
    setReading(true)
    setReadError('')
    try {
      const latest = await client.fetchQuery({
        queryKey: ['garment', id],
        queryFn: () => getGarment(id),
        staleTime: 0,
      })
      op.discard()
      if (
        draft &&
        (draft.action === 'correct' || (draft.action === 'retire' && latest.ownership === 'owned'))
      ) {
        setDraft({ ...draft, version: latest.version })
        setReadError('已更新，请重新核对后保存。')
      } else {
        reset()
        notify('已更新，请重新选择操作。')
      }
    } catch {
      setReadError('读取失败，请重试。')
    } finally {
      setReading(false)
    }
  }
  return {
    op,
    reading,
    readError,
    refresh,
    draft,
    focus,
    dirty,
    reset,
    send,
    open,
    restore,
    correct: (item: Garment, event: LifecycleEvent) => {
      focus.current = document.activeElement as HTMLElement
      setDraft(draftFor(item, 'correct', event))
      setDirty(false)
      notify('')
    },
    edit: (value: LifeDraft) => {
      setReadError('')
      setDraft(value)
      setDirty(true)
    },
  }
}
export type DetailChange = ReturnType<typeof useDetailChange>

export function DetailChangeSheet({
  item,
  change,
  editor,
  onClose,
  message,
  loading,
  trigger,
}: {
  item: Garment
  change: DetailChange
  editor: ItemEditor
  onClose: () => void
  message?: ReactNode
  loading?: ReactNode
  trigger?: HTMLElement
}) {
  const { draft, op, send } = change
  const status = editor.session?.statusOnly
  // Keep the opening button until the panel finishes closing, even after drafts reset.
  const returnFocus = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (trigger || draft || status)
      returnFocus.current = trigger ?? (draft ? change.focus.current : editor.focus.current)
  }, [trigger, draft, status, change.focus, editor.focus])
  const retired = status && editor.session?.base.ownership === 'retired'
  const last = useQuery({
    queryKey: ['restore-entry', item.id, item.version],
    queryFn: () => getLifecycle(item.id),
    enabled: !!retired,
    refetchOnWindowFocus: false,
  })
  return (
    <Sheet
      title={draft ? lifecycleNames[draft.action] : '单品状态'}
      trigger={<button hidden type="button" />}
      open={!!draft || !!status || !!trigger}
      onOpenChange={(open) => {
        if (!open && !op.sending && !editor.op.sending) onClose()
      }}
      finalFocus={() => (returnFocus.current?.isConnected ? returnFocus.current : false)}
    >
      {draft ? (
        <>
          {draft.action === 'retire' ? (
            <ExitCheck id={item.id} change={change} />
          ) : (
            <LifecycleForm
              draft={draft}
              setDraft={change.edit}
              subtypes={[]}
              busy={op.busy}
              onSave={() => send(draft)}
            />
          )}
          <ChangeFeedback change={change} />
        </>
      ) : status ? (
        <>
          {message}
          {retired ? (
            <>
              <p>这件单品已退出衣橱，撤销后可以重新使用。</p>
              {last.isFetching && <p role="status">正在读取退出记录…</p>}
              {last.isError && (
                <Button variant="outline" onClick={() => void last.refetch()}>
                  重试读取记录
                </Button>
              )}
              <Button
                disabled={!last.data?.last_exit_event_id || last.isFetching || last.isError}
                onClick={() => {
                  change.open(
                    editor.session!.base,
                    'restore',
                    editor.focus.current ?? undefined,
                    last.data?.last_exit_event_id,
                  )
                  editor.reset()
                }}
              >
                撤销退出
              </Button>
            </>
          ) : (
            <ItemStatusForm
              editor={editor}
              onCancel={onClose}
              onRetire={() => {
                change.open(editor.session!.base, 'retire', editor.focus.current ?? undefined)
                editor.reset()
              }}
            />
          )}
        </>
      ) : (
        loading
      )}
    </Sheet>
  )
}

export function ChangeFeedback({ change }: { change: DetailChange }) {
  const { op, reading, readError, refresh } = change
  if (reading) return <p role="status">正在读取…</p>
  if (op.sending) return <p role="status">正在保存…</p>
  if (!op.pending && !op.error) return readError ? <p role="status">{readError}</p> : null
  const rejected = op.error instanceof ApiError && [400, 409, 422].includes(op.error.status)
  return (
    <div className="detail-save-error">
      <p role="alert">{readError || op.error?.message || '上次操作结果尚未确认。'}</p>
      <div className="actions">
        {!rejected && op.pending && <Button onClick={op.resend}>重发同一操作</Button>}
        <Button variant="outline" onClick={() => void refresh()}>
          {rejected
            ? change.dirty
              ? '保留输入并读取最新版本'
              : '重新读取单品'
            : '放弃待发操作并刷新'}
        </Button>
      </div>
    </div>
  )
}
