import { Button } from '../../../components/ui/button'
import { SheetFooter } from '../../../components/ui/sheet'
import { fieldsSchema, type Fields, type Template } from './api'
import { FieldsPreview, invalidFields, type Tag, type Vocabulary } from './fields'

export function TemplateDetail({
  template,
  current,
  taxonomy,
  tags,
  context,
  busy,
  deleting,
  hasDraft,
  onApply,
  onEdit,
  onDelete,
  onCancelDelete,
  onConfirmDelete,
  onBack,
}: {
  template: Template
  current: Fields
  taxonomy: Vocabulary
  tags: Tag[]
  context: string
  busy: boolean
  deleting: boolean
  hasDraft: boolean
  onApply: () => void
  onEdit: () => void
  onDelete: () => void
  onCancelDelete: () => void
  onConfirmDelete: () => void
  onBack: () => void
}) {
  const fields = fieldsSchema.safeParse(template.conditions)
  const invalid =
    template.issues.length > 0 || !fields.success || invalidFields(fields.data, taxonomy, tags)
  return (
    <div className="template-detail">
      <Button variant="outline" className="template-quiet" disabled={busy} onClick={onBack}>
        返回模板列表
      </Button>
      <header className="template-view-heading">
        <p className="template-eyebrow">{deleting ? '删除确认' : '选用前核对'}</p>
        <h3 tabIndex={-1} data-template-heading>
          {template.name}
        </h3>
      </header>
      {template.issues.map((issue) => (
        <p role="alert" className="notice" key={issue}>
          {issue}
        </p>
      ))}
      {deleting ? (
        <div className="template-warning">
          <strong>确认删除这个模板？</strong>
          <p>历史搭配、已填条件和草稿都会保留。</p>
        </div>
      ) : (
        <>
          <section className="template-context">
            <h4>本次安排保持</h4>
            <p>{context}不变。</p>
          </section>
          <p className="form-hint">以下条件会覆盖当前草稿，空白项也会覆盖。</p>
        </>
      )}
      {fields.success ? (
        <FieldsPreview value={fields.data} taxonomy={taxonomy} tags={tags} />
      ) : (
        <p role="alert">模板字段不受支持，请编辑修正。</p>
      )}
      {!deleting && (
        <>
          <details className="template-comparison">
            <summary>查看将被替换的当前条件</summary>
            <FieldsPreview value={current} taxonomy={taxonomy} tags={tags} />
          </details>
          {hasDraft && <p className="form-hint">请先返回列表处理已有草稿。</p>}
          <div className="template-management action-grid">
            <Button variant="outline" disabled={busy || hasDraft} onClick={onEdit}>
              编辑模板
            </Button>
            <Button variant="outline" className="template-quiet" disabled={busy} onClick={onDelete}>
              删除模板
            </Button>
          </div>
        </>
      )}
      <SheetFooter>
        <div className="template-actions">
          {!deleting && invalid && <p className="form-hint">请先修正模板中的失效条件。</p>}
          <div className="template-action-buttons action-grid">
            {deleting && (
              <Button variant="outline" disabled={busy} onClick={onCancelDelete}>
                取消删除
              </Button>
            )}
            <Button
              disabled={busy || (!deleting && !!invalid)}
              onClick={deleting ? onConfirmDelete : onApply}
            >
              {busy ? '正在处理…' : deleting ? '确认删除模板' : '确认替换当前条件'}
            </Button>
          </div>
        </div>
      </SheetFooter>
    </div>
  )
}
