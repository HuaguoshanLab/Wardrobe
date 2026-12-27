import { expect, it } from 'vitest'
import { listFilters, resetExtraFilters, setFilter, setLocation } from './list-filters'
import { locationScope } from './locations/api'

const fromUrl = (search: string) => listFilters(new URLSearchParams(search))

it('只保留可见筛选，旧工具参数、游标、非法标签和孤立的位置不再污染列表查询', () => {
  const filters = fromUrl(
    'tab=care&limit=500&cursor=bad&group=washing&q=外套&tag_id=bad&location=衣柜&season=spring',
  )
  expect(Object.fromEntries(filters)).toEqual({ q: '外套', season: 'spring' })
  expect(fromUrl('location_mode=named&location=+++&ownership=bad&wear_state=bad').size).toBe(0)
  expect(fromUrl('q=' + '衣'.repeat(130)).get('q')).toHaveLength(100)
})

it.each(['available', 'washing', 'repair', 'unavailable'])(
  '卡片状态 %s 在衣橱与位置查询中只有一套口径',
  (state) => {
    const old = fromUrl('category=top&availability=unavailable')
    expect(old.get('availability')).toBe('unavailable')
    const filters = listFilters(setFilter(old, 'wear_state', state))
    expect(Object.fromEntries(filters)).toEqual({ category: 'top', wear_state: state })
    const named = setLocation(filters, { mode: 'named', location: 'A%_&柜' })
    expect(locationScope(Object.fromEntries(named)).toString()).toBe(filters.toString())
    expect(setFilter(named, 'wear_state', '').has('wear_state')).toBe(false)
    expect(resetExtraFilters(named)).toEqual(
      setLocation(fromUrl('category=top'), { mode: 'named', location: 'A%_&柜' }),
    )
  },
)

it('切换到已退出档案后移除穿着状态限制，其余条件及位置保留', () => {
  const filters = fromUrl('q=牛仔&season=summer&wear_state=repair&location_mode=unassigned')
  const retired = listFilters(setFilter(filters, 'ownership', 'retired'))
  expect(Object.fromEntries(retired)).toEqual({
    q: '牛仔',
    season: 'summer',
    location_mode: 'unassigned',
    ownership: 'retired',
  })
  expect(fromUrl('ownership=all&availability=available').get('wear_state')).toBe('available')
})
