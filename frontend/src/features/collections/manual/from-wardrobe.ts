import type { Garment } from '../../wardrobe'
import { draftSchema, emptyDraft, pick } from './draft'

export type ManualChoice = {
  message: string
  merge?: () => ManualChoice | null
}

export function hasManualDraft() {
  try {
    if (localStorage.getItem('wardrobe.manual.new.pending')) return true
    const draft = draftSchema.safeParse(
      JSON.parse(localStorage.getItem('wardrobe.manual.new.draft') ?? 'null'),
    )
    return (
      draft.success && !!(draft.data.items.length || draft.data.notes || draft.data.mode === 'wear')
    )
  } catch {
    return false
  }
}

// 仅响应用户主动选衣，不覆盖其他搭配草稿或待确认请求。
export function prepareManualSelection(selection: Garment[]): ManualChoice | null {
  const draftKey = 'wardrobe.manual.new.draft'
  const pendingKey = 'wardrobe.manual.new.pending'
  const storageError = { message: '无法保存所选衣服，请检查浏览器存储空间。' }
  try {
    if (localStorage.getItem(pendingKey))
      return { message: '上次保存的结果还未确认。请先查看原搭配，已选衣服会保留。' }
    const raw = localStorage.getItem(draftKey)
    const current = raw ? draftSchema.parse(JSON.parse(raw)) : emptyDraft()
    const additions = selection.filter((g) => !current.items.some((item) => item.id === g.id))
    if (!additions.length) return null
    if (current.items.length + additions.length > 20)
      return {
        message: `草稿已有 ${current.items.length} 件，再加入 ${additions.length} 件会超过 20 件。请先调整选择。`,
      }
    const save = (): ManualChoice | null => {
      try {
        if (localStorage.getItem(pendingKey) || localStorage.getItem(draftKey) !== raw)
          return { message: '手动搭配已在其他页面更新，请先查看最新草稿。' }
        localStorage.setItem(
          draftKey,
          JSON.stringify({
            ...current,
            items: [...current.items, ...additions.map(pick)],
            acknowledged: false,
          }),
        )
        return null
      } catch {
        return storageError
      }
    }
    if (current.items.length || current.notes || current.mode === 'wear') {
      return {
        message: `草稿已有 ${current.items.length} 件，加入这次新选的 ${additions.length} 件？原有单品、保存方式、日期和备注都会保留。`,
        merge: save,
      }
    }
    return save()
  } catch {
    return { message: '无法读取原搭配草稿。已保留原内容，请先查看手动搭配。' }
  }
}
