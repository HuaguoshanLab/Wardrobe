import { useId } from 'react'
import type { Requirements } from './api'
import './rotation-choice.css'

const options = [
  {
    mode: 'normal',
    label: '正常推荐',
    short: '正常推荐',
    detail: null,
  },
  {
    mode: 'avoid_recent',
    label: '尽量避开近期组合',
    short: '避开近期',
    detail: '参考近 7 天的实际记录；只换鞋包，不算主体组合变化。',
  },
  {
    mode: 'less_worn',
    label: '优先近期少穿',
    short: '优先少穿',
    detail: '参考近 30 天的记录天数；无记录不代表从未穿过。',
  },
] as const

export function RotationChoice({
  value,
  onChange,
}: {
  value: Requirements['rotation_mode']
  onChange: (mode: Requirements['rotation_mode']) => void
}) {
  const helpId = useId()
  const help = options.find((option) => option.mode === value)?.detail
  return (
    <fieldset className="rotation-choice" aria-describedby={help ? helpId : undefined}>
      <legend>穿搭轮换</legend>
      <div className="rotation-options">
        {options.map(({ mode, label, short }) => (
          <label key={mode} className="rotation-option">
            <input
              type="radio"
              name="rotation_mode"
              aria-label={label}
              value={mode}
              checked={value === mode}
              onChange={() => onChange(mode)}
            />
            {short}
          </label>
        ))}
      </div>
      {help && (
        <p id={helpId} aria-live="polite" aria-atomic="true">
          {help}
        </p>
      )}
    </fieldset>
  )
}
