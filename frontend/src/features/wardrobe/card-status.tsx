import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '../../components/ui/button'
import { Sheet } from '../../components/ui/sheet'
import { getGarment, type Garment } from './api'
import { ChangeFeedback, DetailChangeSheet, useDetailChange } from './detail-quick'
import { ItemEditorFeedback } from './item-editor'
import { useItemEditor } from './use-item-editor'

export type CardTarget = { item: Garment; trigger: HTMLButtonElement }

export function CardStatus({
  target,
  onClose,
}: {
  target: CardTarget
  onClose: (text?: string) => void
}) {
  const { item, trigger } = target
  const [confirm, setConfirm] = useState(false)
  const [message, setMessage] = useState('')
  const editor = useItemEditor(item.id, setMessage, onClose)
  const change = useDetailChange(item.id, setMessage, onClose)
  const busy = editor.op.sending || editor.reading || change.op.sending || change.reading
  const dirty = editor.needsConfirmation || change.dirty
  const pending = !!editor.op.pending || !!change.op.pending
  // The list omits manual decisions. Fetch their current version only for the tapped card.
  const idle = !editor.session && !change.draft && !pending && !busy
  const query = useQuery({
    queryKey: ['garment', item.id],
    queryFn: async () => {
      const latest = await getGarment(item.id)
      if (latest.id !== item.id) throw new Error('单品信息不匹配')
      return latest
    },
    enabled: idle,
    staleTime: 0,
    refetchOnWindowFocus: false,
  })
  useEffect(() => {
    if (idle && query.data && !query.isFetching && !query.isError)
      editor.openStatus(query.data, trigger)
  }, [idle, query.data, query.isFetching, query.isError, editor, trigger])
  useEffect(() => {
    if (!dirty && !busy) return
    const prevent = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', prevent)
    return () => window.removeEventListener('beforeunload', prevent)
  }, [dirty, busy])
  const close = () => {
    if (busy) return
    if (dirty) setConfirm(true)
    else onClose()
  }
  return (
    <>
      <DetailChangeSheet
        item={query.data ?? item}
        change={change}
        editor={editor}
        onClose={close}
        trigger={trigger}
        message={
          message && (
            <p className="detail-notice" role="status">
              {message}
            </p>
          )
        }
        loading={
          pending || busy ? (
            <>
              <ItemEditorFeedback editor={editor} />
              <ChangeFeedback change={change} />
            </>
          ) : query.isError ? (
            <div role="alert">
              <p>单品状态读取失败。</p>
              <Button variant="outline" onClick={() => void query.refetch()}>
                重新读取单品
              </Button>
            </div>
          ) : (
            <p role="status">正在读取单品状态…</p>
          )
        }
      />
      <Sheet
        title="放弃未保存的修改？"
        open={confirm}
        onOpenChange={setConfirm}
        trigger={<button hidden type="button" />}
      >
        <p>
          {pending && !editor.rejected
            ? '保存结果尚未确认，关闭后仍可重试。'
            : '离开后，本次修改不会保存。'}
        </p>
        <div className="actions">
          <Button onClick={() => setConfirm(false)}>继续编辑</Button>
          <Button
            variant="outline"
            onClick={() => {
              editor.reset()
              onClose()
            }}
          >
            放弃修改
          </Button>
        </div>
      </Sheet>
    </>
  )
}
