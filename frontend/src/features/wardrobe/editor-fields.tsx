import { useQuery } from '@tanstack/react-query'
import { Button } from '../../components/ui/button'
import { getSubtypes, labels, today } from './lifecycle-api'
import { EditorGroup } from './editor-group'
import { LocationInput } from './locations/input'
import type { ItemEditor } from './use-item-editor'
import { StatusFields, statusText } from './status-fields'

type Props = { editor: ItemEditor }
export function EditorSubtype({ editor }: Props) {
  const { base, draft } = editor.session!
  const category = { ...base, ...draft.changes }.category
  const subtypes = useQuery({ queryKey: ['garment-subtypes'], queryFn: getSubtypes })
  const selected =
    draft.subtype_name !== undefined
      ? 'new'
      : (('subtype_id' in draft.details ? draft.details.subtype_id : base.subtype_id) ?? '')
  const rows =
    subtypes.data?.filter(
      (t) => t.category === category && (t.active || t.id === base.subtype_id),
    ) ?? []
  return (
    <div className="item-subtype">
      <label>
        子类
        <select
          aria-label="子类"
          disabled={!category}
          value={selected}
          onChange={(e) => editor.setSubtype(e.target.value)}
        >
          <option value="">未分类</option>
          {selected && selected !== 'new' && !rows.some((t) => t.id === selected) && (
            <option value={selected}>当前子类</option>
          )}
          {rows.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
              {!t.active ? '（已停用）' : ''}
            </option>
          ))}
          <option value="new">＋ 新增子类</option>
        </select>
      </label>
      {subtypes.isError && (
        <Button variant="outline" onClick={() => void subtypes.refetch()}>
          重试读取子类
        </Button>
      )}
    </div>
  )
}

export function NewSubtype({ editor }: Props) {
  const { base, draft } = editor.session!
  if (draft.subtype_name === undefined)
    return base.subtype_id && draft.changes.category && draft.details.subtype_id === null ? (
      <p className="muted item-field-note">品类已改，保存时将清除原子类。</p>
    ) : null
  return (
    <label>
      子类名称
      <input
        required
        maxLength={40}
        pattern=".*\S.*"
        value={draft.subtype_name}
        placeholder="保存单品时一起创建"
        onChange={(e) => editor.setRecord({ subtype_name: e.target.value })}
      />
    </label>
  )
}

export function EditorFields({ editor }: Props) {
  const { base, draft, locationFirst } = editor.session!
  const { setField } = editor
  const details = { ...base.lifecycle, ...draft.details }
  const owned = base.ownership === 'owned'
  const select = (key: 'condition' | 'fit' | 'source' | 'storage', label: string) => (
    <label>
      {label}
      <select
        aria-label={label}
        value={details[key] ?? ''}
        onChange={(e) => setField(key, e.target.value || null)}
      >
        {Object.entries(labels[key]).map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
  const summary = [
    details.condition !== 'unknown' && labels.condition[details.condition],
    details.fit !== 'unknown' && labels.fit[details.fit],
    details.location || (details.storage === 'stored' ? '换季收纳' : ''),
  ]
    .filter(Boolean)
    .join(' · ')
  const source = [
    details.source && labels.source[details.source],
    details.price !== null && '¥' + details.price,
    details.acquired_on,
    details.notes && '有备注',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <>
      {owned && (
        <EditorGroup title="单品状态" summary={statusText(editor)}>
          <StatusFields editor={editor} />
        </EditorGroup>
      )}
      {owned && (
        <EditorGroup title="状况与收纳" summary={summary} reveal={locationFirst}>
          <div className="item-editor-pair">
            {editor.repairTransition ? (
              <p className="muted item-field-note">衣物状况随维修结果更新</p>
            ) : (
              select('condition', '衣物状况')
            )}
            {select('fit', '合身情况')}
          </div>
          {select('storage', '存放状态')}
          <LocationInput
            label="收纳位置"
            value={details.location ?? ''}
            disabled={editor.busy}
            onChange={(v) => setField('location', v || null)}
          />
        </EditorGroup>
      )}
      <EditorGroup title="来源与备注" summary={source}>
        <div className="item-editor-pair">
          {select('source', '获得来源')}
          <label>
            购入金额（元）
            <input
              type="text"
              inputMode="decimal"
              maxLength={11}
              pattern="[0-9]{1,8}(\.[0-9]{1,2})?"
              title="最多 8 位整数、2 位小数"
              placeholder="选填"
              value={details.price ?? ''}
              onChange={(e) => setField('price', e.target.value || null)}
            />
          </label>
        </div>
        <label>
          获得日期
          <input
            type="date"
            max={base.lifecycle.exited_on ?? today()}
            value={details.acquired_on ?? ''}
            onChange={(e) => setField('acquired_on', e.target.value || null)}
          />
        </label>
        <label>
          单品备注
          <textarea
            rows={2}
            maxLength={2000}
            value={details.notes}
            onChange={(e) => setField('notes', e.target.value)}
          />
        </label>
      </EditorGroup>
      <RecordFields editor={editor} />
    </>
  )
}

export function RecordFields({ editor, reveal = false }: Props & { reveal?: boolean }) {
  const { draft } = editor.session!
  if (!editor.hasDetails && !editor.recordNeedsWear) return null
  return (
    <EditorGroup
      title="记录日期与说明"
      reveal={reveal}
      summary={draft.occurred_on === today() ? '今天' : draft.occurred_on}
    >
      <label>
        本次发生日期
        <input
          type="date"
          required
          max={today()}
          value={draft.occurred_on}
          onChange={(e) => editor.setRecord({ occurred_on: e.target.value })}
        />
      </label>
      <label>
        本次说明
        <textarea
          rows={2}
          maxLength={500}
          value={draft.reason}
          onChange={(e) => editor.setRecord({ reason: e.target.value })}
        />
      </label>
    </EditorGroup>
  )
}
