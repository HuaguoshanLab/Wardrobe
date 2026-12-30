import { Check, type LucideIcon } from 'lucide-react'

import { colors } from '../../components/ui/color-swatches'

export function Choices({
  label,
  options,
  value,
  onChange,
  swatches = false,
  icons,
  hint,
}: {
  swatches?: boolean
  icons?: Record<string, LucideIcon>
  hint?: string
  label: string
  options: Record<string, string>
  value: string[]
  onChange: (value: string[]) => void
}) {
  return (
    <fieldset className="choice-field">
      <legend>
        {label}
        {hint && <span className="choice-hint">{hint}</span>}
      </legend>
      <div className="choice-list">
        {Object.entries(options).map(([code, name]) => {
          const checked = value.includes(code)
          const Icon = icons && checked ? Check : icons?.[code]
          return (
            <label key={code}>
              <input
                type="checkbox"
                checked={checked}
                onChange={(event) =>
                  onChange(
                    event.target.checked ? [...value, code] : value.filter((item) => item !== code),
                  )
                }
              />
              {Icon && <Icon size={17} strokeWidth={checked ? 2.5 : 1.75} aria-hidden="true" />}
              {swatches && colors[code] && (
                <span
                  aria-hidden="true"
                  className="preference-swatch"
                  style={{ background: colors[code] }}
                />
              )}
              {name}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
