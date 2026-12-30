import { expect, test } from '@playwright/test'
import { mockAudit, revision } from './content-audit-fixtures'
test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', (route) =>
    route.request().method() === 'GET' ? route.continue() : route.abort(),
  )
})
test('Back dismisses sheet and close leaves no extra history', async ({ page }) => {
  await page.goto('/settings')
  await page.getByRole('link', { name: '我的衣橱', exact: true }).click()
  await page.getByRole('button', { name: /^筛选/ }).click()
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL('/wardrobe')
  await expect.poll(() => page.evaluate(() => !!history.state?.__wardrobeSheet)).toBe(false)
  await page.goBack()
  await expect(page).toHaveURL('/settings')
  await page.getByRole('link', { name: '我的衣橱', exact: true }).click()
  await page.getByRole('button', { name: /^筛选/ }).click()
  await page.getByRole('button', { name: '关闭面板' }).click()
  await expect.poll(() => page.evaluate(() => !!history.state?.__wardrobeSheet)).toBe(false)
  await page.goBack()
  await expect(page).toHaveURL('/settings')
})
test('tag drafts survive Back and nested confirmation; discard clears history', async ({
  page,
}, info) => {
  await page.goto('/settings')
  await page.getByRole('link', { name: '我的衣橱', exact: true }).click()
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await page.getByRole('button', { name: '管理标签' }).click()
  await page.getByLabel('新标签', { exact: true }).fill('尚未保存的标签')
  await page.goBack()
  const confirm = page.getByRole('dialog', { name: '放弃未保存的标签？' })
  await expect(confirm).toBeVisible()
  await page.goBack()
  await expect(confirm).toHaveCount(0)
  await expect(page.getByLabel('新标签', { exact: true })).toHaveValue('尚未保存的标签')
  await page.getByRole('button', { name: '关闭面板' }).click()
  await expect(confirm).toBeVisible()
  await page.screenshot({ path: info.outputPath('tag-discard.png') })
  await page.getByRole('button', { name: '放弃修改', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '更多筛选' })).toBeVisible()
  await expect(page.getByRole('button', { name: '管理标签' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => !!history.state?.__wardrobeSheet)).toBe(false)
  await page.goBack()
  await expect(page).toHaveURL('/settings')
})
test('small-screen upload entry is visible and editable text stays 16px', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 375, height: 667 })
  for (const [path, label] of [
    ['/settings/preferences', '偏好补充'],
    ['/outfits/prepare', '本次补充要求'],
  ]) {
    await page.goto(path)
    await expect(page.getByLabel(label, { exact: true })).toHaveCSS('font-size', '16px')
  }
  await page.goto('/imports')
  const picker = page.locator('.import-file-picker')
  await expect(picker).toBeVisible()
  const bounds = await picker.boundingBox()
  const nav = await page.locator('.sidebar').boundingBox()
  expect(bounds!.y + bounds!.height).toBeLessThan(nav!.y)
  await page.screenshot({ path: info.outputPath('upload-small.png') })
  await page.goto('/')
  await page.screenshot({ path: info.outputPath('today-small.png') })
})

test('route-backed adjustment closes without reopening on Back', async ({ page }) => {
  const audit = await mockAudit(page, revision())
  await page.goto('/settings')
  await page.getByRole('link', { name: '今日穿搭', exact: true }).click()
  await page.getByRole('button', { name: '调整这套', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '调整这套', exact: true })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).not.toHaveURL(/adjust=1/)
  await expect.poll(() => page.evaluate(() => !!history.state?.__wardrobeSheet)).toBe(false)
  await page.goBack()
  await expect(page).toHaveURL('/settings')
  expect(audit.writes).toEqual([])
  expect(audit.errors).toEqual([])
})

test('窄屏操作成对等宽、单项占满、确认面板能返回', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const check = async (selector: string, count: number) => {
    const group = page.locator(selector)
    const buttons = group.locator(':scope > .button')
    await expect(buttons).toHaveCount(count)
    const [left, right] = await buttons.evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().toJSON()),
    )
    const row = await group.evaluate((el) => {
      const css = getComputedStyle(el)
      return el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)
    })
    expect(left.height).toBeGreaterThanOrEqual(44)
    if (count === 1) expect(left.width).toBeCloseTo(row, 0)
    else {
      expect(left.width).toBeCloseTo(right.width, 0)
      expect(left.height).toBe(right.height)
      expect(left.top).toBe(right.top)
      expect(right.left - left.right).toBeCloseTo(10, 0)
      expect(right.right - left.left).toBeCloseTo(row, 0)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  await page.goto('/settings/location')
  await check('form.actions', 2)
  await expect(page.getByRole('button', { name: '使用当前位置' })).toHaveCSS('height', '46px')
  await page.getByText('找不到城市？手动填写').click()
  await check('.settings-disclosure .actions', 1)
  await page.goto('/settings/backups')
  await check('.backup-section .action-grid', 1)
  await page.goto('/collections/travel?edit=1')
  await check('.travel-editor-footer', 2)
  await page.goto('/collections/reference')
  await page.getByLabel('选择参考图').setInputFiles('e2e/fixtures/shirt.png')
  await check('.reference-upload-buttons', 2)
  await page.getByRole('button', { name: '上传并分析' }).click()
  await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1')
  await check('.sheet-footer', 2)
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByAltText('待上传的参考图')).toBeVisible()
})
