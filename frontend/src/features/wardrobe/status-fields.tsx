import { CalendarDays, Check, CirclePause, Shirt, WashingMachine, Wrench } from 'lucide-react'
import { EditorGroup } from './editor-group'
import { labels } from './lifecycle-api'
import {
  currentWear,
  manualChoice,
  needsReason,
  type ItemEditor,
  type WearChange,
} from './use-item-editor'
import './status-fields.css'

const choices = {
  undecided: '未决定',
  observe: '继续观察',
  keep: '继续保留',
  pending: '待处理',
} as const

const options = [
  ['available', '可穿', Shirt],
  ['washing', '待洗', WashingMachine],
  ['repair', '维修中', Wrench],
  ['unavailable', '暂不可用', CirclePause],
] as const

export function statusText(editor: ItemEditor) {
  const { base, draft } = editor.session!
  const state = draft.wear?.state ?? currentWear(base)
  const choice = draft.decision ?? manualChoice(base, draft.wear)
  return [
    options.find(([key]) => key === (state === 'other' ? 'unavailable' : state))?.[1],
    choice.state !== 'undecided' && choices[choice.state],
  ]
    .filter(Boolean)
    .join(' · ')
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
  const here = manualChoice(base, draft.wear)
  const choice = draft.decision ?? here
  const quick = statusOnly && !recording
  const reasonChoice = instant && draft.decision ? here : choice
  const decisionRequired = needsReason(reasonChoice.state)
  const selectChoice = (state: keyof typeof choices, target: HTMLElement) => {
    if (state === choice.state) return
    editor.setChoice({ state }, quick)
    if (needsReason(state) || (state === 'observe' && (!quick || draft.wear))) {
      const group = target.closest('.item-status-fields')
      requestAnimationFrame(() =>
        group?.querySelector('textarea')?.scrollIntoView?.({ block: 'nearest' }),
      )
    }
  }
  const current = currentWear(base)
  const selected = draft.wear?.state ?? current
  // Keep the panel height stable until the quick change closes it.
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
      {selected === 'washing' && draft.wear && !instant && (
        <p className="muted item-field-note">保存后加入洗衣清单。</p>
      )}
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
      {!base.is_demo && (
        <EditorGroup title="整理意向" summary={choices[choice.state]}>
          <div
            className="item-decisions intent-options"
            role={statusOnly ? 'group' : 'radiogroup'}
            aria-label="整理意向"
          >
            {(Object.keys(choices) as (keyof typeof choices)[]).map((state) => {
              const label =
                state === 'undecided' && here.state !== 'undecided' ? '撤销决定' : choices[state]
              const selected = state === choice.state
              return statusOnly ? (
                <button
                  key={state}
                  type="button"
                  aria-pressed={selected}
                  onClick={(e) => selectChoice(state, e.currentTarget)}
                >
                  <span>{label}</span>
                </button>
              ) : (
                <label key={state}>
                  <input
                    type="radio"
                    name="item-decision"
                    checked={selected}
                    value={state}
                    onChange={(e) => selectChoice(state, e.currentTarget)}
                  />
                  <span>{label}</span>
                </label>
              )
            })}
          </div>
          {!draft.decision && base.manual_decision && draft.wear?.state === 'repair' && (
            <p className="muted item-field-note">原意向随维修暂停，完成后转为观察。</p>
          )}
          {!draft.decision && finishing && base.manual_decision?.state === 'repair' && (
            <p className="muted item-field-note">维修完成后默认继续观察，可改选。</p>
          )}
          {base.lifecycle.decision !== 'undecided' &&
            (!base.manual_decision || base.manual_decision.state === 'undecided') && (
              <p className="muted item-field-note">
                已有「{labels.decision[base.lifecycle.decision]}」记录，其他整理原因单独保留。
              </p>
            )}
          {reasonChoice.state !== 'undecided' && (
            <label>
              决定原因
              <textarea
                rows={2}
                maxLength={500}
                required={decisionRequired}
                aria-label="决定原因"
                value={reasonChoice.note}
                placeholder={decisionRequired ? '请写下原因' : '选填'}
                ref={(el) => {
                  el?.setCustomValidity(
                    decisionRequired && !reasonChoice.note.trim() ? '请写下原因' : '',
                  )
                }}
                onChange={(e) => editor.setChoice({ note: e.target.value })}
              />
            </label>
          )}
          {reasonChoice.state === 'pending' && (
            <p className="muted item-field-note">仍在衣橱中，退出需另外确认。</p>
          )}
        </EditorGroup>
      )}
    </div>
  )
}
