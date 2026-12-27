import { test, expect } from '@playwright/test'
import { id, mockAudit, revision } from './content-audit-fixtures'
import { careGarment } from './care-fixtures'

const oldPaths = [
  'care',
  'care?group=washing&q=外套',
  'usage?range=90',
  'inventory',
  'inventory/subtypes',
  'inventory/spring/edit',
  'organization',
  'organization/plans/' + id(2),
  'organization/plans/' + id(2) + '/edit',
  'organization/garments/' + id(1),
  'seasonal',
  'seasonal/' + id(2) + '?review=todo',
  'organize',
  'care/lifecycle',
  'organize/lifecycle',
  'unknown-tool',
  'unknown-tool/nested',
]
test('下线的衣橱链接及其子路径直接回到衣橱，不读旧数据或加载同名单品', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const audit = await mockAudit(page, revision(), true)
  const blocked: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (
      /^\/api\/v1\/(?:wardrobe\/(?:care|usage)|inventory|organization|supply-plans|seasonal-sessions|garments\/)/.test(
        path,
      )
    )
      blocked.push(path)
  })
  await page.route('**/api/v1/garments*', (r) =>
    r.fulfill({
      json: { data: { items: [careGarment(1)], next_cursor: null }, request_id: id(99) },
    }),
  )
  await page.goto('/wardrobe?category=top')
  await expect(page.locator('.garment-card')).toHaveCount(1)
  for (const path of oldPaths) {
    await page.goto('/wardrobe/' + path)
    await expect(page).toHaveURL('/wardrobe')
    await expect(page.getByRole('heading', { name: '我的衣橱' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: '衣橱视图' })).toHaveCount(0)
    await expect(
      page.getByRole('link', { name: /^(洗衣|统计|整理|四季盘点|换季整理|洗衣清单|添置计划)$/ }),
    ).toHaveCount(0)
    await expect(page.getByRole('button', { name: '多选' })).toBeVisible()
  }
  await page.goBack()
  await expect(page).toHaveURL('/wardrobe')
  expect(blocked).toEqual([])
  expect(audit.writes).toEqual([])
  expect(audit.errors).toEqual([])
})

test('旧添置计划的参数不会把录入页带回整理页面', async ({ page }) => {
  const audit = await mockAudit(page, revision(), true)
  await page.goto('/imports?return_supply=' + id(2))
  await expect(page.getByRole('link', { name: '返回衣橱' })).toHaveAttribute('href', '/wardrobe')
  await expect(page.locator('a[href*="organization"],a[href*="return_supply"]')).toHaveCount(0)
  expect(audit.writes).toEqual([])
})
