import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'

test('W1: lifecycle, archive, restore and immutable events', async ({ page, request }, info) => {
  test.skip(process.env.P6_ISOLATED_REGRESSION !== '1', 'Requires isolated Fake stack')
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const upload = await request.post('/api/v1/imports/photos', {
    headers: { 'Idempotency-Key': randomUUID() },
    multipart: {
      files: {
        name: 'w1.png',
        mimeType: 'image/png',
        buffer: await readFile(new URL('./fixtures/shirt.png', import.meta.url)),
      },
    },
  })
  expect(upload.ok()).toBeTruthy()
  const batchId = (await upload.json()).data.import_batch_id
  let row: { id: string; version: number; row_status: string }
  await expect
    .poll(
      async () => {
        const result = await request.get(`/api/v1/imports/${batchId}`)
        const batchState = (await result.json()).data
        row = batchState.rows[0]
        return batchState.job_status === 'succeeded' ? row.row_status : batchState.job_status
      },
      { timeout: 60000 },
    )
    .toBe('ready')
  const confirmed = await request.post(`/api/v1/imports/${batchId}/confirm`, {
    headers: { 'Idempotency-Key': randomUUID() },
    data: { rows: [{ row_id: row!.id, expected_version: row!.version }] },
  })
  expect(confirmed.ok()).toBeTruthy()
  const id = (await confirmed.json()).data.rows[0].garment_id
  const path = `/api/v1/garments/${id}`
  let writes = 0
  let impactReads = 0
  page.on('request', (r) => {
    if (r.url().endsWith(`/organization/${id}/exit-impact`)) impactReads++
    if (r.method() !== 'GET' && r.url().includes('/api/v1/')) writes++
  })
  await page.goto(`/wardrobe/${id}`)
  const detail = page.url()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const section = (name: string) => page.locator('summary').filter({ hasText: name })
  await button('穿着与变更记录').click()
  await expect(page.getByText('暂无穿着记录', { exact: true })).toBeVisible()
  await page.reload()
  await expect(button('编辑单品信息')).toBeVisible()
  expect(writes).toBe(0)
  await button('编辑单品信息').click()
  await section('来源与备注').click()
  await page.getByLabel('购入金额（元）').fill('39.90')
  await page.getByLabel('子类', { exact: true }).selectOption('new')
  const subtypeName = `衬衫-${info.project.name}-${Date.now()}`
  await page.getByLabel('子类名称').fill(subtypeName)
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await expect(page.getByLabel('购入金额（元）')).toHaveValue('39.90')
  await section('状况与收纳').click()
  await page.getByRole('textbox', { name: '收纳位置', exact: true }).fill('衣柜二层')
  await page.getByLabel('合身情况').selectOption('fits')
  await section('单品状态').click()
  await expect(section('整理意向')).toHaveCount(0)
  await expect(page).toHaveURL(detail)
  expect(writes).toBe(0)
  await button('保存修改').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(writes).toBe(1)
  await expect(page.getByText('¥39.90', { exact: true })).toBeVisible()
  await expect(page.getByText(subtypeName, { exact: true })).toBeVisible()
  await page.locator('button.detail-state').click()
  await expect(section('整理意向')).toHaveCount(0)
  await button('补记').click()
  await button('待洗').click()
  await expect(page.getByLabel('本次说明')).toBeVisible()
  await page.getByLabel('本次说明').fill('等待清洗')
  await button('保存状态').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('button.detail-state')).toHaveText('待洗')
  expect(writes).toBe(2)

  const card = page
    .locator('.garment-card')
    .filter({ has: page.locator(`a[href="/wardrobe/${id}"]`) })
  expect((await (await request.get(path)).json()).data).not.toHaveProperty('manual_decision')
  await page.goto('/wardrobe?availability=unavailable')
  await card.locator('button.availability').click()
  await expect(section('整理意向')).toHaveCount(0)
  await expect(button('保存状态')).toHaveCount(0)
  await button('待洗').click()
  expect(writes).toBe(2)
  await button('可穿').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(/wardrobe\?availability=unavailable$/)
  await expect(card).toHaveCount(0)
  expect(writes).toBe(3)
  await page.goto(`/wardrobe/${id}`)
  await expect(page.locator('button.detail-state')).toHaveText('可穿')
  await page.locator('button.detail-state').click()
  await button('待洗').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('button.detail-state')).toHaveText('待洗')
  expect(writes).toBe(4)
  await page.goto('/wardrobe?availability=unavailable')
  await card.locator('button.availability').click()
  await button('补记').click()
  await button('可穿').click()
  await page.getByLabel('本次说明').fill('清洗完成')
  expect(writes).toBe(4)
  await button('保存状态').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(/wardrobe\?availability=unavailable$/)
  await expect(card).toHaveCount(0)
  expect(writes).toBe(5)

  await page.goto('/wardrobe?availability=available')
  await card.locator('button.availability').click()
  await expect(button('可穿')).toHaveAttribute('aria-pressed', 'true')
  await button('待洗').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(card).toHaveCount(0)
  expect(writes).toBe(6)
  await page.goto('/wardrobe?availability=unavailable')
  await card.locator('img').click()
  await expect(page).toHaveURL(detail)
  await expect(page.locator('button.detail-state')).toHaveText('待洗')
  await page.getByRole('button', { name: /^收纳位置/ }).click()
  await page.getByLabel('存放状态', { exact: true }).selectOption('stored')
  await section('单品状态').click()
  await expect(section('整理意向')).toHaveCount(0)
  await button('保存修改').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  let item = (await (await request.get(path)).json()).data
  expect(item.availability).toBe('unavailable')
  expect(item.lifecycle.unavailable_reason).toBe('washing')
  expect(item.lifecycle.storage).toBe('stored')
  expect(item).not.toHaveProperty('manual_decision')
  expect(item.lifecycle.fit).toBe('fits')
  await page.locator('button.detail-state').click()
  const oldImage = await (await request.get(item.image_url)).body()
  await page.getByRole('button', { name: '退出衣橱', exact: true }).click()
  await page.getByLabel('退出去向').selectOption('gifted')
  await expect(button('确认退出衣橱')).toBeDisabled()
  await page.getByLabel(/确认移出衣橱/).check()
  expect(impactReads).toBe(0)
  await page.getByRole('button', { name: '确认退出衣橱' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '撤销退出', exact: true })).toBeEnabled()
  expect(impactReads).toBe(0)
  expect(
    (await (await request.get('/api/v1/garments')).json()).data.items.some(
      (g: { id: string }) => g.id === id,
    ),
  ).toBe(false)
  // 从当前状态切换到已退出档案，不应留下互斥条件。
  await page.getByRole('link', { name: '返回衣橱' }).click()
  await expect(page).toHaveURL(/wardrobe\?availability=unavailable$/)
  await expect(card).toHaveCount(0)
  await button('筛选 1 项已选').click()
  await button('维修中').click()
  await expect(button('维修中')).toHaveAttribute('aria-pressed', 'true')
  await button('已退出档案').click()
  await expect(page.getByRole('group', { name: '状态', exact: true })).toHaveCount(0)
  await button('查看结果').click()
  await expect(page).toHaveURL('/wardrobe?ownership=retired')
  await expect(page.locator(`a[href="/wardrobe/${id}"]`)).toBeVisible()
  await page.locator(`a[href="/wardrobe/${id}"]`).click()
  await page.getByRole('button', { name: '撤销退出', exact: true }).click()
  await page.getByLabel('本次说明').fill('误操作')
  await page.getByRole('button', { name: '确认撤销退出' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  item = (await (await request.get(path)).json()).data
  expect(item.ownership).toBe('owned')
  expect(item.lifecycle.unavailable_reason).toBe('washing')
  expect(await (await request.get(item.image_url)).body()).toEqual(oldImage)
  await button('穿着与变更记录').click()
  await page.getByText('详情与更正', { exact: true }).first().click()
  await page.getByRole('button', { name: '更正这条记录' }).first().click()
  await page.getByLabel('更正说明').fill('补充说明：仍在待洗')
  await page.getByRole('button', { name: '保存记录' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('补充说明：仍在待洗', { exact: true })).toBeVisible()
  const beforeReload = writes
  await page.reload()
  await button('穿着与变更记录').click()
  await expect(page.getByText('补充说明：仍在待洗', { exact: true })).toBeVisible()
  expect(writes).toBe(beforeReload)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('lifecycle.png'), fullPage: true })
  await page.getByRole('link', { name: '返回衣橱' }).click()
  await expect(page).toHaveURL('/wardrobe?ownership=retired')
  await expect(card).toHaveCount(0)
  await button('筛选 1 项已选').click()
  await button('持有中').click()
  await button('待洗').click()
  await button('查看结果').click()
  await expect(page).toHaveURL('/wardrobe?wear_state=washing')
  await expect(card.locator('button.availability')).toHaveText('待洗')
  expect(writes).toBe(beforeReload)
  expect(errors).toEqual([])
})
