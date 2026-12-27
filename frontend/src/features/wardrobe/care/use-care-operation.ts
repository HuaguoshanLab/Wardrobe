import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { garmentSchema, type Garment } from '../api'
import { ApiError } from '../../../lib/http'
import { operationId } from '../../../lib/id'
import { batchSchema, resultSchema, saveCare, type CareBatch } from './api'
import { readStored } from './state'

const pendingSchema = z.object({
  key: z.string(),
  body: batchSchema,
  selected: z.array(garmentSchema),
})
const savedSchema = z.object({
  body: batchSchema,
  result: resultSchema,
  selected: z.array(garmentSchema),
})
export type SavedCare = z.infer<typeof savedSchema>
const pendingKey = 'wardrobe.care.pending',
  resultKey = 'wardrobe.care.result'
const completedActions = {
  mark_washing: '已标为待洗',
  wash_done: '已恢复可穿',
  tags_add: '已添加标签',
  tags_remove: '已移除标签',
  location_set: '已更新位置',
  location_clear: '已清空位置',
}

function completionMessage({ body, result }: SavedCare) {
  const changed = result.items.filter((item) => item.changed).length
  if (!changed) return `${result.items.length} 件无需修改`
  const summary = `${changed} 件${completedActions[body.items[0].action]}`
  return changed === result.items.length ? summary : `${summary}，其余无需修改`
}

export function useCareOperation(selected: Garment[], onComplete: (failed: Garment[]) => void) {
  const client = useQueryClient()
  const [pending, setPending] = useState(() => readStored(pendingKey, pendingSchema))
  const [saved, setSaved] = useState(() => {
    const previous = readStored(resultKey, savedSchema)
    if (!previous) return null
    // 从失败明细返回时，已删除或主动移除的单品不再出现在重试列表。原始回执保持不变。
    const remaining = new Set(selected.map((item) => item.id))
    const items = previous.result.items.filter(
      (item) => item.success || remaining.has(item.garment_id),
    )
    return items.some((item) => !item.success) ? { ...previous, result: { items } } : null
  })
  const [completed, setCompleted] = useState<string | null>(null)
  const mutation = useMutation({
    mutationFn: async (op: z.infer<typeof pendingSchema>) => {
      // 先保存原请求和幂等键，仅在用户明确操作时发送。
      localStorage.setItem(pendingKey, JSON.stringify(op))
      setPending(op)
      const result = await saveCare(op.body, op.key)
      if (
        result.items.length !== op.body.items.length ||
        !op.body.items.every((request) =>
          result.items.some(
            (item) =>
              item.id === request.id &&
              item.garment_id === request.garment_id &&
              (!item.garment || item.garment.id === item.garment_id),
          ),
        )
      )
        throw new Error('结果不完整，请重试原操作。')
      const completed = { body: op.body, result, selected: op.selected }
      if (result.items.some((item) => !item.success)) {
        localStorage.setItem(resultKey, JSON.stringify(completed))
      } else {
        localStorage.removeItem(resultKey)
      }
      localStorage.removeItem(pendingKey)
      return completed
    },
    onSuccess: (completed) => {
      setPending(null)
      const failed = new Set(
        completed.result.items.filter((i) => !i.success).map((i) => i.garment_id),
      )
      setSaved(failed.size ? completed : null)
      setCompleted(failed.size ? null : completionMessage(completed))
      onComplete(completed.selected.filter((g) => failed.has(g.id)))
      void client.invalidateQueries()
    },
  })
  const rejected =
    mutation.error instanceof ApiError && [400, 409, 422].includes(mutation.error.status)
  return {
    rejected,
    editRejected: () => {
      if (rejected && !mutation.isPending) {
        localStorage.removeItem(pendingKey)
        setPending(null)
        mutation.reset()
      }
    },
    pending,
    saved,
    completed,
    busy: mutation.isPending || !!pending,
    sending: mutation.isPending,
    error: mutation.error,
    send: (body: CareBatch, selected: Garment[]) => {
      if (pending || mutation.isPending) return
      setCompleted(null)
      mutation.mutate({ body, selected, key: operationId() })
    },
    resend: () => {
      if (pending && !mutation.isPending) mutation.mutate(pending)
    },
    dismiss: () => {
      localStorage.removeItem(resultKey)
      setSaved(null)
    },
  }
}
export type CareOperation = ReturnType<typeof useCareOperation>
