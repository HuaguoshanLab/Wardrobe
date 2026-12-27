import { expect, test } from '@playwright/test'
import { id, mockAudit, revision } from './content-audit-fixtures'
import { careGarment } from './care-fixtures'
import type { CareBatch } from '../src/features/wardrobe/care/api'

async function fixture(page: import('@playwright/test').Page) {
  const audit = await mockAudit(page, revision())
  let empty = false
  const get = (n: number) => ({
    ...careGarment(n),
    version: 2,
    lifecycle: { ...careGarment(n).lifecycle, unavailable_reason: n === 2 ? 'repair' : 'washing' },
  })
  await page.route('**/api/v1/garments*', (route) =>
    route.fulfill({
      json: {
        data: { items: empty ? [] : [get(1), get(2)], next_cursor: null },
        request_id: id(99),
      },
    }),
  )
  await page.route('**/api/v1/garments/*', (route) =>
    route.fulfill({
      json: {
        data: get(Number(new URL(route.request().url()).pathname.split('/').at(-1)!.slice(-12))),
        request_id: id(99),
      },
    }),
  )
  return {
    audit,
    get,
    makeEmpty: () => {
      empty = true
    },
  }
}

test('部分失败只展示失败原因，重新核对只选中失败单品', async ({ page }, info) => {
  const { audit, get } = await fixture(page)
  const writes: CareBatch[] = []
  await page.route('**/api/v1/wardrobe/care/actions', async (route) => {
    const body = route.request().postDataJSON() as CareBatch
    writes.push(body)
    await route.fulfill({
      json: {
        data: {
          items: body.items.map((item, n) => ({
            ...item,
            success: n === 0,
            changed: n === 0,
            code: n === 0 ? 'UPDATED' : 'STATE_CONFLICT',
            message: n === 0 ? '已完成' : '当前维修中，请逐件核对',
            garment: n === 0 ? get(1) : null,
          })),
        },
        request_id: id(99),
      },
    })
  })
  await page.goto('/wardrobe')
  await page.getByRole('button', { name: '多选' }).click()
  await page.getByRole('checkbox', { name: '选择：浅蓝色棉质衬衫', exact: true }).check()
  await page.getByRole('checkbox', { name: '选择：待洗单品 2', exact: true }).check()
  await page.getByRole('button', { name: '洗好了', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/1 件无法修改/)).toBeVisible()
  await expect(dialog.getByText('当前不是待洗状态，不会恢复可穿。')).toBeVisible()
  expect(writes).toHaveLength(0)
  await page.getByRole('button', { name: '确认恢复可穿' }).click()
  const result = page.getByRole('region', { name: '批量操作结果' })
  await expect(result.getByText('1 件成功 · 1 件失败')).toBeVisible()
  await expect(dialog).toBeVisible()
  await expect(page.locator('.care-feedback')).toBeFocused()
  await expect(result.getByText('待洗单品 2', { exact: true })).toBeVisible()
  await expect(result.getByText('浅蓝色棉质衬衫', { exact: true })).toBeHidden()
  await expect(result.locator('details')).toHaveCount(0)
  await expect(result.getByText('当前维修中，请逐件核对')).toBeVisible()
  await page.screenshot({ path: info.outputPath('care-results.png') })
  await page.getByRole('button', { name: '重新核对失败项' }).click()
  await expect(dialog.getByText('待洗单品 2')).toBeVisible()
  await expect(dialog.getByText('浅蓝色棉质衬衫')).toHaveCount(0)
  await page.getByRole('button', { name: '重新选择' }).click()
  await expect(page.getByRole('checkbox', { name: '选择：待洗单品 2' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: '选择：浅蓝色棉质衬衫' })).not.toBeChecked()
  expect(writes).toHaveLength(1)
  expect(audit.writes).toEqual([])
  expect(audit.errors).toEqual([])
})

test('多选修改位置预览，关闭面板和空结果都保留草稿，不会自动写入', async ({ page }, info) => {
  const { audit, makeEmpty } = await fixture(page)
  await page.goto('/wardrobe')
  await page.getByRole('button', { name: '多选' }).click()
  await page.getByRole('checkbox', { name: '选择：浅蓝色棉质衬衫', exact: true }).check()
  const place = page.getByRole('button', { name: '位置', exact: true })
  await place.click()
  await page.getByLabel('新收纳位置').fill('衣柜位置'.repeat(30))
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(`新位置：${'衣柜位置'.repeat(30)}`, { exact: true })).toBeVisible()
  await page.screenshot({
    path: info.outputPath('care-location-preview.png'),
    animations: 'disabled',
  })
  await page.keyboard.press('Escape')
  await expect(place).toBeFocused()
  await page.reload()
  await place.click()
  await expect(page.getByLabel('新收纳位置')).toHaveValue('衣柜位置'.repeat(30))
  await page.keyboard.press('Escape')
  makeEmpty()
  await page.getByLabel('搜索衣服').fill('无匹配')
  await expect(page.locator('.garment-card')).toHaveCount(0)
  await page.getByRole('button', { name: '已选 1 件' }).click()
  await expect(page.getByRole('dialog').getByText('浅蓝色棉质衬衫')).toBeVisible()
  await page.getByRole('button', { name: '继续选择' }).click()
  await page.getByRole('button', { name: '清空', exact: true }).click()
  await expect(place).toBeDisabled()
  expect(audit.writes).toEqual([])
  expect(audit.errors).toEqual([])
})

test('洗好四件只短暂提示，列表不跳动，旧版成功结果也不再显示', async ({ page }, info) => {
  const { audit, get } = await fixture(page)
  const selected = [1, 3, 4, 5].map(get)
  let previous = ''
  let writes = 0
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/api/v1/garments*', (route) =>
    route.fulfill({
      json: {
        data: {
          items: writes
            ? selected.map((g) => ({
                ...g,
                version: 3,
                availability: 'available',
                lifecycle: { ...g.lifecycle, unavailable_reason: null },
              }))
            : selected,
          next_cursor: null,
        },
        request_id: id(99),
      },
    }),
  )
  await page.route('**/api/v1/wardrobe/care/actions', (route) => {
    writes++
    const body = route.request().postDataJSON() as CareBatch
    const result = {
      items: body.items.map((item) => ({
        ...item,
        success: true,
        changed: true,
        code: 'UPDATED',
        message: '已恢复可穿',
        garment: null,
      })),
    }
    previous = JSON.stringify({ body, result, selected })
    return route.fulfill({ json: { data: result, request_id: id(99) } })
  })
  await page.goto('/wardrobe')
  const list = page.locator('.garment-card').first()
  await expect(list).toBeVisible()
  const top = (await list.boundingBox())!.y
  await page.getByRole('button', { name: '多选' }).click()
  for (const g of selected)
    await page.getByRole('checkbox', { name: '选择：' + g.name, exact: true }).check()
  await page.getByRole('button', { name: '洗好了' }).click()
  await page.getByRole('button', { name: '确认恢复可穿' }).click()
  const toast = page.getByText('4 件已恢复可穿', { exact: true })
  await expect(toast).toBeVisible()
  await expect(page.locator('button.availability', { hasText: '可穿' })).toHaveCount(4)
  await expect(page.locator('.care-feedback')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect((await list.boundingBox())!.y).toBe(top)
  await page.screenshot({ path: info.outputPath('laundry-done.png') })
  expect(await page.evaluate(() => localStorage.getItem('wardrobe.care.result'))).toBeNull()
  await expect(toast).toHaveCount(0)
  await page.evaluate(
    (snapshot) => localStorage.setItem('wardrobe.care.result', snapshot),
    previous,
  )
  await page.reload()
  await expect(page.locator('button.availability', { hasText: '可穿' })).toHaveCount(4)
  await expect(page.locator('.care-feedback, .detail-saved')).toHaveCount(0)
  expect(writes).toBe(1)
  expect(audit.writes).toEqual([])
  expect(audit.errors).toEqual([])
})

test('同两件衣服可连续标待洗和洗好了，版本随状态更新，独立清单从未加载', async ({ page }, info) => {
  const { audit } = await fixture(page)
  let items = [1, 3].map((n) => ({
    ...careGarment(n),
    availability: 'available',
    lifecycle: { ...careGarment(n).lifecycle, unavailable_reason: null as null | 'washing' },
  }))
  const calls: CareBatch[] = []
  const oldReads: string[] = []
  page.on('request', (req) => {
    if (new URL(req.url()).pathname === '/api/v1/wardrobe/care') oldReads.push(req.url())
  })
  const envelope = (data: unknown) => ({ data, request_id: id(99) })
  await page.route('**/api/v1/garments*', (route) =>
    route.fulfill({ json: envelope({ items, next_cursor: null }) }),
  )
  await page.route('**/api/v1/garments/*', (route) =>
    route.fulfill({ json: envelope(items.find((g) => route.request().url().endsWith(g.id))) }),
  )
  await page.route('**/api/v1/wardrobe/care/actions', (route) => {
    const batch = route.request().postDataJSON() as CareBatch
    calls.push(batch)
    const washing = batch.items[0].action === 'mark_washing'
    items = items.map((g) => ({
      ...g,
      version: g.version + 1,
      availability: washing ? 'unavailable' : 'available',
      lifecycle: { ...g.lifecycle, unavailable_reason: washing ? 'washing' : null },
    }))
    return route.fulfill({
      json: envelope({
        items: batch.items.map((i, n) => ({
          ...i,
          success: true,
          changed: true,
          code: 'UPDATED',
          message: '完成',
          garment: items[n],
        })),
      }),
    })
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/wardrobe')
  for (const [label, action, submit, status, version] of [
    ['标待洗', 'mark_washing', '确认标为待洗', '待洗', 1],
    ['洗好了', 'wash_done', '确认恢复可穿', '可穿', 2],
  ] as const) {
    await button('多选').click()
    for (const g of items)
      await page.getByRole('checkbox', { name: '选择：' + g.name, exact: true }).check()
    await button(label).click()
    await expect(button(submit)).toBeEnabled()
    expect(calls).toHaveLength(version - 1)
    await button(submit).click()
    await expect(page.locator('button.availability', { hasText: status })).toHaveCount(2)
    expect(calls).toHaveLength(version)
    expect(calls.at(-1)!.items.map((i) => [i.garment_id, i.action, i.expected_version])).toEqual(
      items.map((g) => [g.id, action, version]),
    )
    await page.screenshot({ path: info.outputPath(action + '.png') })
    await expect(page.getByRole('region', { name: '批量操作结果' })).toHaveCount(0)
  }
  expect(oldReads).toEqual([])
  expect(audit.writes).toEqual([])
  expect(audit.errors).toEqual([])
})
