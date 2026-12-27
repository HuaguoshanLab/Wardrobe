import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { garmentSchema } from '../api'
import { WardrobePage } from '../page'
import { forgetDeletedSelection, initialDraft } from './state'
import type { CareBatch } from './api'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const garment = (n: number) =>
  garmentSchema.parse({
    id: id(n),
    image_asset_id: id(99),
    version: 1,
    created_at: '2026-10-30T00:00:00Z',
    image_url: '/test.png',
    has_cutout: false,
    is_demo: false,
    name: `单品 ${n}`,
    category: 'top',
    color_codes: [],
    seasons: [],
    occasion_codes: [],
    style_codes: [],
    material: null,
    thickness: null,
    warmth: null,
    custom_tag_ids: [],
    availability: 'available',
    display_variant: 'original',
  })
const envelope = (data: unknown) => ({ data, request_id: id(99) })
let reads: string[] = []
let writes: { key: string | null; body: CareBatch }[] = []
let lose = false
const server = setupServer(
  http.get('/api/v1/taxonomies', () =>
    HttpResponse.json(envelope({ version: 1, fields: { category: { top: '上衣' } } })),
  ),
  http.get('/api/v1/tags', () =>
    HttpResponse.json(envelope([{ id: id(90), name: '日常', version: 1 }])),
  ),
  http.get('/api/v1/garments', ({ request }) => {
    const url = new URL(request.url)
    reads.push(url.search)
    return HttpResponse.json(
      envelope({
        items: url.searchParams.get('q')
          ? []
          : url.searchParams.get('cursor')
            ? [garment(3)]
            : [garment(1), garment(2)],
        next_cursor: url.searchParams.get('cursor') ? null : id(2),
      }),
    )
  }),
  http.get('/api/v1/garments/:gid', ({ params }) =>
    HttpResponse.json(envelope({ ...garment(Number(String(params.gid).slice(-12))), version: 2 })),
  ),
  http.post('/api/v1/wardrobe/care/actions', async ({ request }) => {
    const body = (await request.json()) as CareBatch
    writes.push({ key: request.headers.get('Idempotency-Key'), body })
    if (lose) {
      lose = false
      return HttpResponse.error()
    }
    return HttpResponse.json(
      envelope({
        items: body.items.map((i, n) => ({
          id: i.id,
          garment_id: i.garment_id,
          success: n === 0,
          changed: n === 0,
          code: n === 0 ? 'UPDATED' : 'STATE_CONFLICT',
          message: n === 0 ? '已完成' : '已改为维修',
          garment: n === 0 ? garment(Number(i.garment_id.slice(-12))) : null,
        })),
      }),
    )
  }),
)
beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn()
  server.listen({ onUnhandledRequest: 'error' })
})
afterAll(() => server.close())
afterEach(() => {
  server.resetHandlers()
  reads = []
  writes = []
  lose = false
  localStorage.clear()
  sessionStorage.clear()
})
function mount() {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter
        initialEntries={['/wardrobe', { pathname: '/wardrobe', state: { selectClothes: true } }]}
      >
        <WardrobePage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
const pick = (n: number) => screen.findByRole('checkbox', { name: '选择：单品 ' + n })
const button = (name: string) => screen.findByRole('button', { name })
const seed = (count: number) =>
  localStorage.setItem(
    'wardrobe.care.draft',
    JSON.stringify({
      ...initialDraft,
      selected: Array.from({ length: count }, (_, n) => garment(n + 1)),
    }),
  )

it('保留多选底部五个动作，未选中时不允许提交', async () => {
  mount()
  await pick(1)
  expect(screen.getByRole('link', { name: '手动搭配' })).toHaveAttribute(
    'href',
    '/collections/manual',
  )
  for (const label of ['标待洗', '洗好了', '标签', '位置'])
    expect(await button(label)).toBeDisabled()
  expect(writes).toHaveLength(0)
})

it('跨页选择后搜索、刷新仍保留已选衣服，不会选中其他衣服', async () => {
  const user = userEvent.setup()
  const view = mount()
  await user.click(await pick(1))
  await user.click(await button('加载更多'))
  await user.click(await pick(3))
  await user.type(screen.getByLabelText('搜索衣服'), '不存在')
  await waitFor(() =>
    expect(reads.some((q) => new URLSearchParams(q).get('q') === '不存在')).toBe(true),
  )
  await button('已选 2 件')
  view.unmount()
  mount()
  expect(await pick(1)).toBeChecked()
  expect(await pick(2)).not.toBeChecked()
  await user.click(await button('加载更多'))
  expect(await pick(3)).toBeChecked()
  expect(writes).toHaveLength(0)
})

it('提交时复核最新版本，丢失响应时原样重发，只保留失败项', async () => {
  const user = userEvent.setup()
  let view = mount()
  await user.click(await pick(1))
  await user.click(await pick(2))
  await user.click(await button('标待洗'))
  await screen.findAllByText('资料已更新，请核对。')
  expect(writes).toHaveLength(0)
  lose = true
  await user.click(await button('确认标为待洗'))
  await screen.findByRole('alert')
  expect(writes).toHaveLength(1)
  expect(
    writes[0].body.items.every((i) => i.expected_version === 2 && i.action === 'mark_washing'),
  ).toBe(true)
  view.unmount()
  view = mount()
  await button('重试原操作')
  expect(writes).toHaveLength(1)
  await user.click(await button('重试原操作'))
  await screen.findByText('1 件成功 · 1 件失败')
  expect(writes[1]).toEqual(writes[0])
  expect(localStorage.getItem('wardrobe.care.pending')).toBeNull()
  expect(
    JSON.parse(localStorage.getItem('wardrobe.care.draft')!).selected.map(
      (g: { id: string }) => g.id,
    ),
  ).toEqual([id(2)])
  view.unmount()
  mount()
  const result = await screen.findByRole('region', { name: '批量操作结果' })
  expect(result).toHaveTextContent('单品 2')
  expect(result).not.toHaveTextContent('成功明细')
  await user.click(await button('重新核对失败项'))
  expect(await screen.findByText('核对 1 件衣服')).toBeInTheDocument()
  expect(localStorage.getItem('wardrobe.care.result')).toBeNull()
  expect(writes).toHaveLength(2)
})

it('已选 20 件时仍可取消选择，不会静默添加更多衣服', async () => {
  seed(20)
  server.use(
    http.get('/api/v1/garments', () =>
      HttpResponse.json(envelope({ items: [garment(1), garment(21)], next_cursor: null })),
    ),
  )
  const user = userEvent.setup()
  mount()
  expect(await pick(21)).toBeDisabled()
  await user.click(await pick(1))
  expect(await pick(21)).toBeEnabled()
  expect(await pick(21)).not.toBeChecked()
  expect(writes).toHaveLength(0)
})

it('批量位置不可为空，清空需要明确选择并确认', async () => {
  seed(1)
  const user = userEvent.setup()
  mount()
  await user.click(await button('位置'))
  await user.type(screen.getByLabelText('新收纳位置'), '  ')
  expect(screen.queryByText('确认修改收纳位置')).not.toBeInTheDocument()
  await user.type(screen.getByLabelText('新收纳位置'), '第一层')
  await screen.findByText('新位置：第一层')
  await user.click(await button('清空收纳位置'))
  await button('确认清空收纳位置')
  expect(writes).toHaveLength(0)
})

it.each(['标待洗', '洗好了'])('维修中的单品禁止执行%s，不会误改为可穿', async (label) => {
  seed(1)
  server.use(
    http.get('/api/v1/garments/:gid', () =>
      HttpResponse.json(
        envelope({
          ...garment(1),
          availability: 'unavailable',
          lifecycle: { unavailable_reason: 'repair' },
        }),
      ),
    ),
  )
  const user = userEvent.setup()
  mount()
  await user.click(await button(label))
  await screen.findByText('维修中 → 保持原状')
  await user.click(await button('重新选择'))
  expect(await pick(1)).toBeChecked()
  expect(writes).toHaveLength(0)
})

it('无法读取单品时点名提示并阻止提交', async () => {
  seed(1)
  server.use(http.get('/api/v1/garments/:gid', () => HttpResponse.error()))
  const user = userEvent.setup()
  mount()
  await user.click(await button('标待洗'))
  expect(await screen.findByRole('alert')).toHaveTextContent('单品 1')
  expect(await button('确认标为待洗')).toBeDisabled()
  expect(writes).toHaveLength(0)
})

it('回执缺项时保存原请求，不能报告整批成功', async () => {
  seed(1)
  server.use(
    http.post('/api/v1/wardrobe/care/actions', () => HttpResponse.json(envelope({ items: [] }))),
  )
  const user = userEvent.setup()
  mount()
  await user.click(await button('标待洗'))
  await screen.findByText('可穿 → 待洗')
  await user.click(await button('确认标为待洗'))
  expect(await screen.findByRole('alert')).toHaveTextContent('结果不完整')
  expect(localStorage.getItem('wardrobe.care.pending')).not.toBeNull()
  expect(localStorage.getItem('wardrobe.care.result')).toBeNull()
})

it('失效对象可在原面板移除，剩余单品需重新核对并明确提交', async () => {
  seed(2)
  const user = userEvent.setup()
  server.use(
    http.get('/api/v1/garments/' + id(1), () =>
      HttpResponse.json(
        {
          error: { code: 'NOT_FOUND', message: '衣服不存在或已删除' },
        },
        { status: 404 },
      ),
    ),
  )
  mount()
  await user.click(await button('标待洗'))
  expect(await screen.findByRole('alert')).toHaveTextContent('单品 1 已不存在')
  expect(await button('确认标为待洗')).toBeDisabled()
  await user.click(await button('移除失效项（1 件）'))
  await screen.findByText('核对 1 件衣服')
  await screen.findByText('可穿 → 待洗')
  expect(writes).toHaveLength(0)
  await user.click(await button('确认标为待洗'))
  await screen.findByText('1 件已标为待洗')
  expect(writes[0].body.items.map((item) => item.garment_id)).toEqual([id(2)])
})

it('核对结果串到其他单品时，不移除、不代替提交', async () => {
  seed(1)
  server.use(http.get('/api/v1/garments/:gid', () => HttpResponse.json(envelope(garment(3)))))
  const user = userEvent.setup()
  mount()
  await user.click(await button('标待洗'))
  expect(await screen.findByRole('alert')).toHaveTextContent('单品信息不匹配')
  expect(await button('确认标为待洗')).toBeDisabled()
  expect(screen.queryByText(/移除失效项/)).toBeNull()
  expect(writes).toHaveLength(0)
})

it('可主动排除维修项，只对其余单品确认，清空选衣后不复用旧位置', async () => {
  seed(2)
  server.use(
    http.get('/api/v1/garments/' + id(2), () =>
      HttpResponse.json(
        envelope({
          ...garment(2),
          availability: 'unavailable',
          lifecycle: { unavailable_reason: 'repair' },
        }),
      ),
    ),
  )
  const user = userEvent.setup()
  mount()
  await user.click(await button('标待洗'))
  await user.click(await button('仅保留可处理的 1 件'))
  await screen.findByText('核对 1 件衣服')
  expect(writes).toHaveLength(0)
  await user.keyboard('{Escape}')
  expect(await pick(2)).not.toBeChecked()
  await user.click(await button('位置'))
  await user.type(await screen.findByLabelText('新收纳位置'), '旧柜')
  await screen.findByText('新位置：旧柜')
  await user.keyboard('{Escape}')
  await user.click(await button('清空'))
  await user.click(await pick(2))
  await user.click(await button('位置'))
  expect(await screen.findByLabelText('新收纳位置')).toHaveValue('')
  expect(writes).toHaveLength(0)
})

it('删除单品只移除对应选择，不改写待确认载荷和其他单品', () => {
  seed(2)
  localStorage.setItem('wardrobe.care.pending', '原始请求')
  forgetDeletedSelection(id(1))
  const stored = () => JSON.parse(localStorage.getItem('wardrobe.care.draft')!)
  expect(stored().selected.map((g: { id: string }) => g.id)).toEqual([id(2)])
  forgetDeletedSelection(id(2))
  expect(stored()).toEqual(initialDraft)
  expect(localStorage.getItem('wardrobe.care.pending')).toBe('原始请求')
})

it('回执中的快照属于另一件衣服时不报成功，保留同键重试入口', async () => {
  seed(1)
  const user = userEvent.setup()
  server.use(
    http.post('/api/v1/wardrobe/care/actions', async ({ request }) => {
      const { items } = (await request.json()) as CareBatch
      return HttpResponse.json(
        envelope({
          items: [
            {
              ...items[0],
              success: true,
              changed: true,
              code: 'UPDATED',
              message: '已完成',
              garment: garment(2),
            },
          ],
        }),
      )
    }),
  )
  mount()
  await user.click(await button('标待洗'))
  await screen.findByText('可穿 → 待洗')
  await user.click(await button('确认标为待洗'))
  expect(await screen.findByRole('alert')).toHaveTextContent('结果不完整')
  expect(screen.queryByText('1 件已标为待洗')).toBeNull()
  expect(await button('重试原操作')).toBeEnabled()
  expect(JSON.parse(localStorage.getItem('wardrobe.care.pending')!).selected[0].id).toBe(id(1))
})
