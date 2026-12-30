import { expect, test } from '@playwright/test'

const id = '00000000-0000-4000-8000-000000000001'
const other = '00000000-0000-4000-8000-000000000002'
const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date())
const envelope = (data: unknown) => ({ data, request_id: id })
const revision = {
  id,
  session_id: id,
  parent_revision_id: null,
  run_id: id,
  items: [],
  reason: '保存时的搭配说明',
  unmet_requirements: [],
  weather_snapshot: {},
  request_snapshot: {},
  provider_mode: 'fake',
  created_at: '2026-10-01T00:00:00Z',
}

test('four navigation links, on-demand month markers and detail return preserve date filters', async ({
  page,
}, testInfo) => {
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/') && request.method() !== 'GET') writes.push(request.url())
  })
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url())
    if (route.request().method() !== 'GET') return route.abort('blockedbyclient')
    if (url.pathname.endsWith('/wear-records'))
      return route.fulfill({
        json: envelope({
          items: [
            {
              id: url.searchParams.has('cursor') ? other : id,
              revision_id: url.searchParams.has('cursor') ? other : id,
              worn_on: today(),
              timezone: 'Asia/Shanghai',
              notes: '当天记录',
              version: 1,
              created_at: '',
              revision: { ...revision, id: url.searchParams.has('cursor') ? other : id },
            },
          ],
          next_cursor: url.searchParams.has('cursor') ? null : id,
        }),
      })
    if (url.pathname.endsWith('/favorites'))
      return route.fulfill({ json: envelope({ items: [], next_cursor: null }) })
    if (url.pathname.includes('/outfit-revisions/'))
      return route.fulfill({ json: envelope(revision) })
    return route.continue()
  })
  await page.goto('/calendar')
  await expect(page).toHaveURL(/\/collections\?view=calendar/)
  await expect(page.getByRole('navigation').getByRole('link')).toHaveCount(4)
  await expect(page.getByRole('navigation').getByRole('link', { name: '穿搭记录' })).toHaveClass(
    'active',
  )
  const currentDay = page.getByRole('button', { name: `穿着日历，当前 ${today()}` })
  await currentDay.click()
  const marked = page.getByRole('button', { name: `${today()}，2 套穿着` })
  await expect(marked).toBeVisible()
  await expect(marked).toHaveAttribute('aria-pressed', 'true')
  await marked.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.record-card')).toHaveCount(2)
  await page.locator('.record-card-link').first().click()
  const detailActions = page.locator('.record-detail-actions')
  await expect(detailActions.locator('time')).toHaveText(today())
  const sizes = await detailActions
    .getByRole('button')
    .evaluateAll((buttons) => buttons.map((button) => [button.clientWidth, button.clientHeight]))
  expect(sizes[0]).toEqual(sizes[1])
  await page.getByRole('link', { name: '返回穿搭记录' }).click()
  await expect(currentDay).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL((url) => url.searchParams.get('date') === today())
  await expect(page.locator('.record-card')).toHaveCount(2)
  await page.screenshot({ path: testInfo.outputPath('calendar.png'), animations: 'disabled' })
  expect(writes).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('favorite form protects draft and history removal only writes after explicit confirmation', async ({
  page,
}) => {
  const writes: { method: string; body: unknown; version?: string }[] = []
  let hidden = false
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path.endsWith('/favorites') && request.method() === 'GET')
      return route.fulfill({ json: envelope({ items: [], next_cursor: null }) })
    if (path.endsWith('/outfit-revisions') && request.method() === 'GET')
      return route.fulfill({
        json: envelope({
          items: hidden ? [] : [{ revision, version: 7, hidden_from_history_at: null }],
          next_cursor: null,
        }),
      })
    if (request.method() !== 'GET') {
      writes.push({
        method: request.method(),
        body: request.postDataJSON(),
        version: request.headers()['if-match'],
      })
      if (request.method() === 'DELETE') hidden = true
      return route.fulfill({ json: envelope({ deleted: true }) })
    }
    return route.continue()
  })
  await page.goto('/collections?view=history')
  await page.getByRole('button', { name: '收藏这套', exact: true }).click()
  await page.getByLabel('收藏名称（选填）').fill('保留草稿')
  await page.getByRole('button', { name: '关闭面板' }).click()
  await page.getByRole('button', { name: '继续编辑' }).click()
  await expect(page.getByRole('dialog', { name: '放弃未保存的修改？', exact: true })).toBeHidden()
  await expect(page.getByLabel('收藏名称（选填）')).toHaveValue('保留草稿')
  await page.getByRole('button', { name: '关闭面板' }).click()
  await page.getByRole('button', { name: '放弃修改' }).click()
  expect(writes).toEqual([])
  await page.getByRole('button', { name: '更多搭配操作' }).click()
  await page.getByRole('button', { name: '从历史移除', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('保留收藏、穿着记录和原搭配')
  expect(writes).toEqual([])
  await page.getByRole('button', { name: '确认从历史移除' }).click()
  await expect(page.getByRole('heading', { name: '还没有搭配' })).toBeVisible()
  expect(writes).toEqual([{ method: 'DELETE', body: null, version: '7' }])
})

test('real archive and snapshot previews keep the palette, load pictures and browse without writes', async ({
  page,
}, testInfo) => {
  await page.route('**/api/v1/**', (route) =>
    route.request().method() === 'GET' ? route.continue() : route.abort('blockedbyclient'),
  )
  await page.goto('/collections?view=history')
  await expect(page.locator('.record-card').first()).toBeVisible()
  await expect
    .poll(() =>
      page
        .locator('.record-card')
        .first()
        .locator('img')
        .evaluateAll((images) =>
          images.every(
            (image) =>
              (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0,
          ),
        ),
    )
    .toBe(true)
  if (page.viewportSize()!.width <= 760) {
    const card = page.locator('.record-card').first()
    expect((await card.boundingBox())!.height).toBeLessThan(220)
    const photos = await card.locator('.record-composition img').all()
    const firstPhoto = await photos[0].boundingBox()
    for (const photo of photos.slice(0, 3)) {
      expect(Math.abs((await photo.boundingBox())!.y - firstPhoto!.y)).toBeLessThan(1)
    }
    const buttons = await card.locator('.record-card-actions > button').all()
    for (const button of buttons)
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }
  await page.screenshot({ path: testInfo.outputPath('history.png'), animations: 'disabled' })
  await page.locator('.record-card-link').first().click()
  await expect(page.locator('.snapshot-piece').first()).toBeVisible()
  await expect
    .poll(() =>
      page
        .locator('.snapshot-piece img')
        .evaluateAll((images) =>
          images.every(
            (image) =>
              (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0,
          ),
        ),
    )
    .toBe(true)
  await page.screenshot({ path: testInfo.outputPath('detail.png'), animations: 'disabled' })
  await page.locator('.snapshot-piece').first().click()
  await expect(page.getByRole('dialog')).toContainText('保存搭配时的图片与属性')
  await page.screenshot({ path: testInfo.outputPath('piece.png'), animations: 'disabled' })
  await page.getByRole('button', { name: '关闭面板' }).click()
  await page.getByRole('button', { name: '记录穿着', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('同一天可记录多套搭配')
  await page.screenshot({ path: testInfo.outputPath('wear.png'), animations: 'disabled' })
  await page.getByRole('button', { name: '关闭面板' }).click()
  await page.getByRole('link', { name: '返回穿搭记录' }).click()
  await page.getByRole('button', { name: '穿着日历', exact: true }).click()
  await expect(page.getByRole('region', { name: '穿着月历' })).toHaveAttribute('aria-busy', 'false')
  await page.screenshot({ path: testInfo.outputPath('calendar-live.png'), animations: 'disabled' })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('只看收藏和穿着日期可交叉筛选，关闭月历、刷新、详情返回和单独清除都保留上下文', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const day = today()
  const errors: string[] = []
  let months = 0
  const saved = {
    id,
    revision_id: id,
    name: '周末散步',
    version: 1,
    created_at: revision.created_at,
    revision,
  }
  const rows = [id, other].map((key) => ({
    id: key,
    revision_id: key,
    worn_on: day,
    timezone: 'Asia/Shanghai',
    notes: '',
    version: 1,
    created_at: revision.created_at,
    revision: { ...revision, id: key },
  }))
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/api/v1/**', (route) => {
    const req = route.request()
    if (req.method() !== 'GET') {
      errors.push(req.method() + ' ' + req.url())
      return route.abort()
    }
    const url = new URL(req.url())
    const send = (items: unknown[]) =>
      route.fulfill({ json: envelope({ items, next_cursor: null }) })
    if (url.pathname.endsWith('/outfit-revisions'))
      return send([{ revision, version: 1, hidden_from_history_at: null }])
    if (url.pathname.endsWith('/favorites')) return send([saved])
    if (url.pathname.endsWith('/wear-records')) {
      months++
      return send(
        rows.filter((r) => r.worn_on.startsWith(url.searchParams.get('start')!.slice(0, 7))),
      )
    }
    if (url.pathname.includes('/outfit-revisions/'))
      return route.fulfill({ json: envelope(revision) })
    return route.continue()
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const cards = page.locator('.record-card')
  const toggle = button('只看收藏')
  await page.goto('/collections?view=history')
  await expect(cards).toHaveCount(1)
  await expect(page.getByRole('group', { name: '记录类型' })).toHaveCount(0)
  await expect(cards.first().getByText('已收藏', { exact: true })).toHaveCount(1)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  expect(months).toBe(0)
  await button('穿着日历').click()
  await expect(button(`${day}，1 套已收藏的穿着`)).toBeVisible()
  await button('上个月').click()
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL('/collections?view=favorites')
  await button('穿着日历').click()
  await button(`${day}，1 套已收藏的穿着`).click()
  const combined =
    '/collections?view=calendar&month=' + day.slice(0, 7) + '&date=' + day + '&favorites=1'
  await expect(page).toHaveURL(combined)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(cards).toHaveCount(1)
  await page.reload()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('link', { name: '查看搭配：周末散步' }).click()
  await page.getByRole('link', { name: '返回穿搭记录' }).click()
  await expect(page).toHaveURL(combined)
  await toggle.click()
  await expect(cards).toHaveCount(2)
  await expect(button('穿着日历，当前 ' + day)).toBeVisible()
  await toggle.click()
  await button('清除穿着日期').click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL('/collections?view=favorites')
  await expect(button('穿着日历')).toBeFocused()
  await toggle.click()
  await expect(page).toHaveURL('/collections?view=history')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(errors).toEqual([])
})
