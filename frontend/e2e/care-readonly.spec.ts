import { expect, test } from '@playwright/test'

test('真实衣橱只读检查多选底栏、状态核对和刷新', async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const writes: string[] = [],
    errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/api/v1/**', (route) => {
    if (route.request().method() === 'GET') return route.continue()
    writes.push(route.request().url())
    return route.abort('blockedbyclient')
  })
  const response = page.waitForResponse(
    (r) => new URL(r.url()).pathname === '/api/v1/garments' && r.ok(),
  )
  await page.goto('/wardrobe/care?group=all')
  await expect(page).toHaveURL('/wardrobe')
  const items = (await (await response).json()).data.items
  await expect(page.locator('.garment-card')).toHaveCount(items.length)
  const index = items.findIndex(
    (g: {
      is_demo: boolean
      availability: string
      lifecycle: { unavailable_reason: string | null }
    }) =>
      !g.is_demo &&
      (g.availability === 'available' || g.lifecycle.unavailable_reason === 'washing'),
  )
  if (index >= 0) {
    const first = items[index]
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('多选').click()
    const check = page.locator('.wardrobe-select-card').nth(index).getByRole('checkbox')
    await check.check()
    const action = first.availability === 'available' ? '标待洗' : '洗好了'
    await button(action).click()
    await expect(
      page.getByRole('dialog').getByRole('button', { name: /^确认(标为待洗|恢复可穿)$/ }),
    ).toBeEnabled()
    await page.screenshot({ path: info.outputPath('deployed-confirmation.png') })
    await page.keyboard.press('Escape')
    await expect(button(action)).toBeFocused()
    await page.reload()
    await expect(check).toBeChecked()
    await button('清空').click()
    await button('退出多选').click()
    await expect(button('多选')).toBeVisible()
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(writes).toEqual([])
  expect(errors).toEqual([])
})
