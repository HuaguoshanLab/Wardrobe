import { test, expect, type Page } from '@playwright/test'
import { id, mockAudit, revision } from './content-audit-fixtures'
import { careGarment } from './care-fixtures'
import type { CareBatch } from '../src/features/wardrobe/care/api'

const envelope = (data: unknown) => ({ data, request_id: id(95) })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const pick = (page: Page, name: string) =>
  page.getByRole('checkbox', { name: '选择：' + name, exact: true })
const garment = (n: number) => {
  const g = careGarment(n)
  return {
    ...g,
    name: ['白衬衫', '牛仔裤', '示例外套', '已转赠', '待洗裙子'][n - 1] ?? '衣服' + n,
    image_url: '/audit-assets/item.svg',
    category: n === 2 ? 'bottom' : 'top',
    is_demo: n === 3,
    ownership: n === 4 ? 'retired' : 'owned',
    availability: n === 5 ? 'unavailable' : 'available',
    lifecycle: { ...g.lifecycle, unavailable_reason: n === 5 ? 'washing' : null },
  }
}

async function wardrobe(page: Page, path = '/wardrobe') {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const audit = await mockAudit(page, revision(), true)
  await page.route('**/api/v1/garments*', (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    const params = new URL(route.request().url()).searchParams
    const all = Array.from({ length: 24 }, (_, i) => garment(i + 1))
      .filter((g) => !params.has('category') || g.category === params.get('category'))
      .filter((g) => !params.has('q') || g.name.includes(params.get('q')!))
    const offset = params.has('cursor') ? 20 : 0
    return route.fulfill({
      json: envelope({
        items: all.slice(offset, offset + 20),
        next_cursor: all.length > offset + 20 ? id(20) : null,
      }),
    })
  })
  await page.route('**/api/v1/garments/*', (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    const n = Number(new URL(route.request().url()).pathname.slice(-12))
    return route.fulfill({ json: envelope({ ...garment(n), version: 2 }) })
  })
  await page.goto(path)
  await expect(button(page, '多选')).toBeVisible()
  return () => {
    expect(audit.writes).toEqual([])
    expect(audit.errors).toEqual([])
  }
}

test('空衣橱和只有示例时引导录入，不进入没有可选衣服的多选模式', async ({ page }) => {
  const audit = await mockAudit(page, revision(), true)
  let example = false
  await page.route('**/api/v1/garments*', (route) =>
    route.fulfill({
      json: envelope({
        items: example ? [garment(3)] : [],
        next_cursor: null,
      }),
    }),
  )
  for (const onlyDemo of [false, true]) {
    example = onlyDemo
    await page.goto('/wardrobe')
    await expect(
      page.getByText(onlyDemo ? '示例外套' : '让第一件衣服住进来', { exact: true }),
    ).toBeVisible()
    await expect(button(page, '多选')).toHaveCount(0)
    await page.getByRole('link', { name: '录入衣服', exact: true }).click()
    await expect(page).toHaveURL('/imports')
  }
  expect(audit.writes).toEqual([])
  expect(audit.errors).toEqual([])
})

test('衣橱直接展示单品，筛选和手动搭配草稿返回后保留', async ({ page }, info) => {
  const path = '/wardrobe?category=top&season=summer'
  const verify = await wardrobe(page, path)
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(page.getByRole('navigation', { name: '衣橱视图' })).toHaveCount(0)
    await expect(
      page.getByRole('link', { name: /^(单品|洗衣|统计|整理|换季整理|补充计划|四季盘点)$/ }),
    ).toHaveCount(0)
    await expect(
      page.locator('.wardrobe-header + .wardrobe-controls .wardrobe-search-row'),
    ).toBeVisible()
    for (const control of [
      button(page, '多选'),
      page.getByRole('link', { name: '录入衣服' }),
      button(page, '筛选'),
    ]) {
      await expect(control).toBeInViewport({ ratio: 0.99 })
      const bounds = (await control.boundingBox())!
      expect(Math.min(bounds.height, bounds.width)).toBeGreaterThanOrEqual(44)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath(`wardrobe-${width}.png`) })
  }
  await page.setViewportSize({ width: 320, height: 568 })
  await expect(page).toHaveURL(path)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('link', { name: '录入衣服' }).click()
  await page.getByRole('link', { name: '返回衣橱' }).click()
  await expect(page).toHaveURL(path)
  await button(page, '多选').click()
  await pick(page, '白衬衫').check()
  await button(page, '搭配').click()
  await page.getByRole('link', { name: '返回原页面' }).click()
  await button(page, '保留草稿并离开').click()
  await expect(page).toHaveURL(path)
  await expect(page.getByRole('link', { name: '继续手动搭配' })).toBeVisible()
  await expect(page.getByText(/含 1 件示例/)).toBeVisible()
  verify()
})

test('横屏保留筛选时，首件衣服和五个多选操作都能直接点', async ({ page }, info) => {
  const verify = await wardrobe(page, '/wardrobe?category=top&season=summer')
  await button(page, '多选').click()
  for (const [width, height] of [
    [844, 390],
    [667, 375],
    [568, 320],
  ]) {
    await page.setViewportSize({ width, height })
    const first = pick(page, '白衬衫')
    const actions = page.getByRole('group', { name: '处理已选衣服' })
    const actionButtons = actions.locator('button, a')
    await expect(actionButtons).toHaveCount(5)
    for (const action of await actionButtons.all())
      await expect(action).toBeInViewport({ ratio: 0.99 })
    await expect(button(page, '清除筛选')).toBeInViewport({ ratio: 0.99 })
    await expect(first).toBeInViewport({ ratio: 0.5 })
    const rect = (await first.boundingBox())!
    const bar = (await actions.boundingBox())!
    expect(bar.y - rect.y).toBeGreaterThanOrEqual(88)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath(`selected-filtered-${width}.png`) })
  }
  await pick(page, '白衬衫').check()
  await expect(button(page, '标待洗')).toBeEnabled()
  verify()
})

test('清除筛选会一起取消尚未提交的搜索', async ({ page }) => {
  const verify = await wardrobe(page, '/wardrobe?category=top')
  await page.clock.install()
  const search = page.getByRole('searchbox', { name: '搜索衣服' })
  await search.fill('衬衫')
  await button(page, '清除筛选').click()
  await page.clock.fastForward(500)
  await expect(page).toHaveURL('/wardrobe')
  await expect(search).toHaveValue('')
  await expect(page.getByRole('heading', { name: '牛仔裤' })).toBeVisible()
  verify()
})

test('从单品发起搭配，返回保留衣橱筛选，记穿着走穿搭记录', async ({ page }) => {
  const path = '/wardrobe?category=top&season=summer'
  const verify = await wardrobe(page, path)
  const link = (name: string) => page.getByRole('link', { name, exact: true })
  await link('白衬衫').click()
  await link('围绕这件搭配').click()
  await expect(page).toHaveURL('/outfits/prepare?anchor=' + garment(1).id)
  await link('返回单品详情').click()
  await expect(link('围绕这件搭配')).toBeVisible()
  await link('返回衣橱').click()
  await expect(page).toHaveURL(path)
  await link('穿搭记录').click()
  await link('记穿着').click()
  await expect(page).toHaveURL(/\/collections\/manual\?date=\d{4}-\d{2}-\d{2}$/)
  await link('返回原页面').click()
  await expect(page).toHaveURL(/\/collections(\?|$)/)
  verify()
})

test('在列表多选，跨品类、筛选面板和刷新保留选择，浏览器返回先退出多选', async ({ page }) => {
  const verify = await wardrobe(page)
  await button(page, '多选').click()
  await expect(page.getByRole('link', { name: '手动搭配' })).toHaveAttribute(
    'href',
    '/collections/manual',
  )
  await expect(button(page, '标待洗')).toBeDisabled()
  await expect(pick(page, '示例外套')).toBeDisabled()
  await expect(pick(page, '已转赠')).toBeDisabled()
  await pick(page, '白衬衫').check()
  await button(page, '下装').click()
  await expect(pick(page, '白衬衫')).toHaveCount(0)
  await pick(page, '牛仔裤').check()
  await button(page, '筛选').click()
  await button(page, '可穿').click()
  await button(page, '查看结果').click()
  await expect(page).toHaveURL(/category=bottom&wear_state=available/)
  await page.reload()
  await expect(pick(page, '牛仔裤')).toBeChecked()
  await button(page, '已选 2 件').click()
  await button(page, '取消选择白衬衫').click()
  await button(page, '继续选择').click()
  await expect(button(page, '已选 1 件')).toBeFocused()
  await page.goBack()
  await expect(page.getByRole('heading', { name: '我的衣橱' })).toBeVisible()
  await expect(page).toHaveURL('/wardrobe')
  await expect(button(page, '已选 1 件')).toBeVisible()
  await button(page, '已选 1 件').click()
  await expect(pick(page, '牛仔裤')).toBeChecked()
  verify()
})

test('翻页选满二十件仍可取消，恢复可穿前校验，返回不提交', async ({ page }) => {
  const verify = await wardrobe(page)
  await button(page, '多选').click()
  await pick(page, '白衬衫').check()
  await button(page, '洗好了').click()
  await expect(page.getByText('所选衣服都没有标为待洗，请重新选择。')).toBeVisible()
  await button(page, '重新选择').click()
  await expect(button(page, '洗好了')).toBeFocused()
  await button(page, '加载更多').click()
  for (const n of [2, ...Array.from({ length: 18 }, (_, i) => i + 5)]) {
    await pick(page, garment(n).name).check()
  }
  await expect(button(page, '已选 20 件')).toBeVisible()
  await expect(pick(page, '衣服23')).toBeDisabled()
  await pick(page, '衣服22').uncheck()
  await expect(pick(page, '衣服23')).toBeEnabled()
  await button(page, '清空').click()
  await expect(button(page, '标待洗')).toBeDisabled()
  await pick(page, '待洗裙子').check()
  await button(page, '洗好了').click()
  await expect(button(page, '确认恢复可穿')).toBeEnabled()
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(pick(page, '待洗裙子')).toBeChecked()
  await button(page, '退出多选').click()
  await expect(button(page, '已选 1 件')).toBeVisible()
  verify()
})

test('手动搭配只带入本地草稿，有旧草稿需确认，去重并保留日期和备注', async ({ page }) => {
  const verify = await wardrobe(page)
  const draft = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('wardrobe.manual.new.draft')!))
  await button(page, '多选').click()
  await pick(page, '白衬衫').check()
  await button(page, '搭配').click()
  await expect(page.getByRole('heading', { name: '白衬衫' })).toBeVisible()
  await page.getByRole('radio', { name: '直接记录实际穿着' }).check()
  await page.getByLabel('实际穿着日期').fill('2026-01-01')
  await page.getByLabel('穿着备注（选填）').fill('出差')
  await expect.poll(draft).toMatchObject({ mode: 'wear', date: '2026-01-01', notes: '出差' })
  const before = await draft()
  await page.goto('/wardrobe')
  await expect(page.getByRole('link', { name: '继续手动搭配' })).toBeVisible()
  await button(page, '已选 1 件').click()
  await pick(page, '牛仔裤').check()
  await button(page, '搭配').click()
  await expect(button(page, '加入原草稿')).toBeVisible()
  expect(await draft()).toEqual(before)
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await draft()).toEqual(before)
  await button(page, '搭配').click()
  await button(page, '加入原草稿').click()
  await expect(page.getByText('已选 2 件 · 最多 20 件')).toBeVisible()
  await expect(page.getByLabel('实际穿着日期')).toHaveValue('2026-01-01')
  await expect(page.getByLabel('穿着备注（选填）')).toHaveValue('出差')
  expect(await draft()).toMatchObject({
    items: [{ id: id(1) }, { id: id(2) }],
    acknowledged: false,
  })
  verify()
})

test('逐件核对后才提交，丢失响应时刷新不重发，重试只处理失败项', async ({ page }) => {
  const verify = await wardrobe(page)
  const posts: { key: string | undefined; body: CareBatch }[] = []
  await page.route('**/api/v1/wardrobe/care/actions', (route) => {
    const body = route.request().postDataJSON() as CareBatch
    posts.push({ key: route.request().headers()['idempotency-key'], body })
    if (posts.length === 1) return route.abort('failed')
    return route.fulfill({
      json: envelope({
        items: body.items.map((item, i) => ({
          ...item,
          success: i === 0,
          changed: i === 0,
          code: i === 0 ? 'UPDATED' : 'STATE_CONFLICT',
          message: i === 0 ? '已处理' : '状态有变化',
          garment: null,
        })),
      }),
    })
  })
  await button(page, '多选').click()
  await pick(page, '白衬衫').check()
  await pick(page, '牛仔裤').check()
  await button(page, '标待洗').click()
  await expect(page.getByText('可穿 → 待洗')).toHaveCount(2)
  expect(posts).toHaveLength(0)
  await button(page, '确认标为待洗').click()
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible()
  await page.reload()
  await expect(button(page, '重试原操作')).toBeVisible()
  expect(posts).toHaveLength(1)
  expect(posts[0].key).toBeTruthy()
  expect(posts[0].body.items.map((item) => item.expected_version)).toEqual([2, 2])
  await button(page, '重试原操作').click()
  await expect(page.getByText('1 件成功 · 1 件失败')).toBeVisible()
  expect(posts[1]).toEqual(posts[0])
  await page
    .getByRole('region', { name: '批量操作结果' })
    .getByRole('button', { name: /牛仔裤/ })
    .click()
  await expect(page).toHaveURL('/wardrobe/' + id(2))
  await page.getByRole('link', { name: '返回衣橱' }).click()
  await expect(page.getByText('1 件成功 · 1 件失败')).toBeVisible()
  expect(posts).toHaveLength(2)
  await button(page, '重新核对失败项').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('牛仔裤')).toBeVisible()
  await expect(dialog.getByText('白衬衫')).toHaveCount(0)
  await button(page, '确认标为待洗').click()
  await expect(page.getByText('1 件已标为待洗')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('region', { name: '批量操作结果' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '我的衣橱' })).toBeVisible()
  await expect(button(page, '多选')).toBeVisible()
  await expect.poll(() => page.evaluate(() => !!history.state?.__wardrobeSheet)).toBe(false)
  expect(posts).toHaveLength(3)
  expect(posts[2].key).not.toEqual(posts[0].key)
  expect(posts[2].body.items.map((i) => i.garment_id)).toEqual([id(2)])
  verify()
})

test('从失败明细删除单品，返回只核对剩余失败项，最后一件删掉后不再弹出旧结果', async ({ page }) => {
  const verify = await wardrobe(page, '/wardrobe?season=summer')
  const deleted: string[] = []
  const batches: CareBatch[] = []
  await page.route('**/api/v1/garments*', (route) =>
    route.fulfill({
      json: envelope({
        items: [1, 2, 6].map(garment).filter((g) => !deleted.includes(g.id)),
        next_cursor: null,
      }),
    }),
  )
  await page.route('**/api/v1/garments/*', (route) => {
    if (route.request().method() !== 'DELETE') return route.fallback()
    deleted.push(new URL(route.request().url()).pathname.split('/').pop()!)
    return route.fulfill({ status: 204 })
  })
  await page.route('**/api/v1/wardrobe/care/actions', (route) => {
    const body = route.request().postDataJSON() as CareBatch
    batches.push(body)
    return route.fulfill({
      json: envelope({
        items: body.items.map((item, i) => ({
          ...item,
          success: i === 0,
          changed: i === 0,
          code: i === 0 ? 'UPDATED' : 'STATE_CONFLICT',
          message: i === 0 ? '已处理' : '状态有变化',
          garment: null,
        })),
      }),
    })
  })
  await button(page, '多选').click()
  for (const name of ['白衬衫', '牛仔裤', '衣服6']) await pick(page, name).check()
  await button(page, '标待洗').click()
  await button(page, '确认标为待洗').click()
  const result = page.getByRole('region', { name: '批量操作结果' })
  await expect(result.getByText('1 件成功 · 2 件失败')).toBeVisible()
  for (const n of [2, 6]) {
    await result.getByRole('button', { name: new RegExp(garment(n).name) }).click()
    await button(page, '编辑单品信息').click()
    await button(page, '删除这件单品').click()
    await button(page, '确认删除单品').click()
    await expect(page).toHaveURL('/wardrobe?season=summer')
    await expect(result.getByText(garment(n).name)).toHaveCount(0)
    if (n === 2) await expect(result.getByText('1 件成功 · 1 件失败')).toBeVisible()
  }
  await expect(button(page, '已选 0 件')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  await expect(button(page, '已选 0 件')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await button(page, '退出多选').click()
  await expect(button(page, '多选')).toBeVisible()
  expect(deleted).toEqual([id(2), id(6)])
  expect(batches).toHaveLength(1)
  verify()
})
