import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { getLifecycle } from './lifecycle-api'
import { garmentReturn, wardrobeReturn } from './return-context'

const id = '00000000-0000-4000-8000-000000000001'
const history = {
  items: [],
  next_cursor: null,
  wear_days: 0,
  first_worn_on: null,
  last_worn_on: null,
}
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

it('单品穿着天数来自单品档案，翻页不请求旧统计页', async () => {
  const urls: URL[] = []
  server.use(
    http.get('/api/v1/garments/:id/lifecycle', ({ request }) => {
      const url = new URL(request.url)
      urls.push(url)
      return HttpResponse.json({
        request_id: id,
        data: {
          ...history,
          wear_days: 12,
          first_worn_on: '2026-10-20',
          last_worn_on: '2026-12-01',
          next_cursor: urls.length === 1 ? 8 : null,
        },
      })
    }),
  )
  const first = await getLifecycle(id)
  expect(first.wear_days).toBe(12)
  const second = await getLifecycle(id, first.next_cursor!)
  expect(second.wear_days).toBe(12)
  expect(second.last_worn_on).toBe('2026-12-01')
  expect(urls.map((url) => url.search)).toEqual(['', '?cursor=8'])
})

it('零穿着保留未知日期', async () => {
  server.use(
    http.get('/api/v1/garments/:id/lifecycle', () =>
      HttpResponse.json({ request_id: id, data: history }),
    ),
  )
  expect(await getLifecycle(id)).toMatchObject(history)
})
it('档案读取失败或缺少天数时不当作零次穿着', async () => {
  server.use(http.get('/api/v1/garments/:id/lifecycle', () => HttpResponse.error()))
  await expect(getLifecycle(id)).rejects.toThrow()
  server.use(
    http.get('/api/v1/garments/:id/lifecycle', () =>
      HttpResponse.json({ request_id: id, data: { ...history, wear_days: null } }),
    ),
  )
  await expect(getLifecycle(id)).rejects.toThrow()
})
it('旧返回路径和外部地址不可用作多选或单品返回目标', () => {
  for (const path of [
    '/wardrobe/usage',
    '/wardrobe/care?group=all',
    '/wardrobe/organization',
    '/wardrobe/seasonal/' + id,
    '/wardrobe/inventory',
    '//example.invalid',
  ]) {
    expect(wardrobeReturn({ wardrobeReturn: path })).toBeNull()
    expect(
      garmentReturn({ selectionReturn: path, careReturn: path, seasonalReturn: path }).to,
    ).toBe('/wardrobe')
  }
})
it('多选返回保留原衣橱筛选条件', () => {
  const selected = '/wardrobe?category=bottom&season=autumn'
  expect(garmentReturn({ selectionReturn: selected }).to).toBe(selected)
  expect(garmentReturn({ wardrobeSearch: 'category=top' }).to).toBe('/wardrobe?category=top')
})
