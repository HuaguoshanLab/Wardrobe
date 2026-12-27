import type { Garment } from './api'

type Fields = Record<string, Record<string, string>>

// 已退出优先。仅凭历史原因不能把可穿单品标为待洗或维修中。
export function wearState(item: Garment) {
  if (item.ownership === 'retired') return 'retired'
  if (item.availability === 'available') return 'available'
  const reason = item.lifecycle.unavailable_reason
  return reason === 'washing' || reason === 'repair' ? reason : 'unavailable'
}

export const wearLabels = {
  available: '可穿',
  washing: '待洗',
  repair: '维修中',
  unavailable: '暂不可用',
}

export function garmentSummary(item: Garment, fields: Fields = {}) {
  const category = fields.category?.[item.category ?? ''] || ''
  const name = item.name || category || '未命名单品'
  const state = wearState(item)
  return {
    name,
    category,
    state,
    status:
      (state === 'retired' ? '已退出' : wearLabels[state]) +
      (item.is_demo && !name.includes('示例') ? ' · 示例' : ''),
    seasons: item.seasons.map((s) => fields.seasons?.[s] ?? s).join('·') || '季节未标注',
  }
}
