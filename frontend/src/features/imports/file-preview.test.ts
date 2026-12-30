import { expect, it } from 'vitest'
import { fileSize, selectFiles } from './file-preview'

it('keeps valid selections and reports individual invalid files while appending and deduplicating', () => {
  const first = new File(['one'], 'one.png', { lastModified: 1 })
  const next = new File(['two'], 'two.heic', { lastModified: 2 })
  const result = selectFiles([first], [first, next, new File(['x'], 'bad.txt')], 'photos')
  expect(result.files).toEqual([first, next])
  expect(result.errors).toEqual(['one.png：已跳过重复文件', 'bad.txt：格式不支持'])
})
it('rejects per-file and count limits without clearing earlier photos', () => {
  const files = Array.from({ length: 20 }, (_, i) => new File(['x'], `${i}.jpg`))
  const large = new File(['x'], 'large.jpg')
  Object.defineProperty(large, 'size', { value: 21 * 1024 ** 2 })
  const result = selectFiles(files, [large, new File(['x'], 'extra.jpg')], 'photos')
  expect(result.files).toEqual(files)
  expect(result.errors).toEqual(['large.jpg：文件过大', 'extra.jpg：超过文件数量上限'])
})
it('checks the cumulative photo limit and Excel extension', () => {
  const files = Array.from({ length: 10 }, (_, i) => {
    const file = new File(['x'], `${i}.jpg`)
    Object.defineProperty(file, 'size', { value: 20 * 1024 ** 2 })
    return file
  })
  expect(selectFiles(files, [new File(['x'], 'extra.png')], 'photos').errors).toEqual([
    'extra.png：合计超过 200 MB',
  ])
  expect(selectFiles([], [new File(['x'], 'legacy.xls')], 'excel').files).toEqual([])
})

it('distinguishes tiny files from empty files in upload previews', () => {
  expect(fileSize(0)).toBe('0 B')
  expect(fileSize(512)).toBe('512 B')
  expect(fileSize(3140)).toBe('3.1 KB')
  expect(fileSize(1024 ** 2)).toBe('1.0 MB')
})

it('rejecting a replacement or cancelling selection keeps the selected Excel file', () => {
  const existing = new File(['a'], '衣橱.xlsx')
  expect(selectFiles([existing], [], 'excel').files).toEqual([existing])
  expect(selectFiles([existing], [new File(['b'], '错误.txt')], 'excel').files).toEqual([existing])
})
