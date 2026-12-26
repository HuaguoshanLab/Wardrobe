import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
const batchId = '00000000-0000-4000-8000-000000000091'
const id1 = '00000000-0000-4000-8000-000000000092'
const id2 = '00000000-0000-4000-8000-000000000093'
const envelope = (data: unknown) => ({ data, request_id: batchId })
const photoBatch = {
  id: batchId,
  source: 'photos',
  parent_job_id: batchId,
  job_status: 'succeeded',
  job_error: null,
}
const attributes = {
  name: '白色衬衫',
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
}
const row = (id: string, number: number) => ({
  id,
  row_number: number,
  filename: `shirt-${number}.png`,
  image_asset_id: id,
  image_url: '/test-shirt.png',
  has_cutout: false,
  draft: { ...attributes },
  version: 1,
  touched_fields: [],
  validation_errors: [],
  processing_errors: {},
  row_status: 'ready',
  conversion_status: 'succeeded',
  analysis_status: 'succeeded',
  cutout_status: 'not_requested',
  analysis_notes: [],
  analysis_source: 'fake',
  confirmed_garment_id: null,
})
test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', (route) =>
    route.request().method() === 'GET' ? route.continue() : route.abort('blockedbyclient'),
  )
  await page.route('**/test-shirt.png', async (route) =>
    route.fulfill({
      contentType: 'image/png',
      body: await readFile(new URL('./fixtures/shirt.png', import.meta.url)),
    }),
  )
})

test('photo previews append, remove and protect switching; upload stays explicit', async ({
  page,
}, info) => {
  const posts: string[] = []
  await page.route('**/api/v1/imports/photos', (route) => {
    posts.push(route.request().headers()['idempotency-key'])
    return route.fulfill({
      json: envelope({ import_batch_id: batchId, job_id: batchId, status: 'queued' }),
    })
  })
  await page.route(`**/api/v1/imports/${batchId}`, (route) =>
    route.fulfill({ json: envelope({ ...photoBatch, rows: [row(id1, 1)] }) }),
  )
  await page.goto('/imports')
  const bytes = await readFile(new URL('./fixtures/shirt.png', import.meta.url))
  await page
    .getByLabel('上传照片')
    .setInputFiles({ name: 'shirt.png', mimeType: 'image/png', buffer: bytes })
  await page
    .getByLabel('上传照片')
    .setInputFiles({ name: 'second.png', mimeType: 'image/png', buffer: bytes })
  await expect(page.locator('.import-file')).toHaveCount(2)
  await page.getByRole('button', { name: '移除 second.png' }).click()
  await expect(page.locator('.import-file')).toHaveCount(1)
  await page.getByRole('button', { name: /导入 Excel/ }).click()
  await expect(page.getByRole('dialog', { name: '切换录入方式？' })).toBeVisible()
  await page.getByRole('button', { name: '保留当前选择' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(posts).toHaveLength(0)
  await page.screenshot({ path: info.outputPath('photos-selected.png'), fullPage: true })
  await page.getByRole('button', { name: '上传并识别照片' }).click()
  await expect(page.getByRole('heading', { name: '审核衣服', exact: true })).toBeVisible()
  expect(posts).toHaveLength(1)
  await page.reload()
  await expect(page.getByRole('heading', { name: '审核衣服', exact: true })).toBeVisible()
  expect(posts).toHaveLength(1)
})

test('failed confirmation restores exact objects after refresh and locks new selection', async ({
  page,
}, info) => {
  let rows = [row(id1, 1), row(id2, 2)]
  const requests: { body: string | null; key: string | undefined }[] = []
  await page.route(`**/api/v1/imports/${batchId}`, (route) =>
    route.fulfill({ json: envelope({ ...photoBatch, rows }) }),
  )
  await page.route(`**/api/v1/imports/${batchId}/confirm`, (route) => {
    requests.push({
      body: route.request().postData(),
      key: route.request().headers()['idempotency-key'],
    })
    if (requests.length === 1) {
      rows = rows.map((item) => ({ ...item, version: 2 }))
      return route.abort('failed')
    }
    rows = rows.map((item) => (item.id === id1 ? { ...item, row_status: 'confirmed' } : item))
    return route.fulfill({
      json: envelope({ rows: [{ row_id: id1, status: 'confirmed', garment_id: id1, errors: [] }] }),
    })
  })
  await page.goto(`/imports/${batchId}`)
  await page.getByLabel('选择第 1 行').check()
  await page.getByRole('button', { name: '确认选中（1）' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(requests).toHaveLength(0)
  await page.screenshot({ path: info.outputPath('confirm-mocked.png') })
  await page.getByRole('button', { name: '确认入库', exact: true }).click()
  await expect(page.getByRole('button', { name: '重试上次确认' })).toBeVisible()
  await expect(page.getByLabel('选择第 2 行')).toBeDisabled()
  await page.reload()
  await expect(page.getByRole('button', { name: '重试上次确认' })).toBeVisible()
  await expect(page.getByLabel('选择第 2 行')).toBeDisabled()
  expect(requests).toHaveLength(1)
  await page.getByRole('button', { name: '重试上次确认' }).click()
  await expect(page.getByText('本次确认：1 件已入库。')).toBeVisible()
  expect(requests[0]).toEqual(requests[1])
  expect(JSON.parse(requests[1].body!).rows).toEqual([{ row_id: id1, expected_version: 1 }])
  await expect(page.getByLabel('选择第 2 行')).toBeEnabled()
})

test('部分入库后只复核版本冲突的单品，展示最新内容，手动确认后使用新版本', async ({ page }) => {
  let rows = [row(id1, 1), row(id2, 2)]
  const requests: { body: unknown; key: string }[] = []
  await page.route(`**/api/v1/imports/${batchId}`, (route) =>
    route.fulfill({ json: envelope({ ...photoBatch, rows }) }),
  )
  await page.route(`**/api/v1/imports/${batchId}/confirm`, (route) => {
    const request = route.request()
    requests.push({ body: request.postDataJSON(), key: request.headers()['idempotency-key'] })
    const first = requests.length === 1
    rows = [
      { ...row(id1, 1), row_status: 'confirmed' },
      {
        ...row(id2, 2),
        draft: { ...attributes, name: '蓝色外套' },
        row_status: first ? 'ready' : 'confirmed',
        version: 2,
      },
    ]
    const confirmed = {
      row_id: first ? id1 : id2,
      status: 'confirmed',
      garment_id: first ? id1 : id2,
      errors: [],
    }
    const stale = { row_id: id2, status: 'version_conflict', garment_id: null, errors: [] }
    return route.fulfill({ json: envelope({ rows: first ? [confirmed, stale] : [confirmed] }) })
  })
  await page.goto(`/imports/${batchId}`)
  await page.getByRole('button', { name: '选择本页待确认' }).click()
  await page.getByRole('button', { name: '确认选中（2）' }).click()
  const confirm = page.getByRole('button', { name: '确认入库', exact: true })
  await confirm.click()
  const recheck = page.getByRole('button', { name: '重新核对 1 件' })
  await expect(recheck).toBeInViewport()
  await expect(page.getByText('本次确认：1 件已入库。')).toBeVisible()
  const notice = page.locator('.import-confirm-result')
  await expect(notice).toBeFocused()
  expect((await notice.boundingBox())!.y).toBeGreaterThanOrEqual(
    await page
      .locator('.subpage-header')
      .evaluate((header) => header.getBoundingClientRect().bottom),
  )
  await recheck.click()
  const review = page.getByRole('dialog', { name: '确认将 1 件加入衣橱？' })
  await expect(review).toContainText('蓝色外套')
  await expect(review).not.toContainText('第 1 行')
  expect(requests).toHaveLength(1)
  await confirm.click()
  await expect(page.getByRole('heading', { name: '本批已处理完毕' })).toBeVisible()
  expect(requests).toHaveLength(2)
  expect(requests[0].body).toEqual({
    rows: [
      { row_id: id1, expected_version: 1 },
      { row_id: id2, expected_version: 1 },
    ],
  })
  expect(requests[1].body).toEqual({ rows: [{ row_id: id2, expected_version: 2 }] })
  expect(requests[1].key).not.toBe(requests[0].key)
})

test('核对面板打开时收到新版本，先展示更新，不能按旧内容入库', async ({ page }) => {
  let latest = false
  const requests: unknown[] = []
  await page.route(`**/api/v1/imports/${batchId}`, (route) =>
    route.fulfill({
      json: envelope({
        ...photoBatch,
        job_status: latest ? 'succeeded' : 'running',
        rows: [
          latest
            ? { ...row(id1, 1), version: 2, draft: { ...attributes, name: '新名称' } }
            : row(id1, 1),
        ],
      }),
    }),
  )
  await page.route(`**/api/v1/imports/${batchId}/confirm`, (route) => {
    requests.push(route.request().postDataJSON())
    return route.fulfill({
      json: envelope({ rows: [{ row_id: id1, status: 'confirmed', garment_id: id1, errors: [] }] }),
    })
  })
  await page.goto(`/imports/${batchId}`)
  const single = page.getByRole('button', { name: '核对入库', exact: true })
  await expect(single).toBeVisible()
  await expect(page.getByLabel('选择第 1 行')).toHaveCount(0)
  await expect(page.locator('.import-confirm-bar')).toHaveCount(0)
  await single.click()
  const review = page.getByRole('dialog')
  await expect(review).toContainText('白色衬衫')
  latest = true
  await expect(page.locator('.review-table')).toContainText('新名称')
  const confirm = review.getByRole('button', { name: '确认入库', exact: true })
  await confirm.click()
  await expect(review).toContainText('新名称')
  await expect(review.getByRole('alert')).toContainText('请重新核对')
  expect(requests).toEqual([])
  await confirm.click()
  await expect(page.getByText('本次确认：1 件已入库。')).toBeVisible()
  expect(requests).toEqual([{ rows: [{ row_id: id1, expected_version: 2 }] }])
})

test('去背景完成后版本冲突，定位到读取入口，手动修改仅在复核后提交', async ({ page }) => {
  const initial = row(id1, 1)
  const ready = {
    ...initial,
    has_cutout: true,
    cutout_status: 'succeeded',
    draft: { ...initial.draft, name: '后台返回的名称' },
    version: 2,
  }
  const edits: unknown[] = []
  await page.route(`**/api/v1/imports/${batchId}`, (route) =>
    route.fulfill({
      json: envelope({
        ...photoBatch,
        job_status: edits.length ? 'succeeded' : 'running',
        rows: [edits.length ? ready : { ...initial, cutout_status: 'running' }],
      }),
    }),
  )
  await page.route(`**/api/v1/imports/${batchId}/rows/${id1}`, (route) => {
    const body = route.request().postDataJSON()
    edits.push(body)
    if (edits.length === 1)
      return route.fulfill({
        status: 409,
        json: {
          error: { code: 'VERSION_CONFLICT', message: '审核行已更新，请保留草稿并重新读取' },
          request_id: batchId,
        },
      })
    return route.fulfill({
      json: envelope({ ...ready, draft: { ...ready.draft, ...body.changes }, version: 3 }),
    })
  })
  await page.goto(`/imports/${batchId}`)
  await page.getByRole('button', { name: '修改属性' }).click()
  const name = page.getByLabel('名称', { exact: true })
  const category = page.getByLabel('品类', { exact: true })
  await name.fill('我的白鞋')
  await category.selectOption('shoes')
  await page.getByRole('button', { name: '外观与场景' }).click()
  const save = page.getByRole('button', { name: '保存修改' })
  await save.click()
  const refresh = page.getByRole('button', { name: '保留草稿并读取新版本' })
  await expect(refresh).toBeFocused()
  await expect(refresh).toBeInViewport()
  await refresh.click()
  await expect(page.getByText('已读取新版本，手动修改已保留。请核对后再次保存。')).toBeFocused()
  await expect(name).toHaveValue('我的白鞋')
  await expect(category).toHaveValue('shoes')
  const changes = { name: '我的白鞋', category: 'shoes' }
  expect(edits).toEqual([{ expected_version: 1, changes }])
  await save.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(edits).toEqual([
    { expected_version: 1, changes },
    { expected_version: 2, changes },
  ])
})

test('review isolates source errors and protects editor drafts; actions require confirmation', async ({
  page,
}, info) => {
  const rows = [
    row(id1, 1),
    {
      ...row(id2, 2),
      image_asset_id: null,
      image_url: null,
      row_status: 'invalid',
      conversion_status: 'failed',
      processing_errors: { conversion: '图片跨行，请修正 Excel' },
      validation_errors: ['图片必填'],
    },
  ]
  let writes = 0
  await page.route(`**/api/v1/imports/${batchId}`, (route) =>
    route.fulfill({
      json: envelope({
        id: batchId,
        source: 'excel',
        parent_job_id: batchId,
        job_status: 'succeeded',
        job_error: null,
        rows,
      }),
    }),
  )
  await page.route(`**/api/v1/imports/${batchId}/rows/*`, (route) => {
    writes++
    return route.fulfill({ json: envelope({ ...rows[0], row_status: 'skipped' }) })
  })
  await page.goto(`/imports/${batchId}`)
  await expect(page.getByRole('button', { name: '需处理', exact: true })).toHaveText('需处理 1')
  await page.screenshot({ path: info.outputPath('review-mocked.png'), fullPage: true })
  await page.getByRole('button', { name: '需处理', exact: true }).click()
  await page.getByText('更多操作', { exact: true }).click()
  await expect(page.getByRole('button', { name: '重试转换' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: '修正文件后重新上传' })).toBeVisible()
  await page.getByRole('button', { name: '全部', exact: true }).click()
  await page.getByRole('button', { name: '修改属性' }).first().click()
  await page.getByLabel('名称', { exact: true }).fill('未保存的名称')
  const inputBounds = await page.getByLabel('名称', { exact: true }).boundingBox()
  const footerBounds = await page
    .locator('.sheet-footer')
    .filter({ has: page.getByRole('button', { name: '保存修改' }) })
    .boundingBox()
  expect(inputBounds!.y + inputBounds!.height).toBeLessThanOrEqual(footerBounds!.y)
  await page.screenshot({ path: info.outputPath('editor-mocked.png') })
  await page.getByRole('button', { name: '关闭面板' }).click()
  const discard = page.getByRole('dialog', { name: '放弃未保存的修改？' })
  await expect(discard).toBeVisible()
  await discard.getByRole('button', { name: '继续编辑' }).click()
  await expect(discard).toHaveCount(0)
  await expect(page.getByLabel('名称', { exact: true })).toHaveValue('未保存的名称')
  await page.getByRole('button', { name: '取消编辑' }).click()
  await page.getByRole('button', { name: '放弃修改', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(writes).toBe(0)
  await page.getByText('更多操作', { exact: true }).first().click()
  await page.getByRole('button', { name: '移除此行' }).first().click()
  await expect(page.getByRole('dialog', { name: '移除此行？' })).toBeVisible()
  expect(writes).toBe(0)
  await page.getByRole('button', { name: '暂不操作' }).click()
})

test('real entry and Excel guide fit narrow screens without uploading', async ({ page }, info) => {
  const writes: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/') && request.method() !== 'GET') writes.push(request.url())
  })
  await page.goto('/imports')
  await page.getByRole('button', { name: /导入 Excel/ }).click()
  await page.getByText('如何填写模板和放置图片？').click()
  await expect(page.getByRole('link', { name: /下载 Excel 模板/ })).toBeVisible()
  await page.screenshot({ path: info.outputPath('excel.png'), fullPage: true })
  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true)
  }
  expect(writes).toEqual([])
})
