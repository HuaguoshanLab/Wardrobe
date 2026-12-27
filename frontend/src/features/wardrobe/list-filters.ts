import { z } from 'zod'
import { wearLabels } from './garment-summary'
import type { LocationSelection } from './locations/api'

const extraKeys = ['occasion', 'availability', 'wear_state', 'tag_id', 'ownership']
const listKeys = new Set(['q', 'category', 'season', ...extraKeys, 'location_mode', 'location'])
const tagId = z.uuid()

// 只转发当前衣橱能展示和移除的筛选。游标由列表管理，旧工具参数不能影响结果。
export function listFilters(search: URLSearchParams) {
  const params = new URLSearchParams()
  for (const [key, raw] of search) {
    if (!listKeys.has(key) || !raw.trim()) continue
    if (key === 'tag_id' && !tagId.safeParse(raw).success) continue
    if (key === 'ownership' && !['retired', 'all'].includes(raw)) continue
    if (key === 'availability' && !['available', 'unavailable'].includes(raw)) continue
    if (key === 'wear_state' && !Object.hasOwn(wearLabels, raw)) continue
    if (key === 'location_mode' && !['all', 'unassigned', 'named'].includes(raw)) continue
    params.set(key, key === 'q' ? raw.slice(0, 100) : raw)
  }
  const place = params.get('location')
  if (params.get('location_mode') !== 'named') params.delete('location')
  else if (!place || place.length > 120) {
    params.delete('location_mode')
    params.delete('location')
  }
  // 旧书签的二值「不可用」包含待洗和维修。新选择统一按卡片状态查询。
  if (params.get('ownership') === 'retired') {
    params.delete('wear_state')
    params.delete('availability')
  } else if (params.has('wear_state')) {
    params.delete('availability')
  } else if (params.get('availability') === 'available') {
    params.delete('availability')
    params.set('wear_state', 'available')
  }
  return params
}

export function setFilter(current: URLSearchParams, key: string, value: string) {
  const next = new URLSearchParams(current)
  if (key === 'wear_state') next.delete('availability')
  if (value) next.set(key, value)
  else next.delete(key)
  return next
}

export function setLocation(current: URLSearchParams, value: LocationSelection | null) {
  const next = new URLSearchParams(current)
  next.delete('location')
  next.delete('location_mode')
  if (value) {
    next.set('location_mode', value.mode)
    if (value.mode === 'named' && value.location) next.set('location', value.location)
  }
  return next
}

export function resetExtraFilters(current: URLSearchParams) {
  const next = new URLSearchParams(current)
  for (const key of extraKeys) next.delete(key)
  return next
}
