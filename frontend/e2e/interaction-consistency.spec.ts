import { test, expect } from '@playwright/test'
import { mockAudit, revision, id } from './content-audit-fixtures'

test('乱序返回的单品按画面顺序浏览，键盘与调整面板顺序一致', async ({ page }) => {
  const rev = revision(4)
  for (const piece of rev.items) piece.attributes.name = piece.slot
  rev.items.reverse()
  const audit = await mockAudit(page, rev)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/')
  const photos = page.locator('.piece-photo')
  const expected = ['top', 'outerwear', 'bottom', 'shoes']
  await expect(photos).toHaveCount(expected.length)
  await photos.first().focus()
  let lastY = 0
  for (const [index, name] of expected.entries()) {
    const item = photos.nth(index)
    if (index) await page.keyboard.press('Tab')
    await expect(item).toBeFocused()
    await expect(item).toHaveAccessibleName('查看' + name)
    const box = await item.boundingBox()
    expect(box!.y).toBeGreaterThan(lastY)
    lastY = box!.y
  }
  await page.getByRole('button', { name: '调整这套', exact: true }).click()
  await expect(page.locator('.adjust-item-info strong')).toHaveText(expected)
  expect(audit.errors).toEqual([])
  expect(audit.writes).toEqual([])
})

test('衣橱和天气再次点选可取消，其他选项保留', async ({ page }) => {
  const audit = await mockAudit(page, revision(), true)
  await page.goto('/wardrobe')
  const top = page.getByRole('button', { name: '上装', exact: true })
  const summer = page.getByRole('button', { name: '夏', exact: true })
  await top.click()
  await summer.click()
  await top.click()
  await expect(top).toHaveAttribute('aria-pressed', 'false')
  await expect(summer).toHaveAttribute('aria-pressed', 'true')
  await summer.click()
  await expect(page).toHaveURL('/wardrobe')
  await page.goto('/outfits/prepare')
  await page.getByText(/^天气与城市/).click()
  await page.getByLabel('天气来源').selectOption('manual')
  await page.getByLabel('手动温度（℃）').fill('0')
  const sunny = page.getByRole('button', { name: '晴天', exact: true })
  await sunny.click()
  await expect(page.getByLabel('天气现象')).toHaveValue('晴天')
  await sunny.click()
  await expect(page.getByLabel('天气现象')).toHaveValue('')
  await expect(page.getByLabel('手动温度（℃）')).toHaveValue('0')
  expect(audit.writes).toEqual([])
  expect(audit.errors).toEqual([])
})

test('首页收藏来自当前方案，刷新保留，取消前能返回，编辑穿着受保护', async ({ page }) => {
  const audit = await mockAudit(page, revision())
  await page.goto('/')
  const heart = page.getByRole('button', { name: '取消收藏这套' })
  await expect(heart).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await heart.click()
  await expect(page.getByRole('button', { name: '确认取消收藏' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: '记录穿着', exact: true }).click()
  await page.getByLabel('穿着备注（选填）').fill('保留备注')
  await page.getByRole('button', { name: '关闭面板' }).click()
  await page.getByRole('button', { name: '继续编辑' }).click()
  await expect(page.getByLabel('穿着备注（选填）')).toHaveValue('保留备注')
  expect(audit.errors).toEqual([])
  expect(audit.writes).toEqual([])
})

test('偏好中同一颜色只保留最后的选择，不自动保存', async ({ page }) => {
  const audit = await mockAudit(page, revision(), true)
  await page.route('**/api/v1/profile/preferences', (r) =>
    r.request().method() === 'GET'
      ? r.fulfill({
          json: {
            request_id: id(99),
            data: {
              version: 1,
              preferences: {
                style_codes: [],
                fit: null,
                thermal: null,
                preferred_colors: [],
                avoided_colors: [],
                notes: null,
              },
            },
          },
        })
      : r.fallback(),
  )
  await page.goto('/settings/preferences')
  const color = (label: string) =>
    page.getByRole('group', { name: label }).getByRole('checkbox', { name: '黑色', exact: true })
  await color('喜欢的颜色').check()
  await color('避开的颜色').check()
  await expect(color('喜欢的颜色')).not.toBeChecked()
  await expect(color('避开的颜色')).toBeChecked()
  await expect(page.getByRole('button', { name: '保存偏好' })).toBeEnabled()
  expect(audit.writes).toEqual([])
})

test('旅行新建时不猜省份或温度，按真实目的地和天数建议名称', async ({ page }) => {
  const audit = await mockAudit(page, revision(), true)
  await page.route('**/api/v1/travel-plans?*', (r) =>
    r.fulfill({ json: { data: [], request_id: id(99) } }),
  )
  await page.goto('/collections/travel')
  await page.getByRole('button', { name: '保存行程' }).click()
  const destinationError = page.getByText('请选择目的地，或填写省份和城市。')
  await expect(destinationError).toBeFocused()
  await page.getByText('手动填写目的地', { exact: true }).click()
  await expect(page.getByLabel('省份')).toHaveValue('')
  await page.getByLabel('省份').selectOption('浙江省')
  await page.getByLabel('城市', { exact: true }).fill('杭州')
  await expect(destinationError).toHaveCount(0)
  await expect(page.getByLabel('行程名称')).toHaveAttribute('placeholder', '杭州 · 3 天')
  await page.getByText('逐日安排').click()
  const weather = page.getByLabel('手动填写这一天的天气')
  await weather.last().check()
  await page.getByLabel('温度（℃）').fill('7')
  await page.getByLabel('天气现象').fill('雨')
  await page.getByLabel('行程天数').selectOption('1')
  await expect(page.getByLabel('温度（℃）')).toHaveCount(0)
  await page.getByLabel('行程天数').selectOption('3')
  await expect(page.getByLabel('温度（℃）')).toHaveValue('7')
  await expect(page.getByLabel('天气现象')).toHaveValue('雨')
  await weather.last().uncheck()
  await weather.first().check()
  await expect(page.getByLabel('温度（℃）')).toHaveValue('')
  await page.reload()
  await expect(page.getByLabel('温度（℃）')).toHaveValue('')
  await page.getByLabel('温度（℃）').fill('0')
  await page.getByLabel('天气现象').fill('雪')
  await page.route('**/api/v1/travel-plans', (r) =>
    r.request().method() === 'POST'
      ? r.fulfill({
          status: 409,
          json: { error: { code: 'VERSION_CONFLICT', message: '请核对行程' } },
        })
      : r.fallback(),
  )
  const submitted = page.waitForRequest(
    (r) => r.method() === 'POST' && r.url().endsWith('/travel-plans'),
    { timeout: 4500 },
  )
  await page.getByRole('button', { name: '保存行程' }).click()
  const data = (await submitted).postDataJSON()
  expect(data.name).toBe('杭州 · 3 天')
  expect(data.days[0].weather).toEqual({ temperature_c: 0, condition: '雪' })
  expect(audit.errors).toEqual([])
  expect(audit.writes).toEqual([])
})

test('参考图先预览，移除后可重新选择，返回不会误丢图片', async ({ page }) => {
  const audit = await mockAudit(page, revision(), true)
  await page.goto('/collections/reference')
  const input = page.getByLabel('选择参考图')
  const upload = page.getByRole('button', { name: '上传并分析', exact: true })
  await expect(upload).toHaveCount(0)
  await input.setInputFiles('e2e/fixtures/shirt.png')
  await expect(page.getByAltText('待上传的参考图')).toBeVisible()
  await expect(upload).toBeEnabled()
  await page.getByRole('link', { name: '返回穿搭记录' }).click()
  await page.getByRole('button', { name: '继续编辑' }).click()
  await page.getByRole('button', { name: '移除所选图片' }).click()
  await expect(upload).toHaveCount(0)
  await input.setInputFiles('e2e/fixtures/shirt.png')
  await expect(upload).toBeEnabled()
  expect(audit.writes).toEqual([])
  expect(audit.errors).toEqual([])
})
