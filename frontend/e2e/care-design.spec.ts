import { expect, test } from '@playwright/test'
import { id, mockAudit, revision } from './content-audit-fixtures'
import { careGarment as garment } from './care-fixtures'

for (const [width, height] of [
  [320, 568],
  [375, 667],
  [844, 390],
  [1280, 900],
]) {
  test(`多选底栏五个动作始终可见，核对和读取失败均不自动提交 ${width}×${height}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const audit = await mockAudit(page, revision(), true)
    const items = Array.from({ length: 20 }, (_, i) => ({
      ...garment(i + 1),
      image_url: '/audit-assets/item.svg',
    }))
    const first = { ...items[0], name: '很长的外套名称'.repeat(12) }
    items[0] = first
    const envelope = (data: unknown) => ({ data, request_id: id(99) })
    await page.route('**/api/v1/garments*', (route) =>
      route.fulfill({ json: envelope({ items, next_cursor: null }) }),
    )
    let failed = true
    await page.route('**/api/v1/garments/*', (route) =>
      failed ? route.abort('failed') : route.fulfill({ json: envelope(first) }),
    )
    await page.goto('/wardrobe')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('多选').click()
    const bar = page.getByRole('group', { name: '处理已选衣服' })
    const check = page.getByRole('checkbox', { name: '选择：' + first.name })
    await expect(bar.getByRole('link', { name: '手动搭配' })).toBeVisible()
    for (const label of ['标待洗', '洗好了', '标签', '位置'])
      await expect(button(label)).toBeDisabled()
    await page.screenshot({ path: info.outputPath('multi-select.png') })
    await check.check()
    await page.getByRole('checkbox', { name: '选择：待洗单品 20' }).scrollIntoViewIfNeeded()
    for (const label of ['搭配', '标待洗', '洗好了', '标签', '位置']) {
      const control = button(label)
      await expect(control).toBeEnabled()
      await expect(control).toBeInViewport({ ratio: 0.99 })
      const box = (await control.boundingBox())!
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(box.width).toBeGreaterThanOrEqual(44)
    }
    await button('洗好了').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('alert')).toContainText(first.name)
    await expect(button('确认恢复可穿')).toBeDisabled()
    failed = false
    await button('重新核对').click()
    await expect(button('确认恢复可穿')).toBeEnabled()
    await expect(dialog.getByText('待洗 → 可穿')).toBeVisible()
    await page.screenshot({ path: info.outputPath('wash-confirm.png') })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.keyboard.press('Escape')
    await expect(button('洗好了')).toBeFocused()
    await expect(check).toBeChecked()
    expect(audit.errors).toEqual([])
    expect(audit.writes).toEqual([])
  })
}
