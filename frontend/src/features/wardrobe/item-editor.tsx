import { useEffect, useRef, useId, useState, type ReactNode } from 'react'
import { Button } from '../../components/ui/button'
import { EditorFields, EditorSubtype, NewSubtype, RecordFields } from './editor-fields'
import { Archive } from 'lucide-react'
import { SheetFooter } from '../../components/ui/sheet'
import { StatusFields } from './status-fields'
import { GarmentImage } from './image'
import { GarmentEditor, validateEditor } from './garment-editor'
import type { ItemEditor } from './use-item-editor'
import './item-editor.css'

export function ItemEditorFeedback({ editor }: { editor: ItemEditor }) {
  const { op, reading, issue, rejected } = editor
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (op.error || issue) ref.current?.focus()
  }, [op.error, issue])
  if (op.sending) return null
  if (reading) return <p role="status">正在读取…</p>
  if (!op.pending && !op.error && !issue) return null
  return (
    <div className="detail-save-error" tabIndex={-1} ref={ref}>
      <p role="alert">{issue || op.error?.message || '上次修改的保存结果尚未确认。'}</p>
      <div className="actions">
        {!rejected && op.pending && <Button onClick={op.resend}>重发同一操作</Button>}
        <Button variant="outline" onClick={() => void editor.refresh()}>
          {editor.session ? '保留修改并读取最新版本' : '放弃待发操作并刷新'}
        </Button>
      </div>
    </div>
  )
}

export function ItemEditorForm({
  editor,
  onCancel,
  children,
}: {
  editor: ItemEditor
  onCancel: () => void
  children: ReactNode
}) {
  if (!editor.session) return null
  const { base, draft } = editor.session
  return (
    <>
      <ItemEditorFeedback editor={editor} />
      <GarmentEditor
        initial={base}
        changes={draft.changes}
        onChange={editor.setAttributes}
        busy={editor.busy}
        onSave={editor.submit}
        onCancel={onCancel}
        compact={{
          dirty: editor.dirty,
          pending: !!editor.op.pending && !editor.op.sending && !editor.reading,
          subtype: <EditorSubtype editor={editor} />,
          newSubtype: <NewSubtype editor={editor} />,
        }}
      >
        <EditorFields editor={editor} />
      </GarmentEditor>
      {children}
    </>
  )
}

export function ItemStatusForm({
  editor,
  onCancel,
  onRetire,
}: {
  editor: ItemEditor
  onCancel: () => void
  onRetire: () => void
}) {
  const formId = useId()
  const [validation, setValidation] = useState('')
  const [addingRecord, setAddingRecord] = useState(false)
  if (!editor.session) return null
  const { base, draft } = editor.session
  const pending = !!editor.op.pending && !editor.op.sending && !editor.reading
  const repairing = editor.repairTransition && draft.wear?.state === 'repair'
  const recording = addingRecord || editor.recordNeedsWear
  const canSave = editor.dirty && !editor.busy && (!recording || !!draft.wear)
  const confirm = recording || (editor.dirty && !editor.session.instant)
  return (
    <div className="detail-editor status-editor">
      <ItemEditorFeedback editor={editor} />
      <div className="status-item">
        <GarmentImage src={base.image_url} alt="" retry={false} />
        <strong>{base.name || '未命名单品'}</strong>
      </div>
      <form
        className="garment-editor"
        id={formId}
        noValidate
        onInput={() => setValidation('')}
        onSubmit={(event) => {
          event.preventDefault()
          if (canSave && validateEditor(event.currentTarget, setValidation)) editor.submit()
        }}
      >
        <fieldset className="editor-fields" disabled={editor.busy}>
          <StatusFields
            editor={editor}
            recording={recording}
            onRecord={() => setAddingRecord(true)}
          />
          {confirm && <RecordFields editor={editor} reveal={recording} />}
        </fieldset>
        {!base.is_demo && !confirm && (
          <button
            className="status-retire"
            type="button"
            disabled={editor.busy || editor.dirty}
            onClick={onRetire}
          >
            <Archive size={16} aria-hidden="true" />
            退出衣橱
          </button>
        )}
        {confirm && (
          <SheetFooter>
            {validation && (
              <small role="alert" className="error">
                {validation}
              </small>
            )}
            <div className="editor-save-bar action-grid">
              <Button variant="outline" disabled={editor.busy && !pending} onClick={onCancel}>
                取消
              </Button>
              <Button type="submit" form={formId} disabled={!canSave}>
                {pending
                  ? '等待确认'
                  : editor.busy
                    ? '正在保存…'
                    : editor.repairTransition
                      ? repairing
                        ? '确认开始维修'
                        : '确认完成维修'
                      : '保存状态'}
              </Button>
            </div>
          </SheetFooter>
        )}
      </form>
    </div>
  )
}
