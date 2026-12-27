import { CalendarDays, Check, CirclePause, Shirt, WashingMachine, Wrench } from 'lucide-react'
import { labels } from './lifecycle-api'
import { currentWear, type ItemEditor, type WearChange } from './use-item-editor'
import './status-fields.css'

const options = [
  ['available', '可穿', Shirt],
  ['washing', '待洗', WashingMachine],
  ['repair', '维修中', Wrench],
  ['unavailable', '暂不可用', CirclePause],
] as const

export function statusText(editor: ItemEditor) {
  const { base, draft } = editor.session!
  const state = draft.wear?.state ?? currentWear(base)
  return options.find(([key]) => key === (state === 'other' ? 'unavailable' : state))?.[1] ?? ''
}

export function StatusFields({
  editor,
  recording = false,
  onRecord,
}: {
  editor: ItemEditor
  recording?: boolean
  onRecord?: () => void
}) {
  const { base, draft, statusOnly, instant } = editor.session!
  const quick = statusOnly && !recording
  const current = currentWear(base)
  const selected = draft.wear?.state ?? current
  // 快捷保存完成前保持面板高度稳定。
  const reasonState = instant ? current : selected
  const finishing = current === 'repair' && selected !== 'repair'
  return (
    <div className="item-status-fields">
      <div className="wear-heading">
        <h3>穿着状态</h3>
        {instant && editor.op.sending && <small role="status">正在保存…</small>}
        {onRecord && !editor.dirty && !recording && current !== 'repair' && (
          <button type="button" className="wear-record" onClick={onRecord}>
            <CalendarDays size={15} aria-hidden="true" /> 补记
          </button>
        )}
        {recording && !draft.wear && <small>请选择要补记的状态</small>}
      </div>
      <div role="group" aria-label="穿着状态" className="item-decisions wear-options">
        {options.map(([key, label, Icon]) => {
          if (base.is_demo && (key === 'washing' || key === 'repair')) return null
          const checked = key === selected || (key === 'unavailable' && selected === 'other')
          return (
            <button
              key={key}
              type="button"
              aria-pressed={checked}
              onClick={() =>
                !checked &&
                editor.setWear(key === 'unavailable' && current === 'other' ? 'other' : key, quick)
              }
            >
              <span>
                <Icon size={17} aria-hidden="true" />
                {label}
                {checked && <Check size={15} className="option-check" aria-hidden="true" />}
              </span>
            </button>
          )
        })}
      </div>
      {selected === 'repair' && draft.wear && (
        <p className="muted item-field-note">保存后开始维修，暂停用于搭配。</p>
      )}
      {finishing && (
        <label>
          维修后状况
          <select
            aria-label="维修后状况"
            required
            value={draft.wear?.after_repair ?? ''}
            onChange={(e) =>
              editor.setRepairResult((e.target.value || undefined) as WearChange['after_repair'])
            }
          >
            <option value="">请选择</option>
            {(['good', 'worn', 'damaged'] as const).map((key) => (
              <option value={key} key={key}>
                {labels.condition[key]}
              </option>
            ))}
          </select>
        </label>
      )}
      {(reasonState === 'unavailable' || reasonState === 'other') && (
        <label>
          暂不可用原因
          <select
            aria-label="暂不可用原因"
            value={reasonState}
            onChange={(e) => editor.setWear(e.target.value === 'other' ? 'other' : 'unavailable')}
          >
            <option value="unavailable">未说明</option>
            <option value="other">其他</option>
          </select>
        </label>
      )}
    </div>
  )
}
