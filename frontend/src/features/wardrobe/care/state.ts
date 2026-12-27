import { useState } from 'react'
import { z } from 'zod'
import { garmentSchema, type Garment } from '../api'
import { wearLabels, wearState } from '../garment-summary'
import { actionSchema } from './api'

export const draftSchema = z.object({
  selected: z
    .array(garmentSchema)
    .max(20)
    .refine((items) => new Set(items.map((g) => g.id)).size === items.length),
  action: actionSchema,
  tag_ids: z.array(z.uuid()).max(30),
  location: z.string().max(120),
})
export type CareDraft = z.infer<typeof draftSchema>
export const initialDraft: CareDraft = {
  selected: [],
  action: 'wash_done',
  tag_ids: [],
  location: '',
}
export function readStored<T>(key: string, schema: z.ZodType<T>): T | null {
  try {
    return schema.parse(JSON.parse(localStorage.getItem(key) ?? 'null'))
  } catch {
    return null
  }
}
const draftKey = 'wardrobe.care.draft'

export function forgetDeletedSelection(id: string) {
  const draft = readStored(draftKey, draftSchema)
  if (!draft?.selected.some((g) => g.id === id)) return
  // 待确认请求与失败回执有各自的快照，绝不改写其载荷。
  const selected = draft.selected.filter((g) => g.id !== id)
  try {
    localStorage.setItem(
      draftKey,
      JSON.stringify(selected.length ? { ...draft, selected } : initialDraft),
    )
  } catch {
    // 已删除的单品不会重新提交，下次核对会提示移除失效项。
    return
  }
}

export function useCareDraft() {
  const [draft, set] = useState(() => readStored(draftKey, draftSchema) ?? initialDraft)
  const [storageError, setStorageError] = useState('')
  function update(next: CareDraft) {
    // 清空或完成整批后，下一批不能沿用上次选中的标签和位置。
    if (!next.selected.length) next = initialDraft
    try {
      localStorage.setItem(draftKey, JSON.stringify(next))
      set(next)
      setStorageError('')
      return true
    } catch {
      setStorageError('浏览器无法保存草稿，请释放存储空间后重试。')
      return false
    }
  }
  function remove(ids: string[]) {
    return update({ ...draft, selected: draft.selected.filter((g) => !ids.includes(g.id)) })
  }
  function toggle(item: Garment) {
    if (draft.selected.some((g) => g.id === item.id)) return remove([item.id])
    if (draft.selected.length >= 20 || item.is_demo || item.ownership !== 'owned') return false
    return update({ ...draft, selected: [...draft.selected, item] })
  }
  return { draft, update, remove, toggle, storageError }
}
export function status(item: Garment) {
  const state = wearState(item)
  if (state === 'retired') return '已退出衣橱'
  if (item.is_demo) return '示例单品'
  return wearLabels[state]
}
