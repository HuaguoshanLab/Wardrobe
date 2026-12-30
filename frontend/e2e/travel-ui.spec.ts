import { test, expect } from '@playwright/test'
import { travelFixture } from './travel-fixture'

for (const repeatLimit of [false, true]) {
  test(`行程库存不足能直接${repeatLimit ? '定位重复穿设置' : '查看衣橱'}，不重发任务`, async ({
    page,
    request,
  }, info) => {
    await page.setViewportSize({ width: 320, height: 568 })
    const { id, plan, errors, writes } = await travelFixture(page, request)
    const response = (data: unknown) => ({ json: { data, request_id: id } })
    const error = repeatLimit
      ? { code: 'TRAVEL_REPEAT_LIMIT', message: '还需安排 3 天，不重复穿只够 2 天' }
      : { code: 'INSUFFICIENT_WARDROBE', message: '还缺一双可穿的鞋' }
    await page.route('**/api/v1/travel-plans/' + id, (r) =>
      r.fulfill(
        response({
          ...plan,
          current_job_id: id,
          ...(repeatLimit
            ? { draft: { ...plan.draft, allow_repeat: false }, revision: null, packing: [] }
            : {}),
        }),
      ),
    )
    await page.route('**/api/v1/jobs/' + id, (r) =>
      r.fulfill(response({ id, status: 'failed', error })),
    )
    await page.goto('/collections/travel/' + id)
    await expect(page.getByRole('alert')).toContainText(error.message)
    await page.reload()
    await expect(page.getByRole('alert')).toContainText(repeatLimit ? '行程已保存' : '已保留原方案')
    await expect(page.getByRole('alert')).not.toContainText('稍后重试')
    await page.screenshot({ path: info.outputPath('inventory.png') })
    if (repeatLimit) {
      await page.getByRole('button', { name: '调整重复穿设置' }).click()
      const repeat = page.getByLabel('允许上装、下装和裙装重复穿')
      await expect(repeat).toBeFocused()
      await expect(repeat).toBeInViewport()
      await expect(repeat).not.toBeChecked()
      await repeat.check()
      await page.getByRole('link', { name: '返回旅行计划' }).click()
      await expect(page.getByRole('alert')).toContainText(error.message)
    } else {
      await expect(page.getByRole('link', { name: '查看衣橱' })).toHaveAttribute(
        'href',
        '/wardrobe',
      )
      await expect(page.locator('.travel-outfit')).toBeVisible()
    }
    expect(writes()).toBe(0)
    expect(errors).toEqual([])
  })
}

for (const retry of [false, true]) {
  test(`删除旅行计划后列表、地址和返回记录一致${retry ? '（重发原操作）' : ''}`, async ({
    page,
    request,
  }) => {
    const { id, plan, errors, writes } = await travelFixture(page, request)
    const keys: string[] = []
    let deleted = false
    let readsAfterDelete = 0
    const response = (data: unknown) => ({ json: { data, request_id: id } })
    await page.route('**/api/v1/travel-plans?*', (route) =>
      route.fulfill(response(deleted ? [] : [plan])),
    )
    await page.route(`**/api/v1/travel-plans/${id}`, (route) => {
      const req = route.request()
      if (req.method() !== 'DELETE') {
        if (deleted && req.method() === 'GET') readsAfterDelete++
        return route.fallback()
      }
      keys.push(req.headers()['idempotency-key'])
      if (retry && keys.length === 1) return route.abort('failed')
      deleted = true
      return route.fulfill(response(plan))
    })
    await page.goto('/collections/travel')
    await page.getByRole('link', { name: new RegExp(plan.draft.name) }).click()
    await page.getByLabel('行程详情与管理').click()
    await page.getByRole('button', { name: '删除计划', exact: true }).click()
    await page.getByRole('button', { name: '确认删除计划' }).click()
    if (retry) {
      await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible()
      await page.reload()
      await page.getByRole('button', { name: '重发原操作' }).click()
    }
    await expect(page.getByLabel('搜索预报城市')).toBeVisible()
    await expect(page).toHaveURL('/collections/travel')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(await page.evaluate(() => history.state?.__wardrobeSheet)).toBeUndefined()
    await page.reload()
    await expect(page.getByRole('button', { name: '保存并生成搭配' })).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL('/collections/travel')
    expect(readsAfterDelete).toBe(0)
    expect(keys).toHaveLength(retry ? 2 : 1)
    expect(keys[0]).toBeTruthy()
    expect(new Set(keys).size).toBe(1)
    expect(writes()).toBe(0)
    expect(errors).toEqual([])
  })
}

for (const [width, height] of [
  [320, 568],
  [375, 667],
  [844, 390],
  [1280, 900],
]) {
  test(`travel readable preview and draft at ${width}x${height}`, async ({
    page,
    request,
  }, info) => {
    await page.setViewportSize({ width, height })
    if (width === 844) await page.emulateMedia({ reducedMotion: 'reduce' })
    const { id, draft, garments, errors, writes } = await travelFixture(page, request)
    await page.goto(`/collections/travel/${id}`)
    await expect(page.getByRole('heading', { name: draft.name, exact: true })).toBeVisible()
    await expect(page.locator('.travel-outfit')).toHaveCount(1)
    await expect(page.locator('.trip-guidance')).toContainText('行程天气未知')
    await expect(page.locator('.travel-day')).not.toContainText('天气未知')
    await expect(page.getByText('含重复穿着的基础衣物，请确认清洁条件。')).not.toBeVisible()
    await page.getByText('查看行程说明').click()
    await expect(page.getByText('含重复穿着的基础衣物，请确认清洁条件。')).toBeVisible()
    await page.getByText('查看行程说明').click()
    await expect(page.getByRole('button', { name: '删除计划' })).not.toBeVisible()
    await expect(page.locator('.trip-day-tabs button')).toHaveCount(3)
    for (let i = 0; i < 3; i++) {
      await page.locator('.trip-day-tabs button').nth(i).click()
      await expect(page.locator('.travel-day h2')).toContainText(draft.days[i].date)
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy()
    await page.screenshot({ path: info.outputPath('travel-plan.png'), fullPage: true })
    await expect(page.getByRole('region', { name: '已保存行程条件' })).toContainText('期望 8 件')
    await page.getByRole('button', { name: /行李清单 ·/ }).click()
    await expect(page.locator('#travel-packing')).toBeFocused()
    await expect(page.locator('.travel-day')).toHaveCount(0)
    await page.getByRole('button', { name: /每日搭配 ·/ }).click()
    await expect(page.locator('.travel-day h2')).toContainText(draft.days[2].date)
    await page.getByRole('button', { name: /行李清单 ·/ }).click()
    await page.getByRole('button', { name: '只看待收拾' }).click()
    await expect(page.getByRole('button', { name: '只看待收拾' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await page.getByRole('button', { name: '历史版本', exact: true }).click()
    await page.getByRole('button', { name: '查看第 0 版', exact: true }).click()
    await expect(page.locator('.travel-packing')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '调整这一天', exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: '回到当前版本' }).click()
    const adjust = page.getByRole('button', { name: '调整这一天', exact: true }).first()
    await adjust.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByLabel('这一天的调整要求').fill('明天需要更正式')
    await page.goBack()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(adjust).toBeFocused()
    await adjust.click()
    await expect(page.getByLabel('这一天的调整要求')).toHaveValue('明天需要更正式')
    await page.getByRole('button', { name: '暂不操作', exact: true }).click()
    await expect(adjust).toBeFocused()
    await page.getByLabel('行程详情与管理').click()
    const remove = page.getByRole('button', { name: '删除计划', exact: true })
    await remove.click()
    await page.getByRole('button', { name: '保留计划', exact: true }).click()
    await expect(remove).toBeFocused()
    await page.getByRole('button', { name: '编辑行程', exact: true }).click()
    await page.getByText('行程名称与备注').click()
    await page.getByLabel('行程名称').fill('未提交草稿')
    await page.getByText('逐日安排').click()
    await page.getByLabel('手动填写这一天的天气').first().check()
    const reset = page.getByRole('button', { name: '重置草稿', exact: true })
    await reset.click()
    await expect(page.getByRole('dialog', { name: '重置行程草稿？' })).toBeVisible()
    await page.getByRole('button', { name: '继续编辑', exact: true }).click()
    await expect(reset).toBeFocused()
    await expect(page.getByLabel('行程名称')).toHaveValue('未提交草稿')
    await page.screenshot({ path: info.outputPath('travel-editor.png'), fullPage: true })
    await page.reload()
    await expect(page.getByRole('heading', { name: '编辑行程' })).toBeVisible()
    await page.getByText('行程名称与备注').click()
    await expect(page.getByLabel('行程名称')).toHaveValue('未提交草稿')
    await expect(page.getByLabel('手动填写这一天的天气').first()).toBeChecked()
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy()
    await page.getByText(/^必带单品/).click()
    await page.locator('.travel-pick input').first().check()
    await expect(page.locator('.travel-selected strong')).not.toHaveText('正在读取单品…')
    await expect(page.locator('.travel-selected')).not.toContainText(garments[0].id.slice(0, 8))
    await page.locator('.travel-selected button').filter({ hasText: '移除' }).click()
    await reset.click()
    await page.getByRole('button', { name: '确认重置草稿' }).click()
    await expect(page.getByLabel('行程名称')).toHaveValue(draft.name)
    await expect(page.getByLabel('手动填写这一天的天气').first()).not.toBeChecked()
    expect(writes()).toBe(0)
    expect(errors).toEqual([])
  })
}

test('packing gives immediate feedback, keeps saved progress, and recovers a failed write', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 375, height: 667 })
  const { id, plan, errors } = await travelFixture(page, request)
  let release: () => void = () => {}
  let attempts = 0
  await page.route(`**/api/v1/travel-plans/${id}/packing`, async (route) => {
    attempts++
    if (attempts === 1) {
      await new Promise<void>((resolve) => {
        release = resolve
      })
      const body = route.request().postDataJSON()
      plan.packing.forEach((entry) => {
        if (entry.garment_id === body.garment_id) entry.packed = body.packed
      })
      plan.version++
      return route.fulfill({ json: { data: plan, request_id: id } })
    }
    return route.fulfill({
      status: 503,
      json: {
        error: { code: 'UNAVAILABLE', message: '保存暂不可用', details: {} },
        request_id: id,
      },
    })
  })
  await page.goto(`/collections/travel/${id}`)
  await page.getByRole('button', { name: /行李清单 ·/ }).click()
  const row = page.locator('.travel-pack-row').first()
  await row.getByRole('checkbox').check()
  await expect(row).toContainText('正在保存…')
  await expect(row.getByRole('checkbox')).toBeChecked()
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '0')
  release()
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '1')
  await expect(page.getByRole('button', { name: '编辑行程', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: '只看待收拾' }).click()
  await expect(page.locator('.travel-pack-row')).toHaveCount(plan.packing.length - 1)
  await page.getByRole('button', { name: '只看待收拾' }).click()
  await row.getByRole('checkbox').uncheck()
  await expect(page.getByRole('button', { name: '重发原操作' })).toBeVisible()
  await expect(row.getByRole('checkbox')).toBeChecked()
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '1')
  expect(attempts).toBe(2)
  expect(errors).toEqual([])
})

test('failed adjustment remains closable and keeps its text for explicit recovery', async ({
  page,
  request,
}) => {
  const { id, errors } = await travelFixture(page, request)
  let calls = 0
  await page.route(`**/api/v1/travel-plans/${id}/generate`, async (route) => {
    calls++
    return route.fulfill({
      status: 503,
      json: { error: { code: 'UNAVAILABLE', message: '网络中断', details: {} }, request_id: id },
    })
  })
  await page.goto(`/collections/travel/${id}`)
  const trigger = page.getByRole('button', { name: '调整这一天', exact: true }).first()
  await trigger.click()
  await page.getByLabel('这一天的调整要求').fill('保留外套，换成更正式的鞋')
  await page.getByRole('button', { name: '确认调整这一天' }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('提交未完成')
  await page.getByRole('button', { name: '暂不操作', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: '读取状态并结束恢复' }).click()
  await trigger.click()
  await expect(page.getByLabel('这一天的调整要求')).toHaveValue('保留外套，换成更正式的鞋')
  await page.getByRole('button', { name: '暂不操作', exact: true }).click()
  expect(calls).toBe(1)
  expect(errors).toEqual([])
})

test('seven-day editor keeps focused fields above the save bar and search Enter never saves', async ({
  page,
  request,
}, info) => {
  await page.setViewportSize({ width: 375, height: 667 })
  const { id, writes, errors } = await travelFixture(page, request)
  await page.goto(`/collections/travel/${id}`)
  await page.getByRole('button', { name: '编辑行程', exact: true }).click()
  await page.getByLabel('行程天数').selectOption('7')
  await expect(page.locator('.travel-day-input')).toHaveCount(7)
  await page.getByText('行程名称与备注').click()
  await page.getByLabel('行程名称').fill('城市慢旅行'.repeat(12))
  await page.getByLabel('补充要求').fill('需要适合步行的鞋子。'.repeat(40))
  await page.getByLabel('补充要求').press('Tab')
  await page.getByLabel('补充要求').focus()
  const field = await page.getByLabel('补充要求').boundingBox()
  const footer = await page.locator('.travel-editor-footer').boundingBox()
  expect(field!.y).toBeGreaterThanOrEqual(0)
  expect(field!.y + field!.height).toBeLessThanOrEqual(footer!.y)
  await page.screenshot({ path: info.outputPath('seven-day-editor-viewport.png') })
  await page.getByText(/^必带单品/).click()
  await page.getByLabel('查找必带衣服').fill('不存在的旅行单品')
  await page.getByLabel('查找必带衣服').press('Enter')
  await expect(page.getByText('没有找到可用单品。')).toBeVisible()
  await expect(page.getByLabel('行程名称')).toHaveValue('城市慢旅行'.repeat(12))
  expect(writes()).toBe(0)
  expect(errors).toEqual([])
})

for (const fail of [false, true]) {
  test(`输入唯一城市后一次完成保存与生成${fail ? '，生成断网只重发生成' : ''}`, async ({
    page,
    request,
  }) => {
    const { id, plan, writes, errors } = await travelFixture(page, request)
    const response = (data: unknown) => ({ json: { data, request_id: id } })
    const city = {
      ...plan.draft.city,
      source: 'qweather',
      id: '101280601',
      latitude: 22.54,
      longitude: 114.06,
    }
    const calls: string[] = []
    const keys: string[] = []
    let ready = false
    await page.route('**/api/v1/travel-plans?*', (r) => r.fulfill(response([])))
    await page.route('**/api/v1/weather/cities?*', (r) => {
      calls.push('lookup')
      return r.fulfill(response([city]))
    })
    await page.route('**/api/v1/travel-plans', (r) => {
      calls.push('save')
      plan.draft = r.request().postDataJSON()
      return r.fulfill(response({ ...plan, revision: null, packing: [] }))
    })
    await page.route('**/api/v1/travel-plans/' + id, (r) =>
      r.fulfill(
        response(
          ready ? { ...plan, current_job_id: id } : { ...plan, revision: null, packing: [] },
        ),
      ),
    )
    await page.route('**/api/v1/travel-plans/' + id + '/generate', (r) => {
      calls.push('generate')
      keys.push(r.request().headers()['idempotency-key'])
      expect(r.request().postDataJSON()).toEqual({ expected_version: plan.version })
      if (fail && keys.length === 1) return r.abort('failed')
      ready = true
      plan.revision.request = plan.draft
      return r.fulfill(response({ job_id: id, status: 'queued' }))
    })
    await page.route('**/api/v1/jobs/' + id, (r) =>
      r.fulfill(response({ id, status: 'succeeded', error: null })),
    )
    await page.goto('/collections/travel')
    await page.getByLabel('搜索预报城市').fill('深圳')
    await page.getByLabel('全程场合').selectOption('work')
    await page.getByText('逐日安排').click()
    await page.getByLabel('主要场合').nth(1).selectOption('formal')
    expect(calls).toEqual([])
    await page.getByRole('button', { name: '保存并生成搭配' }).click()
    await expect(page).toHaveURL('/collections/travel/' + id)
    expect(plan.draft.name).toBe('深圳 · 3 天')
    expect(plan.draft.city).toEqual(city)
    expect(plan.draft.days.map((d) => d.occasion)).toEqual(['work', 'formal', 'work'])
    expect(calls).toEqual(['lookup', 'save', 'generate'])
    if (fail) {
      await expect(page.getByText(/行程已保存/)).toBeVisible()
      await page.reload()
      await page.getByRole('button', { name: '重发原操作' }).click()
    }
    await expect(page.locator('.travel-outfit')).toBeVisible()
    await page.reload()
    await expect(page.locator('.travel-outfit')).toBeVisible()
    expect(keys).toHaveLength(fail ? 2 : 1)
    expect(new Set(keys).size).toBe(1)
    expect(calls.filter((c) => c === 'save')).toHaveLength(1)
    expect(writes()).toBe(0)
    expect(errors).toEqual([])
  })
}
test('城市重名时先选目的地，没查到时保留原文，不写入行程', async ({ page, request }) => {
  const { id, plan, writes, errors } = await travelFixture(page, request)
  await page.route('**/api/v1/travel-plans?*', (r) =>
    r.fulfill({ json: { data: [], request_id: id } }),
  )
  const cities = ['北京市', '吉林省'].map((adm1, i) => ({
    ...plan.draft.city,
    source: 'qweather',
    name: '朝阳',
    adm1,
    adm2: '',
    id: String(i),
    latitude: 40,
    longitude: 116,
  }))
  await page.route('**/api/v1/weather/cities?*', (r) =>
    r.fulfill({
      json: {
        data: new URL(r.request().url()).searchParams.get('q') === '朝阳' ? cities : [],
        request_id: id,
      },
    }),
  )
  await page.goto('/collections/travel')
  const input = page.getByLabel('搜索预报城市')
  await input.fill('朝阳')
  await page.getByRole('button', { name: '保存并生成搭配' }).click()
  await expect(page.locator('.trip-matches button')).toHaveCount(2)
  await page.getByRole('button', { name: /北京市/ }).click()
  await expect(page.locator('.trip-city')).toContainText('北京市')
  await page.getByRole('button', { name: '更换城市' }).click()
  await input.fill('测试城市')
  await input.press('Enter')
  await expect(page.getByLabel('城市', { exact: true })).toHaveValue('测试城市')
  expect(writes()).toBe(0)
  expect(errors).toEqual([])
})

test('列表直达行李，切回搭配后可从编辑返回，草稿保留但不提交', async ({ page, request }) => {
  const { id, plan, writes, errors } = await travelFixture(page, request)
  await page.route('**/api/v1/travel-plans?*', (r) =>
    r.fulfill({ json: { data: [plan], request_id: id } }),
  )
  await page.goto('/collections/travel')
  await page.getByRole('link', { name: /行李清单/ }).click()
  await expect(page.getByRole('progressbar')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('progressbar')).toBeVisible()
  await page.getByRole('button', { name: /每日搭配 ·/ }).click()
  await page.locator('.trip-day-tabs button').last().click()
  await page.getByRole('button', { name: '编辑行程' }).click()
  await page.getByLabel('行程天数').selectOption('5')
  await page.getByRole('link', { name: '返回旅行计划' }).click()
  await expect(page.locator('.travel-day h2')).toContainText(plan.draft.days[2].date)
  await page.getByRole('button', { name: '编辑行程' }).click()
  await expect(page.getByLabel('行程天数')).toHaveValue('5')
  expect(writes()).toBe(0)
  expect(errors).toEqual([])
})

test('保存未收到回执时恢复同一笔行程，刷新和重发都不会自动生成', async ({ page, request }) => {
  const { id, plan, writes, errors } = await travelFixture(page, request)
  const keys: string[] = []
  const result = { ...plan, revision: null, packing: [] }
  await page.route('**/api/v1/travel-plans?*', (r) =>
    r.fulfill({ json: { data: [], request_id: id } }),
  )
  await page.route('**/api/v1/travel-plans/' + id, (r) =>
    r.fulfill({ json: { data: result, request_id: id } }),
  )
  await page.route('**/api/v1/travel-plans', (r) => {
    keys.push(r.request().headers()['idempotency-key'])
    return keys.length === 1
      ? r.abort('failed')
      : r.fulfill({ json: { data: result, request_id: id } })
  })
  await page.goto('/collections/travel')
  await page.getByRole('button', { name: '手动填写目的地' }).click()
  await page.getByLabel('省份').selectOption('广东省')
  await page.getByLabel('城市', { exact: true }).fill('深圳')
  await page.getByRole('button', { name: '保存并生成搭配' }).click()
  await expect(page.getByRole('button', { name: '重发原操作' })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: '重发原操作' }).click()
  await expect(page.getByRole('button', { name: '生成旅行计划' })).toBeVisible()
  expect(keys).toHaveLength(2)
  expect(keys[0]).toBeTruthy()
  expect(keys[0]).toBe(keys[1])
  expect(writes()).toBe(0)
  expect(errors).toEqual([])
})
