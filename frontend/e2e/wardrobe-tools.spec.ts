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
    await button(page, '更多衣橱工具').click()
    await expect(page.getByRole('button', { name: /^多选衣服/ })).toHaveCount(0)
    await page.getByRole('link', { name: /录入第一件衣服/ }).click()
    await expect(page).toHaveURL('/imports')
  }
  expect(audit.writes).toEqual([])
  expect(audit.errors).toEqual([])
})

test('工具按需展开，短屏能看到最后一项，清单和统计返回原筛选', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const path = '/wardrobe?category=top'
  const verify = await wardrobe(page, path)
  const tools = button(page, '更多衣橱工具')
  await tools.click()
  const dialog = page.getByRole('dialog', { name: '衣橱工具' })
  await expect(dialog.getByRole('link')).toHaveCount(2)
  await expect(dialog.getByRole('link', { name: '手动搭配' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: '管理标签' })).toBeVisible()
  await page.goBack()
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(path)
  await tools.click()
  await dialog.getByRole('link', { name: '洗衣清单' }).click()
  await button(page, '可穿单品').click()
  await expect(page).toHaveURL(/care.*group=available/)
  await page.getByRole('link', { name: '返回衣橱' }).click()
  await expect(page).toHaveURL(path)
  await tools.click()
  await dialog.getByText('整理与统计', { exact: true }).click()
  await expect(dialog.getByRole('link', { name: '换季整理' })).toBeInViewport({ ratio: 0.95 })
  expect(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  await dialog.getByRole('link', { name: '穿着统计' }).click()
  await button(page, '近 90 天').click()
  await page.reload()
  await page.getByRole('link', { name: '返回衣橱' }).click()
  await expect(page).toHaveURL(path)
  verify()
})

test('在列表多选，跨品类、筛选面板和刷新保留选择，浏览器返回先退出多选', async ({ page }) => {
  const verify = await wardrobe(page)
  await button(page, '更多衣橱工具').click()
  await page.getByRole('button', { name: /^多选衣服/ }).click()
  await expect(button(page, '搭配')).toBeDisabled()
  await expect(pick(page, '示例外套')).toBeDisabled()
  await expect(pick(page, '已转赠')).toBeDisabled()
  await pick(page, '白衬衫').check()
  await button(page, '下装').click()
  await expect(pick(page, '白衬衫')).toHaveCount(0)
  await pick(page, '牛仔裤').check()
  await button(page, '筛选').click()
  await button(page, '可穿').click()
  await button(page, '查看结果').click()
  await expect(page).toHaveURL(/category=bottom&availability=available/)
  await page.reload()
  await expect(pick(page, '牛仔裤')).toBeChecked()
  await button(page, '已选 2 件').click()
  await button(page, '取消选择白衬衫').click()
  await button(page, '继续选择').click()
  await expect(button(page, '已选 1 件')).toBeFocused()
  await page.goBack()
  await expect(page.getByRole('heading', { name: '我的衣橱' })).toBeVisible()
  await expect(page).toHaveURL('/wardrobe')
  await button(page, '更多衣橱工具').click()
  await page.getByRole('link', { name: '洗衣清单' }).click()
  await button(page, '只看已选（1）').click()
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
  await expect(button(page, '重发原批量请求')).toBeVisible()
  expect(posts).toHaveLength(1)
  expect(posts[0].key).toBeTruthy()
  expect(posts[0].body.items.map((item) => item.expected_version)).toEqual([2, 2])
  await button(page, '重发原批量请求').click()
  await expect(page.getByText('成功 1 件，未成功 1 件')).toBeVisible()
  expect(posts[1]).toEqual(posts[0])
  await button(page, '只选未成功项，重新核对').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('牛仔裤')).toBeVisible()
  await expect(dialog.getByText('白衬衫')).toHaveCount(0)
  await button(page, '确认标为待洗').click()
  await expect(page.getByText('1 件衣服已标为待洗')).toBeVisible()
  await button(page, '完成').click()
  await expect(page.getByRole('heading', { name: '我的衣橱' })).toBeVisible()
  await expect(button(page, '多选')).toBeVisible()
  await expect.poll(() => page.evaluate(() => !!history.state?.__wardrobeSheet)).toBe(false)
  expect(posts).toHaveLength(3)
  expect(posts[2].key).not.toEqual(posts[0].key)
  expect(posts[2].body.items.map((i) => i.garment_id)).toEqual([id(2)])
  verify()
})
