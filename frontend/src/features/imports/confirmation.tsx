import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { Sheet, SheetFooter } from '../../components/ui/sheet'
import './confirmation.css'
import { Button } from '../../components/ui/button'
import { api } from '../../lib/http'
import { operationId } from '../../lib/id'
import { confirmationSchema, getBatch, type ImportRow } from './api'

const pendingSchema = z.object({
  key: z.string(),
  payload: z.object({ rows: z.array(z.object({ row_id: z.uuid(), expected_version: z.int() })) }),
})
export function useConfirmation(
  batchId: string,
  rows: ImportRow[],
  onSuccess: () => void,
  fields: Record<string, Record<string, string>> = {},
) {
  const key = `wardrobe.confirm.${batchId}`
  const client = useQueryClient()
  const [pending, setPending] = useState<z.infer<typeof pendingSchema> | null>(() => {
    try {
      return pendingSchema.parse(JSON.parse(localStorage.getItem(key) ?? 'null'))
    } catch {
      return null
    }
  })
  const [review, setReview] = useState<ImportRow[] | null>(null)
  const [discard, setDiscard] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const mutation = useMutation({
    mutationFn: async (operation: z.infer<typeof pendingSchema>) => {
      setPending(operation)
      localStorage.setItem(key, JSON.stringify(operation))
      return api(`/imports/${batchId}/confirm`, confirmationSchema, {
        method: 'POST',
        headers: { 'Idempotency-Key': operation.key },
        body: JSON.stringify(operation.payload),
      })
    },
    onSuccess: () => {
      localStorage.removeItem(key)
      setPending(null)
      setReview(null)
      onSuccess()
    },
  })
  const targets =
    pending?.payload.rows
      .map((item) => rows.find((row) => row.id === item.row_id))
      .filter((row): row is ImportRow => !!row) ?? []
  // Only offer another review once the refreshed batch actually contains a newer version.
  const conflicts = new Set(
    mutation.data?.rows
      .filter((item) => item.status === 'version_conflict')
      .map((item) => item.row_id),
  )
  const recheck = rows.filter(
    (row) =>
      conflicts.has(row.id) &&
      row.row_status === 'ready' &&
      mutation.variables?.payload.rows.some(
        (item) => item.row_id === row.id && item.expected_version < row.version,
      ),
  )
  return {
    blocked: !!pending || mutation.isPending || refreshing,
    sending: mutation.isPending,
    result: mutation.data,
    recheck,
    open: (next: ImportRow[]) => {
      if (!pending && next.length) {
        setError('')
        setReview(next)
      }
    },
    feedback: pending && (
      <div className="notice" role="status">
        <strong>
          {mutation.isPending ? '正在确认入库' : '上次入库结果尚未确认'} ·{' '}
          {pending.payload.rows.length} 件
        </strong>
        {!mutation.isPending && (
          <p>
            待确认对象：
            {targets
              .map((row) => `第 ${row.row_number} 行 ${row.draft.name || row.filename}`)
              .join('、') || '原请求中的单品'}
            。重试只发送原请求，不能改成当前新选择。
          </p>
        )}
        {mutation.error && (
          <p role="alert" className="error">
            {mutation.error.message}
          </p>
        )}
        <div className="actions">
          <Button disabled={mutation.isPending} onClick={() => mutation.mutate(pending)}>
            {mutation.isPending ? '正在确认…' : '重试上次确认'}
          </Button>
          <Button variant="outline" disabled={mutation.isPending} onClick={() => setDiscard(true)}>
            读取最新结果
          </Button>
        </div>
      </div>
    ),
    panels: (
      <>
        <Sheet
          title={`确认将 ${review?.length ?? 0} 件加入衣橱？`}
          trigger={<span hidden />}
          open={!!review && !pending}
          onOpenChange={(open) => {
            if (!open) setReview(null)
          }}
        >
          <p className="import-confirm-intro">
            最后核对图片与品类。确认后正式加入衣橱，其余资料仍可编辑。
          </p>
          <ul className="import-confirm-list">
            {review?.map((row) => (
              <li key={row.id}>
                {row.image_url && <img src={row.image_url} alt="" />}
                <div className="import-confirm-item">
                  <small>第 {row.row_number} 行</small>
                  <strong>{row.draft.name || row.filename}</strong>
                  <p>
                    {fields.category?.[row.draft.category ?? ''] ??
                      row.draft.category ??
                      '品类未填写'}{' '}
                    · {row.draft.availability === 'available' ? '可穿' : '暂不可用'}
                  </p>
                  <p>子类：{row.draft.subtype_name || '未填写'}</p>
                  <small>
                    {row.draft.seasons
                      .map((value) => fields.seasons?.[value] ?? value)
                      .join(' / ') || '季节未知'}
                  </small>
                  {row.analysis_notes.length > 0 && (
                    <details className="import-confirm-notes">
                      <summary>识别提醒 · {row.analysis_notes.length} 项</summary>
                      <ul>
                        {row.analysis_notes.map((note, index) => (
                          <li key={index}>{note}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <SheetFooter>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="import-confirm-actions">
              <Button variant="outline" onClick={() => setReview(null)}>
                继续核对
              </Button>
              <Button
                onClick={() => {
                  if (!review || pending) return
                  const latest = review
                    .map((item) => rows.find((row) => row.id === item.id))
                    .filter((row): row is ImportRow => row?.row_status === 'ready')
                  if (latest.length !== review.length) {
                    setError('部分单品已无法直接入库，请关闭面板后重新核对。')
                    return
                  }
                  if (latest.some((row, index) => row.version !== review[index].version)) {
                    setReview(latest)
                    setError('已显示最新内容，请重新核对后再确认。')
                    return
                  }
                  mutation.mutate({
                    key: operationId(),
                    payload: {
                      rows: review.map((row) => ({
                        row_id: row.id,
                        expected_version: row.version,
                      })),
                    },
                  })
                }}
              >
                确认入库
              </Button>
            </div>
          </SheetFooter>
        </Sheet>
        <Sheet
          title="读取最新入库结果？"
          trigger={<span hidden />}
          open={discard}
          onOpenChange={(open) => {
            if (!refreshing) setDiscard(open)
          }}
        >
          <p>
            原请求可能已经完成。成功读取后会放弃原请求重试，保留已入库的单品；请重新核对剩余项。
          </p>
          <Button
            disabled={refreshing}
            onClick={async () => {
              setRefreshing(true)
              try {
                const batch = await getBatch(batchId)
                client.setQueryData(['import', batchId], batch)
                localStorage.removeItem(key)
                setPending(null)
                setReview(null)
                setDiscard(false)
                mutation.reset()
                onSuccess()
              } catch (reason) {
                setError(reason instanceof Error ? reason.message : '读取失败')
              } finally {
                setRefreshing(false)
              }
            }}
          >
            {refreshing ? '正在读取…' : '确认读取最新结果'}
          </Button>
          {error && <p role="alert">{error}</p>}
        </Sheet>
      </>
    ),
  }
}
