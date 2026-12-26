import { expect, test } from '@playwright/test'

const id = '00000000-0000-4000-8000-000000000001'
const envelope = (data: unknown) => ({ data, request_id: id })
const base = {
  id,
  image_asset_id: id,
  version: 1,
  created_at: '',
  image_url: '/api/v1/media/mock?variant=original',
  has_cutout: true,
  is_demo: false,
  category: 'tops',
  name: '白衬衫',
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
}
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="300"><rect width="240" height="300" fill="#f0f1e9"/><path d="M70 50 20 80 40 130 65 115 65 250 175 250 175 115 200 130 220 80 170 50 140 65 100 65Z" fill="white" stroke="#d4d9cc" stroke-width="2"/></svg>'

test.beforeEach(async ({ page }) => {
  // All wardrobe writes are fulfilled locally; no user garments or paid providers are touched.
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    const path = url.pathname
    if (path.includes('/media/')) return route.fulfill({ contentType: 'image/svg+xml', body: svg })
    if (path.endsWith('/taxonomies'))
      return route.fulfill({
        json: envelope({
          version: 1,
          fields: {
            category: { tops: '上衣', pants: '裤子' },
            seasons: { spring: '春季', winter: '冬季' },
            color_codes: { white: '白色', black: '黑色' },
            occasion_codes: { daily: '日常', commute: '通勤' },
          },
        }),
      })
    if (path.endsWith('/tags') || path.endsWith('/garment-subtypes'))
      return route.fulfill({ json: envelope([]) })
    if (path.endsWith('/garments')) {
      const second = url.searchParams.has('cursor')
      return route.fulfill({
        json: envelope({
          items: Array.from({ length: second ? 4 : 20 }, (_, n) => ({
            ...base,
            id: `00000000-0000-4000-8000-${String(n + (second ? 21 : 1)).padStart(12, '0')}`,
            name: `衣服 ${n + (second ? 21 : 1)}`,
          })),
          next_cursor: second ? null : id,
        }),
      })
    }
    if (path.includes('/garments/')) {
      if (
        route.request().method() === 'PATCH' ||
        (route.request().method() === 'POST' && path.endsWith('/edit'))
      )
        return route.fulfill({
          json: envelope({ ...base, ...route.request().postDataJSON().changes, version: 2 }),
        })
      if (route.request().method() === 'DELETE') return route.fulfill({ status: 204 })
      return route.fulfill({ json: envelope({ ...base, id: path.split('/').at(-1) }) })
    }
    return route.request().method() === 'GET' ? route.continue() : route.abort('blockedbyclient')
  })
})

test('load more and return retain cards and scroll; filters have independent resets', async ({
  page,
}) => {
  await page.goto('/wardrobe?category=tops&season=spring&availability=available')
  await expect(page.locator('.garment-card')).toHaveCount(20)
  await page.getByRole('button', { name: '加载更多' }).click()
  await expect(page.locator('.garment-card')).toHaveCount(24)
  // Make the entire button visible before measuring the saved scroll position.
  const chip = page.locator('.garment-card').last().locator('button.availability')
  await chip.evaluate((button) => button.scrollIntoView({ block: 'center' }))
  const before = await page
    .getByRole('region', { name: '衣橱列表' })
    .evaluate((element) => element.scrollTop)
  await chip.click()
  await expect(page.getByRole('dialog', { name: '单品状态' })).toBeVisible()
  await expect(page.getByRole('button', { name: '可穿', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: '补记', exact: true }).click()
  const option = (name: string) => page.getByRole('button', { name, exact: true })
  await option('待洗').click()
  const note = page.getByLabel('本次说明')
  await note.fill('运动后送洗')
  await option('可穿').click()
  await expect(note).toBeVisible()
  await expect(option('保存状态')).toBeDisabled()
  await page.goBack()
  await option('继续编辑').click()
  await option('待洗').click()
  await expect(note).toHaveValue('运动后送洗')
  await page.goBack()
  await page.getByRole('button', { name: '继续编辑' }).click()
  await expect(page.getByRole('button', { name: '待洗', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await page.getByRole('button', { name: '放弃修改' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(chip).toBeFocused()
  await expect(chip).toHaveText('可穿')
  await expect(page).toHaveURL(/category=tops&season=spring&availability=available$/)
  await expect
    .poll(() =>
      page.getByRole('region', { name: '衣橱列表' }).evaluate((element) => element.scrollTop),
    )
    .toBe(before)
  await page.locator('.garment-card').last().click()
  await page.getByRole('link', { name: '返回衣橱' }).click()
  await expect(page.locator('.garment-card')).toHaveCount(24)
  await expect
    .poll(() =>
      page.getByRole('region', { name: '衣橱列表' }).evaluate((element) => element.scrollTop),
    )
    .toBe(before)
  await page.getByRole('button', { name: /^筛选/ }).click()
  await page.getByRole('button', { name: '重置更多筛选' }).click()
  await page.getByRole('button', { name: '查看结果', exact: true }).click()
  await expect(page).toHaveURL(/category=tops&season=spring$/)
  await page.getByRole('button', { name: '移除筛选：春季' }).click()
  await expect(page).toHaveURL(/category=tops$/)
})

test('点卡片才读取整理意向，遇到冲突保留草稿，断网刷新后只按原内容重试', async ({ page }) => {
  const path = '**/api/v1/garments/' + id
  let reads = 0
  let saved = false
  const attempted: { body: Record<string, unknown>; key?: string }[] = []
  const latest = () => ({
    ...base,
    version: saved ? 3 : attempted.length ? 2 : 1,
    availability: saved ? 'unavailable' : 'available',
    lifecycle: { unavailable_reason: saved ? 'washing' : null },
    manual_decision: saved
      ? { state: 'keep', note: '平时常穿', version: 5 }
      : { state: 'observe', note: '试穿', version: attempted.length ? 4 : 3 },
  })
  await page.route('**/api/v1/garments*', (r) =>
    r.fulfill({ json: envelope({ items: [latest()], next_cursor: null }) }),
  )
  await page.route(path, (r) => {
    reads++
    return r.fulfill({ json: envelope(latest()) })
  })
  await page.route(path + '/edit', (r) => {
    const req = r.request()
    attempted.push({ body: req.postDataJSON(), key: req.headers()['idempotency-key'] })
    if (attempted.length === 1)
      return r.fulfill({
        status: 409,
        json: { error: { code: 'VERSION_CONFLICT', message: '单品已更新' } },
      })
    saved = true
    if (attempted.length === 2) return r.abort('failed')
    return r.fulfill({ json: envelope(latest()) })
  })
  await page.goto('/wardrobe?category=tops')
  const chip = page.locator('button.availability')
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  const note = page.getByLabel('决定原因')
  await expect(chip).toHaveText('可穿')
  expect(reads).toBe(0)
  await chip.click()
  const intent = page.getByText('整理意向', { exact: true })
  await expect(page.locator('summary').filter({ hasText: '整理意向' })).toContainText('继续观察')
  await expect(btn('继续观察')).toBeHidden()
  await intent.click()
  await expect(btn('继续观察')).toHaveAttribute('aria-pressed', 'true')
  await expect(note).toHaveValue('试穿')
  expect(reads).toBe(1)
  await btn('继续保留').click()
  await expect(note).toHaveValue('')
  await note.fill('平时常穿')
  await btn('待洗').click()
  expect(attempted).toHaveLength(0)
  await btn('保存状态').click()
  await btn('保留修改并读取最新版本').click()
  await expect(btn('待洗')).toHaveAttribute('aria-pressed', 'true')
  await expect(note).toHaveValue('平时常穿')
  await btn('保存状态').click()
  await expect(btn('重发同一操作')).toBeVisible()
  await page.reload()
  await expect(chip).toHaveText('待洗')
  await chip.click()
  await expect(btn('重发同一操作')).toBeVisible()
  expect(attempted).toHaveLength(2)
  await btn('重发同一操作').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(/wardrobe\?category=tops$/)
  expect(attempted[0].body).toMatchObject({
    expected_version: 1,
    decision: { expected_version: 3 },
  })
  expect(attempted[1].body).toMatchObject({
    expected_version: 2,
    wear: { state: 'washing' },
    decision: { expected_version: 4, state: 'keep', note: '平时常穿' },
  })
  expect(attempted[1].key).toBeTruthy()
  expect(attempted[1].key).not.toBe(attempted[0].key)
  expect(attempted[2]).toEqual(attempted[1])
  expect(attempted).toHaveLength(3)
})

test('整理意向点选不误提交旧原因，连点与网络中断只重试同一笔', async ({ page }) => {
  const path = '**/api/v1/garments/' + id
  const requests: { body: Record<string, unknown>; key?: string }[] = []
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const latest = () => ({
    ...base,
    manual_decision: requests.length ? { state: 'observe', version: 1, note: '' } : null,
  })
  await page.route(path, (r) => r.fulfill({ json: envelope(latest()) }))
  await page.route(path + '/edit', async (r) => {
    const req = r.request()
    requests.push({ body: req.postDataJSON(), key: req.headers()['idempotency-key'] })
    if (requests.length === 1) {
      await held
      return r.abort('failed')
    }
    return r.fulfill({ json: envelope(latest()) })
  })
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/wardrobe/' + id)
  await page.locator('button.detail-state').click()
  await page.getByText('整理意向', { exact: true }).click()
  await btn('未决定').click()
  await btn('继续观察').focus()
  await page.keyboard.press('ArrowRight')
  await expect(btn('保存状态')).toHaveCount(0)
  await btn('待处理').click()
  await page.getByLabel('决定原因').fill('  ')
  await btn('保存状态').click()
  await expect(page.getByLabel('决定原因')).toBeFocused()
  await page.getByLabel('决定原因').fill('只用于待处理')
  expect(requests).toHaveLength(0)
  try {
    await btn('继续观察').dblclick()
    await expect(btn('继续观察')).toBeDisabled()
    await expect(btn('待洗')).toBeDisabled()
    await expect(btn('保存状态')).toHaveCount(0)
    await expect.poll(() => requests.length).toBe(1)
    expect(requests[0].body.decision).toEqual({ state: 'observe', note: '', expected_version: 0 })
    expect(requests[0].body).not.toHaveProperty('wear')
  } finally {
    release()
  }
  await expect(btn('重发同一操作')).toBeEnabled()
  await page.reload()
  await expect(btn('重发同一操作')).toBeEnabled()
  expect(requests).toHaveLength(1)
  await btn('重发同一操作').click()
  await expect(page.getByText('已保存', { exact: true })).toBeVisible()
  expect(requests[0].key).toBeTruthy()
  expect(requests).toEqual([requests[0], requests[0]])
})

test('卡片读取失败可重试，编辑中途单品已退出时不再提交原状态', async ({ page }) => {
  const path = '**/api/v1/garments/' + id
  let offline = true
  let writes = 0
  await page.route(path, (r) => {
    if (offline) return r.abort('failed')
    return r.fulfill({
      json: envelope(writes ? { ...base, ownership: 'retired', version: 2 } : base),
    })
  })
  await page.route(path + '/lifecycle', (r) =>
    r.fulfill({
      json: envelope({
        last_exit_event_id: id,
        items: [],
        next_cursor: null,
        wear_days: 0,
        first_worn_on: null,
        last_worn_on: null,
      }),
    }),
  )
  await page.route(path + '/edit', (r) => {
    writes++
    return r.fulfill({
      status: 409,
      json: { error: { code: 'VERSION_CONFLICT', message: '单品已更新' } },
    })
  })
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/wardrobe')
  const chip = page.locator('button.availability').first()
  await chip.click()
  await expect(page.getByRole('alert')).toContainText('单品状态读取失败')
  expect(writes).toBe(0)
  offline = false
  await btn('重新读取单品').click()
  await btn('待洗').click()
  await btn('保留修改并读取最新版本').click()
  await expect(btn('撤销退出')).toBeEnabled()
  await expect(btn('保存状态')).toHaveCount(0)
  await btn('关闭面板').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL('/wardrobe')
  expect(writes).toBe(1)
})

test('detail preview, editor, discard and deletion sheets remain usable', async ({
  page,
}, testInfo) => {
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/garments/') && request.method() !== 'GET')
      writes.push(request.method())
  })
  await page.goto(`/wardrobe/${id}`)
  await expect(page.getByRole('heading', { name: '白衬衫', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '去背景', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '放大查看图片' }).click()
  await page.getByRole('button', { name: '去背景', exact: true }).click()
  await expect(page.getByRole('button', { name: '设为默认展示图' })).toBeVisible()
  expect(writes).toEqual([])
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: '关闭面板', exact: true }).click()
  await page.screenshot({
    path: testInfo.outputPath('detail.png'),
    fullPage: true,
    animations: 'disabled',
  })
  await page.getByRole('button', { name: '编辑单品信息' }).click()
  await page.getByText('颜色、场合与风格', { exact: true }).click()
  await page.getByRole('button', { name: '白色', exact: true }).click()
  await page.getByLabel('品类', { exact: true }).selectOption('')
  await page.getByRole('button', { name: '保存修改' }).click()
  await expect(page.getByRole('alert')).toContainText('请选择品类')
  await page.getByLabel('品类', { exact: true }).selectOption('tops')
  await page.goBack()
  await expect(page.getByRole('dialog', { name: '放弃未保存的修改？' })).toBeVisible()
  await page.getByRole('button', { name: '继续编辑' }).click()
  await expect(page.getByLabel('名称', { exact: true })).toBeFocused()
  await page.screenshot({
    path: testInfo.outputPath('editor.png'),
    fullPage: true,
    animations: 'disabled',
  })
  await page.getByRole('button', { name: '保存修改' }).click()
  await expect(page.getByRole('status')).toHaveText('已保存')
  expect(writes).toEqual(['POST'])
  await page.getByRole('button', { name: '编辑单品信息' }).click()
  await page.getByRole('button', { name: '删除这件单品' }).click()
  await expect(page.getByRole('dialog', { name: '删除单品' })).toContainText(
    '历史穿搭及其图片仍会保留',
  )
  await page.screenshot({
    path: testInfo.outputPath('delete.png'),
    fullPage: true,
    animations: 'disabled',
  })
  await page.getByRole('button', { name: '保留单品' }).click()
  expect(writes).toEqual(['POST'])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: '删除这件单品' }).click()
  await page.getByRole('button', { name: '确认删除单品' }).click()
  await expect(page).toHaveURL('/wardrobe')
  expect(writes).toEqual(['POST', 'DELETE'])
})
