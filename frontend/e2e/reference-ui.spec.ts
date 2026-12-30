import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

import { id as uuid, mockAudit, revision } from './content-audit-fixtures'
import type { Reference } from '../src/features/reference/api'

for (const [width, height] of [
  [320, 568],
  [375, 667],
  [844, 390],
  [1280, 900],
]) {
  test(`reference UI ${width}x${height}: edit, protect draft, errors and zero automatic writes`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height })
    const id = '00000000-0000-4000-8000-000000000001'
    let writes = 0
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const ref = {
      id,
      version: 3,
      image_url: '/reference-fixture.png',
      analysis: {
        subject: 'multiple',
        clues: [],
        warnings: ['主体不明确，未选取任何人的衣服。请裁剪图片或手工添加线索。'],
      },
      clues: [],
      confirmed: false,
      current_job_id: null,
      revision_ids: [],
      provider_mode: 'qwen',
      created_at: '2026-11-12T00:00:00Z',
    }
    const photo = await readFile(new URL('./fixtures/shirt.png', import.meta.url))
    await page.route('**/reference-fixture.png', (r) =>
      r.fulfill({ body: photo, contentType: 'image/png' }),
    )
    await page.route('**/api/v1/**', async (route) => {
      if (route.request().method() !== 'GET') {
        writes++
        return route.abort()
      }
      const path = new URL(route.request().url()).pathname
      if (path === `/api/v1/references/${id}`)
        return route.fulfill({ json: { data: ref, request_id: id } })
      if (path === '/api/v1/references')
        return route.fulfill({ json: { data: [ref], request_id: id } })
      return route.continue()
    })
    await page.goto(`/collections/reference/${id}`)
    await expect(page.getByRole('heading', { name: '核对单品' })).toBeVisible()
    await page.getByRole('button', { name: '上装', exact: true }).click()
    await page.getByRole('button', { name: '黑色', exact: true }).click()
    await expect(page.getByRole('button', { name: '黑色', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    const chip = await page.getByRole('button', { name: '黑色', exact: true }).boundingBox()
    expect(chip!.height).toBeGreaterThanOrEqual(44)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy()
    await page.screenshot({
      scale: 'css',
      path: info.outputPath('reference-editor.png'),
      fullPage: true,
    })
    await page.getByRole('link', { name: '返回全部参考图' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page).toHaveURL(/\/collections\/reference$/)
    await page.screenshot({
      scale: 'css',
      path: info.outputPath('reference-list.png'),
      fullPage: true,
    })
    await page.getByRole('link', { name: /继续编辑/ }).click()
    await expect(page.getByRole('button', { name: /上装.*黑色/ })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('button', { name: /上装.*黑色/ })).toBeVisible()
    expect(writes).toBe(0)
    expect(errors).toEqual([])
  })
}

test('缺下装时保留上次搭配，展开才读取，刷新不重发', async ({ page }, info) => {
  const look = revision()
  const audit = await mockAudit(page, look)
  const refId = uuid(50)
  const jobId = uuid(51)
  const clues: Reference['clues'] = [
    { category: 'top', color_codes: [], style_codes: [], layer: 'unknown' },
  ]
  const ref: Reference = {
    id: refId,
    version: 4,
    image_url: '/audit-assets/item.svg',
    confirmed: true,
    clues,
    analysis: { subject: 'single', clues, warnings: [] },
    revision_ids: [look.id],
    provider_mode: 'fake',
    current_job_id: jobId,
    created_at: look.created_at,
  }
  const reply = (data: unknown) => ({ json: { data, request_id: uuid(99) } })
  await page.route(`**/api/v1/references/${refId}`, (route) => route.fulfill(reply(ref)))
  await page.route(`**/api/v1/jobs/${jobId}`, (route) =>
    route.fulfill(
      reply({
        id: jobId,
        status: 'succeeded',
        kind: 'reference_generate',
        error: null,
        result: { no_match: true, no_match_reason: 'missing_bottom', reference_version: 4 },
      }),
    ),
  )
  let loads = 0
  await page.route(`**/api/v1/outfit-revisions/${look.id}`, (route) => {
    loads++
    return route.fulfill(reply(look))
  })
  await page.setViewportSize({ width: 320, height: 667 })
  await page.goto('/collections/reference/' + refId)
  const message = page.getByText('还缺一件可穿的下装或连衣裙。')
  await expect(message).toBeVisible()
  await expect(page.getByRole('link', { name: '查看衣橱' })).toHaveAttribute('href', '/wardrobe')
  await expect(page.getByText('查看上次搭配')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.screenshot({ path: info.outputPath('no-match.png'), scale: 'css', fullPage: true })
  expect(loads).toBe(0)
  await page.getByText('查看上次搭配').click()
  await expect(page.getByRole('heading', { name: /上次搭配/ })).toBeVisible()
  await expect(page.getByRole('button', { name: '记录穿着' })).toHaveCount(0)
  expect(loads).toBe(1)
  await page.reload()
  await expect(message).toBeVisible()
  expect(loads).toBe(1)
  expect(audit.errors).toEqual([])
  expect(audit.writes).toEqual([])
})

test('选图后确认才上传分析，核对后独立生成，切换方案进入详情再返回', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const result = revision(3)
  const audit = await mockAudit(page, result, true)
  const id = uuid(44)
  const ids = [uuid(61), uuid(62)]
  const clues: Reference['clues'] = [
    { category: 'top', color_codes: ['white'], style_codes: ['minimal'], layer: 'inner' },
    { category: 'bottom', color_codes: ['black'], style_codes: [], layer: 'unknown' },
    { category: 'shoes', color_codes: ['brown'], style_codes: [], layer: 'unknown' },
  ]
  const ref: Reference = {
    id,
    version: 1,
    image_url: '/fixture-shirt.png',
    analysis: null,
    confirmed: false,
    clues: [],
    revision_ids: [],
    provider_mode: null,
    current_job_id: null,
    created_at: result.created_at,
  }
  const fixture = await readFile(new URL('./fixtures/shirt.png', import.meta.url))
  const response = (data: unknown) => ({ json: { data, request_id: uuid(99) } })
  const calls: string[] = []
  await page.route('**/fixture-shirt.png', (r) =>
    r.fulfill({ body: fixture, contentType: 'image/png' }),
  )
  await page.route('**/api/v1/references**', (r) => {
    const req = r.request(),
      path = new URL(req.url()).pathname
    if (req.method() === 'GET') return r.fulfill(response(path.endsWith('/references') ? [] : ref))
    expect(req.headers()['idempotency-key']).toBeTruthy()
    if (path.endsWith('/references')) {
      calls.push('upload')
      return r.fulfill(response(ref))
    }
    const data = req.postDataJSON()
    expect(data.expected_version).toBe(ref.version)
    if (req.method() === 'PATCH') {
      calls.push('confirm')
      ref.version++
      ref.clues = data.clues
      ref.confirmed = true
      return r.fulfill(response(ref))
    }
    const analyzing = path.endsWith('/analyze')
    calls.push(analyzing ? 'analyze' : 'generate')
    ref.provider_mode = 'fake'
    ref.current_job_id = uuid(analyzing ? 50 : 51)
    ref.version += 2
    if (analyzing) {
      ref.clues = clues
      ref.analysis = { subject: 'single', clues, warnings: [] }
    } else {
      expect(ref.confirmed).toBe(true)
      ref.revision_ids = ids
    }
    return r.fulfill(response({ job_id: ref.current_job_id, status: 'queued' }))
  })
  await page.route('**/api/v1/jobs/*', (r) =>
    r.fulfill(
      response({
        id: ref.current_job_id,
        status: 'succeeded',
        error: null,
        result: { no_match: false },
      }),
    ),
  )
  await page.route('**/api/v1/outfit-revisions/*', (r) =>
    r.fulfill(
      response({
        ...result,
        id: r.request().url().split('/').at(-1),
        reason: '白色上装与黑色下装的配色相近。',
        unmet_requirements: ['鞋子的颜色无法核对'],
        guidance: { summary: '保留了白色上装和黑色下装的配色。', attention: [] },
        request_snapshot: { reference_clues: clues },
        items: result.items.map((item, i) => ({
          ...item,
          attributes: { name: ['白色上装', '黑色长裤', '休闲鞋'][i] },
          image_url: '/fixture-shirt.png',
        })),
      }),
    ),
  )
  await page.goto('/collections/reference')
  await page.getByLabel('选择参考图').setInputFiles('e2e/fixtures/shirt.png')
  await expect(page.getByAltText('待上传的参考图')).toBeVisible()
  await page.screenshot({ scale: 'css', path: info.outputPath('pick.png') })
  const analyze = page.getByRole('button', { name: '上传并分析' })
  await analyze.click()
  await page.getByRole('button', { name: '暂不分析' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(calls).toEqual([])
  await analyze.click()
  await page.getByRole('button', { name: '确认分析' }).click()
  await expect(page.locator('.ref-clue-summary')).toHaveCount(3)
  await expect(page.locator('.reference-clue')).toHaveCount(0)
  expect(calls).toEqual(['upload', 'analyze'])
  await page.reload()
  await expect(page.getByRole('button', { name: /上装.*白色/ })).toBeVisible()
  await page.screenshot({ scale: 'css', path: info.outputPath('review.png') })
  await page.getByRole('button', { name: '放大参考图' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: '确认这些单品' }).click()
  await expect(page.getByRole('button', { name: '生成近似搭配' })).toBeEnabled()
  expect(calls).toEqual(['upload', 'analyze', 'confirm'])
  await page.getByRole('button', { name: '生成近似搭配' }).click()
  await page.getByRole('button', { name: '方案 2' }).click()
  await expect(page.getByText('保留了白色上装和黑色下装的配色。')).toBeVisible()
  await expect(page.getByText('鞋子的颜色无法核对')).not.toBeVisible()
  await page.getByText('查看搭配依据').click()
  await expect(page.getByText('鞋子的颜色无法核对')).toBeVisible()
  await page.getByText('查看搭配依据').click()
  for (const [label, title] of [
    ['收藏', '收藏这套'],
    ['记录穿着', '记录穿着'],
  ] as const) {
    const button = page.getByRole('button', { name: label, exact: true })
    await button.click()
    await expect(page.getByRole('dialog', { name: title })).toBeVisible()
    await page.goBack()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(button).toBeFocused()
  }
  await page.screenshot({ scale: 'css', path: info.outputPath('results.png') })
  await page.getByRole('link', { name: '查看搭配详情' }).click()
  await expect(page).toHaveURL('/collections/' + ids[1])
  await page.getByRole('link', { name: '返回参考图搭配' }).click()
  await expect(page.getByRole('button', { name: '方案 2' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: '修改单品' }).click()
  await page.getByRole('button', { name: /上装.*白色/ }).click()
  await page.getByRole('button', { name: '黑色', exact: true }).click()
  await page.getByRole('button', { name: '确认这些单品' }).click()
  await expect(page.getByText('这是上次的搭配，单品有变化。')).toBeVisible()
  await page.reload()
  await expect(page.getByText('这是上次的搭配，单品有变化。')).toBeVisible()
  expect(calls).toEqual(['upload', 'analyze', 'confirm', 'generate', 'confirm'])
  expect(audit.writes).toEqual([])
  expect(audit.errors).toEqual([])
})

for (const retry of [false, true]) {
  test(retry ? '中断后只重发原上传，不自动分析' : '只保存参考图，刷新不分析', async ({ page }) => {
    const result = revision(3)
    const audit = await mockAudit(page, result, true)
    const ref: Reference = {
      id: uuid(47),
      version: 1,
      image_url: '/fixture-shirt.png',
      analysis: null,
      confirmed: false,
      clues: [],
      revision_ids: [],
      provider_mode: null,
      current_job_id: null,
      created_at: result.created_at,
    }
    const keys: string[] = []
    await page.route('**/api/v1/references**', (route) => {
      const req = route.request()
      const list = new URL(req.url()).pathname.endsWith('/references')
      if (req.method() !== 'GET') {
        expect(list).toBe(true)
        keys.push(req.headers()['idempotency-key'])
        if (retry && keys.length === 1) return route.abort('failed')
      }
      return route.fulfill({
        json: { data: list && req.method() === 'GET' ? [] : ref, request_id: uuid(99) },
      })
    })
    await page.goto('/collections/reference')
    await page.getByLabel('选择参考图').setInputFiles('e2e/fixtures/shirt.png')
    if (retry) {
      await page.getByRole('button', { name: '上传并分析' }).click()
      await page.getByRole('button', { name: '确认分析' }).click()
      await page.getByRole('button', { name: '重发原上传' }).click()
    } else {
      await page.getByRole('button', { name: '仅保存图片' }).click()
    }
    await expect(page).toHaveURL('/collections/reference/' + ref.id)
    await page.reload()
    await expect(page.getByRole('button', { name: '分析参考图', exact: true })).toBeEnabled()
    expect(keys[0]).toBeTruthy()
    expect(keys).toEqual(retry ? [keys[0], keys[0]] : [keys[0]])
    expect(audit.writes).toEqual([])
    expect(audit.errors).toEqual([])
  })
}
