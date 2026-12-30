import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

for (const source of ['photos', 'excel'] as const) {
  test(`${source}: preview, edit, confirm, refresh, filter and delete`, async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(90000)
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    let uploads = 0
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith(`/imports/${source}`)) uploads++
    })
    await page.goto('/imports')
    if (source === 'excel') {
      await page.getByRole('button', { name: '导入 Excel', exact: false }).click()
      const template = await request.get('/api/v1/imports/template')
      await page.getByLabel('上传 Excel').setInputFiles({
        name: 'e2e.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: await template.body(),
      })
    } else {
      await page.getByLabel('上传照片').setInputFiles({
        name: 'e2e.png',
        mimeType: 'image/png',
        buffer: await readFile(new URL('./fixtures/shirt.png', import.meta.url)),
      })
    }
    await page.getByRole('button', { name: /上传并/ }).click()
    await expect(page.getByRole('heading', { name: '审核衣服' })).toBeVisible()
    await expect(page.getByRole('button', { name: '核对入库', exact: true })).toBeEnabled({
      timeout: 60000,
    })
    await expect(page.getByRole('button', { name: '核对入库', exact: true })).toBeEnabled()
    await page.reload()
    await expect(page.getByRole('heading', { name: '审核衣服' })).toBeVisible()
    expect(uploads).toBe(1)
    await page.getByRole('button', { name: '修改属性' }).click()
    const name = `E2E-${source}-${testInfo.project.name}-${Date.now()}`
    await page.getByLabel('名称', { exact: true }).fill(name)
    await page.getByLabel('品类', { exact: true }).selectOption('shoes')
    const save = async () => {
      const response = page.waitForResponse(
        (r) => r.request().method() === 'PATCH' && r.url().includes('/rows/'),
      )
      await page.getByRole('button', { name: '保存修改' }).click()
      return response
    }
    let saved = await save()
    // A background cutout can finish after the row becomes editable.
    if (saved.status() === 409) {
      expect((await saved.json()).error.code).toBe('VERSION_CONFLICT')
      const refresh = page.getByRole('button', { name: '保留草稿并读取新版本' })
      await expect(refresh).toBeFocused()
      await refresh.click()
      await expect(page.getByText('已读取新版本，手动修改已保留。请核对后再次保存。')).toBeVisible()
      await expect(page.getByLabel('名称', { exact: true })).toHaveValue(name)
      await expect(page.getByLabel('品类', { exact: true })).toHaveValue('shoes')
      saved = await save()
    }
    expect(saved.ok(), await saved.text()).toBeTruthy()
    await expect(page.getByRole('dialog', { name: /修改属性/ })).toHaveCount(0)
    await page.screenshot({
      path: `/private/tmp/wardrobe-p2-${source}-${testInfo.project.name}-review.png`,
      fullPage: true,
    })
    await page.getByRole('button', { name: '核对入库', exact: true }).click()
    const review = page.getByRole('dialog', { name: '确认将 1 件加入衣橱？' })
    const confirm = review.getByRole('button', { name: '确认入库', exact: true })
    const added = page.getByRole('heading', { name: '本批已处理完毕' })
    const changed = review.getByText('已显示最新内容，请重新核对后再确认。')
    const recheck = page.getByRole('button', { name: '重新核对 1 件' })
    await expect(review).toContainText(name)
    await confirm.click()
    // Cutout can also finish after saving. Re-read the changed item before a new confirmation.
    await expect(added.or(changed).or(recheck)).toBeVisible()
    if (!(await added.isVisible())) {
      if (await recheck.isVisible()) {
        await expect(page.getByText('本次确认：0 件已入库。')).toBeVisible()
        await recheck.click()
      } else await expect(changed).toBeVisible()
      await expect(review).toContainText(name)
      await expect(review).toContainText('鞋')
      await confirm.click()
    }
    await expect(added).toBeVisible()
    await expect(page.getByText('已入库 1 件。', { exact: true })).toBeVisible()
    await expect(page.getByRole('group', { name: '审核状态筛选' })).toHaveCount(0)
    await expect(page.getByText(name, { exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: '查看单品', exact: true })).toBeVisible()
    await page.getByRole('link', { name: '查看单品', exact: true }).click()
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
    const garmentId = page.url().split('/').at(-1)!
    try {
      if (source === 'photos') {
        await page.locator('button.detail-state').click()
        await page.getByRole('button', { name: '待洗', exact: true }).click()
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await expect(page.locator('.detail-state')).toHaveText('待洗')
        await expect(page.getByRole('link', { name: '围绕这件搭配' })).toHaveCount(0)
        const unwearable =
          '/wardrobe?' + new URLSearchParams({ availability: 'unavailable', q: name })
        await page.goto(unwearable)
        await expect(page.locator('.garment-card')).toHaveCount(1)
        await page.locator('.wardrobe-detail-link').click()
        await expect(page).toHaveURL('/wardrobe/' + garmentId)
        await page.getByRole('button', { name: '洗好了，恢复可穿' }).click()
        await expect(page.locator('.detail-state')).toHaveText('可穿')
        await expect(page.getByRole('link', { name: '围绕这件搭配' })).toBeVisible()
        await page.getByRole('link', { name: '返回衣橱' }).click()
        await expect(page).toHaveURL(unwearable)
        await expect(page.locator('.garment-card')).toHaveCount(0)
        await page.goto('/wardrobe/' + garmentId)
      }
      await page.locator('button.detail-state').click()
      await page.getByRole('button', { name: '暂不可用', exact: true }).click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(page.getByRole('status')).toHaveText('已设为暂不可用')
      await page.goto('/wardrobe')
      await page.getByLabel('搜索衣服').fill(name)
      await page.getByRole('button', { name: /^筛选/ }).click()
      await page.getByRole('button', { name: '暂不可用', exact: true }).click()
      await page.getByRole('button', { name: '查看结果', exact: true }).click()
      await expect(page.locator('.garment-card')).toHaveCount(1)
      await page.screenshot({
        path: `/private/tmp/wardrobe-p2-${source}-${testInfo.project.name}-wardrobe.png`,
        fullPage: true,
      })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      await page.locator('.garment-card').click()
      await page.getByRole('button', { name: '编辑单品信息' }).click()
      await page.getByRole('button', { name: '删除这件单品' }).click()
      await page.getByRole('button', { name: '确认删除单品' }).click()
      await expect(page).toHaveURL(
        (url) =>
          url.pathname === '/wardrobe' &&
          url.searchParams.get('q') === name &&
          url.searchParams.get('wear_state') === 'unavailable',
      )
      await expect(page.locator('.garment-card')).toHaveCount(0)
      expect(errors).toEqual([])
    } finally {
      const response = await request.get(`/api/v1/garments/${garmentId}`)
      if (response.ok()) {
        const { data } = await response.json()
        await request.delete(`/api/v1/garments/${garmentId}`, {
          headers: { 'If-Match': String(data.version) },
        })
      }
    }
  })
}
