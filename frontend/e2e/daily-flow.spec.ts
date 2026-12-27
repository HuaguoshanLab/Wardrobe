import { expect, test, type Page } from '@playwright/test'
import { careGarment } from './care-fixtures'
import { id, mockAudit, revision } from './content-audit-fixtures'

async function everydayWardrobe(page: Page) {
  const audit = await mockAudit(page, revision(0), true)
  const item = { ...careGarment(1), availability: 'available' }
  const json = (data: unknown) => ({ data, request_id: id(99) })
  await page.route('**/api/v1/profile/location', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: json({ city: null, version: 1 }) })
      : route.fallback(),
  )
  await page.route('**/api/v1/garments**', (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/' + item.id)) return route.fulfill({ json: json(item) })
    if (!url.pathname.endsWith('/garments')) return route.fallback()
    const items = url.searchParams.has('location_mode')
      ? [
          item,
          careGarment(2),
          { ...item, id: id(3), is_demo: true },
          { ...item, id: id(4), ownership: 'retired' },
        ]
      : [item]
    return route.fulfill({ json: json({ items, next_cursor: null }) })
  })
  await page.route('**/api/v1/media/' + item.image_asset_id + '*', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"/>',
    }),
  )
  return audit
}

test('首页只推荐可用单品，指定后保留草稿和衣橱筛选，未填天气不提交任务', async ({ page }) => {
  const audit = await everydayWardrobe(page)
  await page.goto('/')
  await expect(page.locator('.start-pieces > div a')).toHaveCount(1)
  await expect(page.getByRole('link', { name: '浅蓝色棉质衬衫' })).toBeInViewport({ ratio: 1 })
  await page.getByRole('link', { name: '手动搭配' }).click()
  await page.getByRole('link', { name: '返回原页面' }).click()
  await expect(page).toHaveURL('/')
  await page.getByRole('link', { name: '浅蓝色棉质衬衫' }).click()
  await expect(page.getByRole('region', { name: '指定搭配单品' })).toContainText('可穿')
  await expect(page.getByRole('link', { name: '今日穿搭' })).toHaveAttribute('aria-current', 'page')
  await page.getByLabel('本次补充要求').fill('今天步行上班')
  await page.getByRole('button', { name: '生成搭配', exact: true }).click()
  await expect(page.getByLabel('手动温度（℃）')).toBeFocused()
  await page.getByLabel('手动温度（℃）').fill('0')
  await page.getByRole('button', { name: '生成搭配', exact: true }).click()
  await expect(page.getByLabel('天气现象')).toBeFocused()
  await page.getByLabel('天气现象').fill('小雪')
  await page.reload()
  await expect(page.getByLabel('手动温度（℃）')).toHaveValue('0')
  await page.goto('/wardrobe?category=top&availability=available')
  await page.locator('.garment-card').first().click()
  await page.getByRole('link', { name: '围绕这件搭配' }).click()
  await expect(page.getByLabel('本次补充要求')).toHaveValue('今天步行上班')
  await page.getByRole('button', { name: '移除指定单品' }).click()
  await page.getByRole('link', { name: '返回单品详情' }).click()
  await page.getByRole('link', { name: '返回衣橱' }).click()
  await expect(page).toHaveURL('/wardrobe?category=top&availability=available')
  expect(audit.writes).toEqual([])
  expect(audit.errors).toEqual([])
})

test('手动天气只标出缺失项，窄屏可快捷填入并恢复草稿', async ({ page }, info) => {
  const audit = await everydayWardrobe(page)
  await page.goto('/outfits/prepare')
  await page.getByText(/^天气与城市/).click()
  await page.getByRole('button', { name: '手动填写' }).click()
  const temperature = page.getByLabel('手动温度（℃）')
  const condition = page.getByLabel('天气现象')
  await temperature.fill('15')
  await page.getByRole('button', { name: '核对条件' }).click()
  await expect(condition).toBeFocused()
  await expect(condition).toHaveAccessibleDescription('请选择或填写天气现象')
  await expect(temperature).toHaveAttribute('aria-invalid', 'false')
  await expect(page.getByRole('alert')).toHaveText('请选择或填写天气现象')
  const errorBox = await page.getByRole('alert').boundingBox()
  const conditionBox = await condition.boundingBox()
  expect(errorBox!.x).toBeCloseTo(conditionBox!.x, 0)
  await page.screenshot({ path: info.outputPath('weather-required.png'), scale: 'css' })
  const group = page.getByRole('group', { name: '常见天气' })
  const rain = group.getByRole('button', { name: '小雨' })
  await rain.click()
  await expect(condition).toHaveValue('小雨')
  await expect(rain).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.reload()
  await expect(temperature).toHaveValue('15')
  await expect(condition).toHaveValue('小雨')
  await expect(rain).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('日常', { exact: true }).check()
  await expect(page.getByLabel('日常', { exact: true })).toBeChecked()
  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(group.getByRole('button')).toHaveCount(5)
    for (const button of await group.getByRole('button').all()) {
      const box = await button.boundingBox()
      expect(box!.width).toBeGreaterThanOrEqual(44)
      expect(box!.height).toBeGreaterThanOrEqual(44)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    )
    await page.screenshot({ path: info.outputPath(`weather-${width}.png`), scale: 'css' })
  }
  await condition.fill('小雨转晴')
  await expect(rain).toHaveAttribute('aria-pressed', 'false')
  expect(audit.writes).toEqual([])
  expect(audit.errors).toEqual([])
})

test('从今日穿搭进入日历，补记保留日期，返回不产生空草稿', async ({ page }) => {
  const audit = await everydayWardrobe(page)
  await page.goto('/')
  await page.getByRole('link', { name: /查看穿着日历/ }).click()
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date())
  await expect(page).toHaveURL((url) => url.searchParams.get('date') === today)
  await page.getByRole('button', { name: `穿着日历，当前 ${today}` }).click()
  await expect(page.getByRole('region', { name: '穿着月历' })).toHaveAttribute('aria-busy', 'false')
  await expect(page.getByRole('button', { name: `${today}，无穿着记录` })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: '关闭面板' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  for (const [view, date] of [
    ['calendar&month=2025-01&date=2025-01-15', '2025-01-15'],
    ['history&record_on=2025-01-12', '2025-01-12'],
    ['favorites', today],
  ]) {
    const path = '/collections?view=' + view
    await page.goto(path)
    await page.getByRole('link', { name: '记穿着', exact: true }).click()
    await expect(page.getByLabel('直接记录实际穿着')).toBeChecked()
    await expect(page.getByLabel('实际穿着日期')).toHaveValue(date)
    await page.getByRole('link', { name: '返回原页面' }).click()
    await expect(page).toHaveURL(path)
    await expect(page.locator('.record-empty')).toBeVisible()
  }
  expect(audit.writes).toEqual([])
  expect(audit.errors).toEqual([])
})

test('常用手机尺寸首屏可直接生成，最窄屏可滚动到按钮，底栏不遮挡', async ({ page }, info) => {
  const audit = await everydayWardrobe(page)
  for (const [width, height] of [
    [390, 844],
    [375, 667],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    const cover = page.locator('.lookbook-empty')
    await expect(cover).toBeVisible()
    const gap = await cover.evaluate((el) => {
      const art = getComputedStyle(el, '::before')
      return el.getBoundingClientRect().width - parseFloat(art.width)
    })
    expect(Math.abs(gap)).toBeLessThan(1)
    await page.goto('/outfits/prepare')
    const generate = page.getByRole('button', { name: '生成搭配', exact: true })
    await expect(page.getByLabel('通勤', { exact: true })).toBeVisible()
    await expect(generate).toBeVisible()
    await page.screenshot({ path: info.outputPath(`conditions-${width}.png`), scale: 'css' })
    if (width === 320) await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    const button = (await generate.boundingBox())!
    const nav = (await page.getByRole('navigation').boundingBox())!
    expect(button.y).toBeGreaterThan(0)
    expect(button.y + button.height).toBeLessThanOrEqual(nav.y)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    )
  }
  expect(audit.writes).toEqual([])
  expect(audit.errors).toEqual([])
})
