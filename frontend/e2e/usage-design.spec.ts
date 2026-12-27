import { expect, test } from '@playwright/test'
import { id, mockAudit, revision } from './content-audit-fixtures'
import { careGarment } from './care-fixtures'

for (const [width, height] of [
  [320, 568],
  [375, 667],
  [844, 390],
  [1280, 900],
]) {
  test(`旧统计链接直接回衣橱，保留窄屏操作和空态恢复 ${width}x${height}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const audit = await mockAudit(page, revision())
    const unexpected: string[] = []
    page.on('request', (req) => {
      const path = new URL(req.url()).pathname
      if (
        /^\/api\/v1\/(wardrobe\/(care|usage)|garments\/usage|inventory|seasonal-sessions|supply-plans)/.test(
          path,
        )
      )
        unexpected.push(path)
    })
    const item = { ...careGarment(1), name: '长名称'.repeat(30) }
    let state = 'normal'
    await page.route('**/api/v1/garments?*', (route) => {
      if (state === 'error')
        return route.fulfill({
          status: 422,
          json: { error: { code: 'INVALID', message: '读取失败' }, request_id: id(99) },
        })
      return route.fulfill({
        json: {
          data: { items: state === 'empty' ? [] : [item], next_cursor: null },
          request_id: id(99),
        },
      })
    })
    await page.goto('/wardrobe/usage?range=90&view=unrecorded&offset=20')
    await expect(page).toHaveURL('/wardrobe')
    const main = page.getByRole('main')
    await expect(main.getByRole('heading', { name: '我的衣橱' })).toBeVisible()
    await expect(main.getByRole('navigation', { name: '衣橱视图' })).toHaveCount(0)
    await expect(main.getByRole('link', { name: /^(洗衣|统计|整理|单品)$/ })).toHaveCount(0)
    await expect(page.locator('.garment-card').first()).toContainText(item.name)
    await page.screenshot({ path: info.outputPath('wardrobe-long-name.png') })
    await page.addStyleTag({ content: '.garment-card h3 {font-size:20px}' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    state = 'empty'
    await page.reload()
    await expect(main.getByRole('link', { name: '开始录入' })).toBeVisible()
    state = 'error'
    await page.reload()
    const retry = page.getByRole('button', { name: '重试读取衣橱' })
    await expect(retry).toBeVisible({ timeout: 15000 })
    state = 'normal'
    await retry.click()
    await expect(main.getByRole('heading', { name: item.name })).toBeVisible()
    expect(unexpected).toEqual([])
    expect(audit.writes).toEqual([])
    expect(audit.errors).toEqual([])
  })
}
