import { expect, test, type Page } from '@playwright/test'
import { careGarment } from './care-fixtures'
import { id, mockAudit, revision } from './content-audit-fixtures'
import type { Garment } from '../src/features/wardrobe/api'

const envelope = (data: unknown) => ({ data, request_id: id(91) })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true })
const itemId = id(1)
const detail = '/wardrobe/' + itemId
const filters = '/wardrobe?category=top&season=spring'
const actions = '**/api/v1/garments/' + itemId + '/lifecycle'
function entry(): Garment {
  const base = careGarment(1)
  return {
    ...base,
    availability: 'available',
    lifecycle: { ...base.lifecycle, unavailable_reason: null },
    seasons: ['spring', 'autumn'],
  }
}
async function setup(page: Page, initial = entry()) {
  const audit = await mockAudit(page, revision(), true)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const store = { item: initial }
  await page.route('**/api/v1/garment-subtypes', (r) => r.fulfill({ json: envelope([]) }))
  await page.route('**/api/v1/garments*', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: envelope({ items: [store.item], next_cursor: null }) })
      : route.fallback(),
  )
  await page.route('**/api/v1/garments/' + itemId, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: envelope(store.item) })
      : route.fallback(),
  )
  await page.route('**/api/v1/taxonomies', (route) =>
    route.fulfill({
      json: envelope({
        version: 1,
        fields: { category: { top: '上装' }, seasons: { spring: '春', autumn: '秋' } },
      }),
    }),
  )
  return {
    store,
    verify: () => {
      expect(audit.writes).toEqual([])
      expect(audit.errors).toEqual([])
    },
  }
}

test('窄屏内外状态和季节一致，只有可穿的自有单品可以搭配', async ({ page }) => {
  const { store, verify } = await setup(page)
  await page.setViewportSize({ width: 320, height: 568 })
  const base = entry()
  const cases: [string, Garment][] = [
    ['可穿', base],
    ['待洗', careGarment(1)],
    ['暂不可用', { ...base, availability: 'unavailable' }],
    [
      '维修中',
      { ...careGarment(1), lifecycle: { ...base.lifecycle, unavailable_reason: 'repair' } },
    ],
    ['已退出', { ...base, ownership: 'retired' }],
    ['可穿 · 示例', { ...base, is_demo: true }],
  ]
  for (const [label, item] of cases) {
    store.item = item
    await page.goto('/wardrobe')
    const card = page.locator('.garment-card')
    await expect(card.locator('.availability')).toHaveText(label)
    const seasons = await card.locator('.garment-meta span').innerText()
    await card.click()
    await expect(page.locator('button.detail-state')).toHaveText(label)
    await expect(button(page, '更改状态')).toHaveCount(0)
    await expect(page.locator('.detail-identity')).toContainText(seasons)
    await expect(link(page, '围绕这件搭配')).toHaveCount(label === '可穿' ? 1 : 0)
    await expect(button(page, '恢复可穿')).toHaveCount(label === '暂不可用' ? 1 : 0)
    await expect(button(page, '完成维修')).toHaveCount(label === '维修中' ? 1 : 0)
    await expect(button(page, '洗好了，恢复可穿')).toHaveCount(label === '待洗' ? 1 : 0)
    if (label === '已退出') {
      await expect(page.getByRole('button', { name: /收纳位置/ })).toHaveCount(0)
    }
    await expect(page.locator('.detail-identity h2')).toHaveText(item.name!)
    await expect(page.getByText(/未标注 ·/)).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  verify()
})

test('大图重试可恢复详情主图，只有确认设为默认展示图后才同步到衣橱', async ({ page }) => {
  const garment = entry()
  const media = '/api/v1/media/' + garment.image_asset_id + '?variant='
  const { store, verify } = await setup(page, {
    ...garment,
    image_url: media + 'original',
    has_cutout: true,
  })
  let offline = true
  await page.route('**/api/v1/media/**', (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    return offline
      ? route.fulfill({ status: 404, body: 'missing' })
      : route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="180"/>',
        })
  })
  const patches: unknown[] = []
  await page.route('**/api/v1/garments/' + itemId, (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback()
    patches.push(route.request().postDataJSON())
    store.item = {
      ...store.item,
      version: 2,
      display_variant: 'cutout',
      image_url: media + 'cutout',
    }
    return route.fulfill({ json: envelope(store.item) })
  })
  await page.goto(detail)
  await expect(button(page, '放大查看图片')).toContainText('图片暂不可用')
  await button(page, '放大查看图片').click()
  const retry = button(page, '重试图片')
  await expect(retry).toBeVisible()
  offline = false
  await retry.click()
  await expect(page.locator('img.detail-zoom-image')).toHaveJSProperty('naturalWidth', 120)
  await button(page, '关闭面板').click()
  const hero = page.locator('img.detail-image')
  await expect(hero).toHaveJSProperty('naturalWidth', 120)
  await button(page, '放大查看图片').click()
  await button(page, '去背景').click()
  await expect(hero).toHaveAttribute('src', media + 'original')
  expect(patches).toHaveLength(0)
  await button(page, '设为默认展示图').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(hero).toHaveAttribute('src', media + 'cutout')
  await link(page, '返回衣橱').click()
  await expect(page.locator('.garment-card img')).toHaveAttribute('src', media + 'cutout')
  expect(patches).toEqual([{ expected_version: 1, changes: { display_variant: 'cutout' } }])
  verify()
})

test('标待洗中断后不自动重发，重试沿用原操作，洗好后列表同步', async ({ page }) => {
  const { store, verify } = await setup(page)
  const writes: { key?: string; body: Record<string, unknown> }[] = []
  let release!: () => void
  const paused = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/v1/garments/' + itemId + '/edit', async (route) => {
    const req = route.request(),
      body = req.postDataJSON()
    writes.push({ key: req.headers()['idempotency-key'], body })
    if (writes.length === 1) {
      await paused
      return route.abort('failed')
    }
    store.item = {
      ...store.item,
      availability: 'unavailable',
      version: 2,
      lifecycle: { ...store.item.lifecycle, unavailable_reason: body.wear.state },
    }
    return route.fulfill({ json: envelope(store.item) })
  })
  await page.route(actions, (route) => {
    const req = route.request(),
      body = req.postDataJSON()
    writes.push({ key: req.headers()['idempotency-key'], body })
    const { availability, unavailable_reason } = body.changes
    store.item = {
      ...store.item,
      availability,
      version: store.item.version + 1,
      lifecycle: { ...store.item.lifecycle, unavailable_reason },
    }
    return route.fulfill({ json: envelope(store.item) })
  })
  await page.goto(filters)
  await page.locator('.garment-card').click()
  await page.locator('button.detail-state').click()
  await expect(page.getByRole('dialog')).toHaveAccessibleName('单品状态')
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('button.detail-state')).toBeFocused()
  expect(writes).toHaveLength(0)
  await page.locator('button.detail-state').click()
  await expect(button(page, '保存状态')).toHaveCount(0)
  await button(page, '可穿').click()
  expect(writes).toHaveLength(0)
  try {
    await button(page, '待洗').dblclick()
    await expect(page.getByText('正在保存…', { exact: true })).toBeVisible()
    await expect(button(page, '退出衣橱')).toBeDisabled()
    await expect(button(page, '待洗')).toBeDisabled()
    await expect(button(page, '可穿')).toBeDisabled()
    await expect.poll(() => writes.length).toBe(1)
    expect(writes[0].body).not.toHaveProperty('decision')
  } finally {
    release()
  }
  await expect(button(page, '重发同一操作')).toBeEnabled()
  await page.reload()
  await expect(button(page, '重发同一操作')).toBeEnabled()
  expect(writes).toHaveLength(1)
  await button(page, '重发同一操作').click()
  await expect(page.locator('.detail-state')).toHaveText('待洗')
  expect(writes[0].key).toBeTruthy()
  expect(writes[1]).toEqual(writes[0])
  expect(writes[0].body).toMatchObject({
    expected_version: 1,
    wear: { state: 'washing' },
  })
  await link(page, '返回衣橱').click()
  await expect(page).toHaveURL(filters)
  await expect(page.locator('.garment-card')).toContainText('待洗')
  await page.locator('.garment-card').click()
  await button(page, '洗好了，恢复可穿').click()
  await expect(link(page, '围绕这件搭配')).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(filters)
  await expect(page.locator('.garment-card')).toContainText('可穿')
  expect(writes).toHaveLength(3)
  expect(writes[2].body).toMatchObject({
    expected_version: 2,
    changes: { availability: 'available', unavailable_reason: null },
  })
  verify()
})

test('位置发生冲突可保留输入，保留并发更新的换季状态和原待洗原因', async ({ page }) => {
  const { store, verify } = await setup(page, careGarment(1))
  const versions: number[] = []
  await page.route('**/api/v1/garments/' + itemId + '/edit', (route) => {
    const { expected_version, details: changes } = route.request().postDataJSON()
    versions.push(expected_version)
    if (versions.length === 1) {
      store.item = {
        ...store.item,
        version: 2,
        lifecycle: { ...store.item.lifecycle, storage: 'stored' },
      }
      return route.fulfill({
        status: 409,
        json: { error: { code: 'VERSION_CONFLICT', message: '衣服已更新' } },
      })
    }
    store.item = { ...store.item, version: 3, lifecycle: { ...store.item.lifecycle, ...changes } }
    return route.fulfill({ json: envelope(store.item) })
  })
  await page.goto(detail)
  await page.getByRole('button', { name: /收纳位置/ }).click()
  const input = page.getByRole('textbox', { name: '收纳位置', exact: true })
  await input.fill('门厅衣架')
  await page.goBack()
  await button(page, '继续编辑').click()
  await expect(input).toHaveValue('门厅衣架')
  await button(page, '保存修改').click()
  await button(page, '保留修改并读取最新版本').click()
  await expect(input).toHaveValue('门厅衣架')
  await expect(page.getByLabel('存放状态', { exact: true })).toHaveValue('stored')
  expect(versions).toEqual([1])
  await button(page, '保存修改').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /收纳位置/ })).toContainText('换季收纳 · 门厅衣架')
  await expect(page.locator('.detail-state')).toHaveText('待洗')
  expect(versions).toEqual([1, 2])
  verify()
})

test('从筛选结果进入，同一面板编辑档案和整理决定，一次保存后仍在原处', async ({ page }) => {
  const { store, verify } = await setup(page)
  const edits: Record<string, unknown>[] = []
  await page.route('**/api/v1/garments/' + itemId + '/edit', (route) => {
    const body = route.request().postDataJSON()
    edits.push(body)
    store.item = {
      ...store.item,
      version: 2,
      ...body.changes,
      lifecycle: { ...store.item.lifecycle, ...body.details, decision: body.decision.state },
    }
    return route.fulfill({
      json: envelope({ ...store.item, manual_decision: { ...body.decision, version: 1 } }),
    })
  })
  await page.goto(filters)
  await page.locator('.garment-card').click()
  await expect(page).toHaveURL(detail)
  await expect(page.getByRole('link', { name: /单品档案与记录|观察与处理/ })).toHaveCount(0)
  await button(page, '编辑单品信息').click()
  await page.getByText('单品状态', { exact: true }).click()
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(detail)
  expect(edits).toHaveLength(0)
  await button(page, '编辑单品信息').click()
  await page.getByLabel('名称', { exact: true }).fill('周末衬衫')
  await page.getByText('状况与收纳', { exact: true }).click()
  await page.getByLabel('合身情况', { exact: true }).selectOption('fits')
  await page.getByText('来源与备注', { exact: true }).click()
  const amount = page.getByLabel('购入金额（元）')
  await amount.fill('1.234')
  await page.getByText('来源与备注', { exact: true }).click()
  await button(page, '保存修改').click()
  await expect(amount).toBeFocused()
  await expect(page.getByRole('alert')).toContainText('最多 8 位整数、2 位小数')
  expect(edits).toHaveLength(0)
  await amount.fill('0.00')
  await page.getByText('单品状态', { exact: true }).click()
  await page.getByText('整理意向', { exact: true }).click()
  await page.getByRole('radio', { name: '继续保留' }).check()
  await button(page, '保存修改').click()
  await expect(page.getByLabel('决定原因')).toBeFocused()
  expect(edits).toHaveLength(0)
  await page.getByLabel('决定原因').fill('  ')
  await page.getByText('整理意向', { exact: true }).click()
  await page.getByText('单品状态', { exact: true }).click()
  await button(page, '保存修改').click()
  await expect(page.getByLabel('决定原因')).toBeFocused()
  expect(edits).toHaveLength(0)
  await page.getByLabel('决定原因').fill('常穿')
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await expect(page).toHaveURL(detail)
  await button(page, '保存修改').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(detail)
  await expect(page.getByRole('heading', { name: '周末衬衫' })).toBeVisible()
  await expect(page.getByText('继续保留', { exact: true })).toBeVisible()
  await expect(page.getByText('¥0.00', { exact: true })).toBeVisible()
  expect(edits).toEqual([
    expect.objectContaining({
      expected_version: 1,
      changes: { name: '周末衬衫' },
      details: { price: '0.00', fit: 'fits' },
      decision: { expected_version: 0, state: 'keep', note: '常穿' },
    }),
  ])
  await page.goBack()
  await expect(page).toHaveURL(filters)
  await expect(page.locator('.garment-card')).toContainText('周末衬衫')
  verify()
})

test('资料与决定一起保存时丢失响应，刷新不重发，重试保持原版本和键', async ({ page }) => {
  const { store, verify } = await setup(page)
  const receipts: { key?: string; body: Record<string, unknown> }[] = []
  await page.route('**/api/v1/garments/' + itemId + '/edit', (route) => {
    const request = route.request()
    const body = request.postDataJSON()
    receipts.push({ key: request.headers()['idempotency-key'], body })
    store.item = {
      ...store.item,
      version: 2,
      ...body.changes,
      lifecycle: { ...store.item.lifecycle, ...body.details },
    }
    if (receipts.length === 1) return route.abort('failed')
    if (receipts.length === 2)
      return route.fulfill({ json: envelope({ ...store.item, id: id(2) }) })
    return route.fulfill({ json: envelope(store.item) })
  })
  await page.goto(detail)
  await button(page, '编辑单品信息').click()
  await page.getByText('来源与备注', { exact: true }).click()
  await page.getByLabel('单品备注').fill('备用衣服')
  await page.getByText('单品状态', { exact: true }).click()
  await page.getByText('整理意向', { exact: true }).click()
  await page.getByRole('radio', { name: '待处理' }).check()
  await page.getByLabel('决定原因').focus()
  await page.getByRole('radio', { name: '继续观察' }).check()
  await button(page, '保存修改').click()
  await expect(button(page, '重发同一操作')).toBeEnabled()
  await page.reload()
  await expect(button(page, '重发同一操作')).toBeEnabled()
  expect(receipts).toHaveLength(1)
  await button(page, '重发同一操作').click()
  await expect(page.getByRole('alert')).toContainText('无法确认保存结果')
  await expect(page.getByText('已保存', { exact: true })).toHaveCount(0)
  await button(page, '重发同一操作').click()
  await expect(page.getByText('已保存', { exact: true })).toBeVisible()
  expect(receipts).toHaveLength(3)
  expect(receipts[2]).toEqual(receipts[0])
  expect(receipts[0].key).toBeTruthy()
  expect(receipts[1]).toEqual(receipts[0])
  await expect(page.getByText('备用衣服', { exact: true })).toBeVisible()
  verify()
})
