import { expect, test } from '@playwright/test'
import { actions, type CareAction } from '../src/features/wardrobe/care/api'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'

test('衣橱多选保留洗衣、原样重试、失败核对、标签和位置，历史不变', async ({
  page,
  request,
}, info) => {
  page.setDefaultTimeout(15000)
  const headers = () => ({ 'Idempotency-Key': randomUUID() })
  const get = async (path: string) => (await (await request.get(`/api/v1${path}`)).json()).data
  const ids: string[] = []
  const prefix = `日常验收-${randomUUID().slice(0, 8)}`
  for (let n = 0; n < 2; n++) {
    const upload = await request.post('/api/v1/imports/photos', {
      headers: headers(),
      multipart: {
        files: {
          name: 'care.png',
          mimeType: 'image/png',
          buffer: await readFile(new URL('./fixtures/shirt.png', import.meta.url)),
        },
      },
    })
    expect(upload.ok()).toBeTruthy()
    const bid = (await upload.json()).data.import_batch_id
    await expect
      .poll(async () => (await get(`/imports/${bid}`)).job_status, { timeout: 90000 })
      .toBe('succeeded')
    const row = (await get(`/imports/${bid}`)).rows[0]
    const confirm = await request.post(`/api/v1/imports/${bid}/confirm`, {
      headers: headers(),
      data: { rows: [{ row_id: row.id, expected_version: row.version }] },
    })
    expect(confirm.ok()).toBeTruthy()
    const gid = (await confirm.json()).data.rows[0].garment_id
    ids.push(gid)
    const g = await get(`/garments/${gid}`)
    expect(
      (
        await request.patch(`/api/v1/garments/${gid}`, {
          data: { expected_version: g.version, changes: { name: `${prefix}-${n + 1}` } },
        })
      ).ok(),
    ).toBeTruthy()
  }
  const first = await get(`/garments/${ids[0]}`)
  const manual = await request.post('/api/v1/manual-outfits', {
    headers: headers(),
    data: { mode: 'save', items: [{ garment_id: first.id, expected_version: first.version }] },
  })
  expect(manual.ok()).toBeTruthy()
  const revisionId = (await manual.json()).data.revision.id
  const history = await get(`/outfit-revisions/${revisionId}`)
  const errors: string[] = []
  const posts: { key: string; body: string }[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/wardrobe/care/actions'))
      posts.push({ key: r.headers()['idempotency-key'], body: r.postData()! })
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const selectBoth = async (enter = true) => {
    if (enter) await button('多选').click()
    for (let n = 0; n < 2; n++)
      await page.getByRole('checkbox', { name: `选择：${prefix}-${n + 1}`, exact: true }).check()
  }
  const execute = async (action: CareAction) => {
    if (action === 'mark_washing') await button('标待洗').click()
    if (action === 'wash_done') await button('洗好了').click()
    if (action === 'tags_remove') {
      await button('标签').click()
      const tag = page.getByRole('checkbox', { name: prefix, exact: true })
      await expect(tag).not.toBeChecked()
      await tag.check()
    }
    if (action === 'location_clear') await button('位置').click()
    if (action === 'tags_remove' || action === 'location_clear')
      await button(actions[action]).click()
    const confirm = button('确认' + actions[action])
    await expect(confirm).toBeEnabled()
    await confirm.click()
  }
  await page.goto(`/wardrobe?q=${prefix}`)
  await selectBoth()
  await page.reload()
  await expect(page.getByRole('button', { name: '已选 2 件' })).toBeVisible()
  expect(posts).toHaveLength(0)
  await page.route('**/api/v1/wardrobe/care/actions', async (route) => {
    await route.fetch()
    await route.abort('failed')
  })
  await execute('mark_washing')
  await expect(page.getByRole('alert')).toBeVisible()
  await page.unroute('**/api/v1/wardrobe/care/actions')
  await page.reload()
  await expect(page.getByRole('button', { name: '重试原操作' })).toBeVisible()
  expect(posts).toHaveLength(1)
  await page.getByRole('button', { name: '重试原操作' }).click()
  await expect(page.getByText('2 件已标为待洗')).toBeVisible()
  expect(posts[1]).toEqual(posts[0])
  for (const gid of ids)
    expect((await get(`/garments/${gid}`)).lifecycle.unavailable_reason).toBe('washing')
  await expect(page.getByRole('region', { name: '批量操作结果' })).toHaveCount(0)
  // 只从衣橱按卡片状态找回待洗衣服。完成后仍保留原有搜索。
  await button('筛选').click()
  await button('待洗').click()
  await button('查看结果').click()
  await expect(page).toHaveURL(/wear_state=washing/)
  await expect(page.locator('.garment-card')).toHaveCount(2)
  await page.reload()
  await expect(page.getByRole('button', { name: '移除筛选：待洗' })).toBeVisible()
  await selectBoth()
  await execute('wash_done')
  await expect(page.getByText('2 件已恢复可穿')).toBeVisible()
  await expect(page.locator('.garment-card')).toHaveCount(0)
  await button('移除筛选：待洗').click()
  await expect(page.getByRole('searchbox', { name: '搜索衣服' })).toHaveValue(prefix)
  await expect(page.locator('.garment-card')).toHaveCount(2)
  for (const gid of ids) expect((await get(`/garments/${gid}`)).availability).toBe('available')
  await expect(page.getByRole('region', { name: '批量操作结果' })).toHaveCount(0)
  await selectBoth()
  // 确认前由另一个客户端把其中一件衣服设为维修。
  const second = await get(`/garments/${ids[1]}`)
  expect(
    (
      await request.post(`/api/v1/garments/${ids[1]}/lifecycle`, {
        headers: headers(),
        data: {
          expected_version: second.version,
          action: 'availability',
          occurred_on: '2026-10-30',
          changes: { availability: 'unavailable', unavailable_reason: 'repair' },
          reason: '并发维修',
        },
      })
    ).ok(),
  ).toBeTruthy()
  await execute('mark_washing')
  await expect(page.getByText('1 件成功 · 1 件失败')).toBeVisible()
  await page.screenshot({ path: info.outputPath('care-partial.png'), fullPage: true })
  const count = posts.length
  await page.getByRole('button', { name: '重新核对失败项' }).click()
  await button('重新选择').click()
  await expect(page.getByRole('checkbox', { name: `选择：${prefix}-2`, exact: true })).toBeChecked()
  await expect(
    page.getByRole('checkbox', { name: `选择：${prefix}-1`, exact: true }),
  ).not.toBeChecked()
  expect(posts).toHaveLength(count)
  expect((await get(`/garments/${ids[1]}`)).lifecycle.unavailable_reason).toBe('repair')
  await expect(page.getByRole('region', { name: '批量操作结果' })).toHaveCount(0)
  await button('清空').click()
  await selectBoth(false)
  await button('位置').click()
  await page.getByLabel('新收纳位置').fill('衣柜二层')
  await execute('location_set')
  await expect(page.getByText('2 件已更新位置')).toBeVisible()
  for (const gid of ids) expect((await get(`/garments/${gid}`)).lifecycle.location).toBe('衣柜二层')
  await expect(page.getByRole('region', { name: '批量操作结果' })).toHaveCount(0)
  const tag = await request.post('/api/v1/tags', { data: { name: prefix } })
  expect(tag.ok()).toBeTruthy()
  const tagId = (await tag.json()).data.id
  await page.reload()
  await selectBoth()
  await button('标签').click()
  await page.getByRole('checkbox', { name: prefix, exact: true }).check()
  await execute('tags_add')
  await expect(page.getByText('2 件已添加标签')).toBeVisible()
  for (const gid of ids) expect((await get(`/garments/${gid}`)).custom_tag_ids).toContain(tagId)
  await expect(page.getByRole('region', { name: '批量操作结果' })).toHaveCount(0)
  await selectBoth()
  await execute('tags_remove')
  await expect(page.getByText('2 件已移除标签')).toBeVisible()
  for (const gid of ids) expect((await get(`/garments/${gid}`)).custom_tag_ids).not.toContain(tagId)
  await expect(page.getByRole('region', { name: '批量操作结果' })).toHaveCount(0)
  // 从更多筛选里删除正在使用的标签，原搜索和列表应自动恢复。
  await button('筛选').click()
  await button(prefix).click()
  await button('查看结果').click()
  await expect(page.locator('.garment-card')).toHaveCount(0)
  await button('筛选 1 项已选').click()
  await button('管理标签').click()
  await button('删除标签' + prefix).click()
  await button('确认删除标签').click()
  await expect(button('删除标签' + prefix)).toHaveCount(0)
  await expect(page).not.toHaveURL(/tag_id=/)
  await page.goBack()
  await button('查看结果').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.garment-card')).toHaveCount(2)
  await expect(page.getByRole('searchbox', { name: '搜索衣服' })).toHaveValue(prefix)
  await selectBoth()
  await execute('location_clear')
  await expect(page.getByText('2 件已清空位置')).toBeVisible()
  for (const gid of ids) expect((await get(`/garments/${gid}`)).lifecycle.location).toBeNull()
  expect(await get(`/outfit-revisions/${revisionId}`)).toEqual(history)
  expect(errors).toEqual([])
})
