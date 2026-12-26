import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { EditorGroup } from './editor-group'

function openRecord() {
  render(
    <EditorGroup title="记录日期与说明" summary="今天" reveal>
      <textarea aria-label="本次说明" />
    </EditorGroup>,
  )
}

it('展开补记后将焦点移到组标题', async () => {
  openRecord()
  await new Promise(requestAnimationFrame)
  expect(screen.getByText('记录日期与说明').closest('summary')).toHaveFocus()
})

it('展开补记时已经点进说明框，下一帧不抢回焦点', async () => {
  openRecord()
  const note = screen.getByLabelText('本次说明')
  note.focus()
  await new Promise(requestAnimationFrame)
  expect(note).toHaveFocus()
})
