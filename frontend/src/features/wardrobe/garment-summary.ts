import type { Garment } from './api'

type Fields = Record<string, Record<string, string>>

// Ownership takes precedence. A saved reason alone never makes a wearable item unavailable.
export function wearState(item: Garment) {
  if (item.ownership === 'retired') return 'retired'
  if (item.availability === 'available') return 'available'
  const reason = item.lifecycle.unavailable_reason
  return reason === 'washing' || reason === 'repair' ? reason : 'unavailable'
}

const stateNames = {
  available: '可穿',
  washing: '待洗',
  repair: '维修中',
  unavailable: '暂不可用',
  retired: '已退出',
}

export function garmentSummary(item: Garment, fields: Fields = {}) {
  const category = fields.category?.[item.category ?? ''] || ''
  const name = item.name || category || '未命名单品'
  const state = wearState(item)
  return {
    name,
    category,
    state,
    status: stateNames[state] + (item.is_demo && !name.includes('示例') ? ' · 示例' : ''),
    seasons: item.seasons.map((s) => fields.seasons?.[s] ?? s).join('·') || '季节未标注',
  }
}
