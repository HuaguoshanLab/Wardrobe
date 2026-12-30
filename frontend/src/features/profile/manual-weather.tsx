import { Cloud, CloudRain, CloudSnow, CloudSun, Sun } from 'lucide-react'
import { useId, type Ref } from 'react'

const options = [
  ['晴天', Sun],
  ['多云', CloudSun],
  ['阴天', Cloud],
  ['小雨', CloudRain],
  ['小雪', CloudSnow],
] as const

export type WeatherField = 'temperature' | 'condition'

export function manualSummary(temperature: string, condition: string) {
  const description = condition.trim()
  if (!temperature && !description) return '请填温度和天气'
  if (!temperature) return `待填温度 · ${description}`
  if (!description) return `${temperature}℃ · 待选天气`
  return `${temperature}℃ · ${description}`
}

export function ManualWeatherFields({
  temperature,
  condition,
  temperatureRef,
  conditionRef,
  error,
  onChange,
}: {
  temperature: string
  condition: string
  temperatureRef: Ref<HTMLInputElement>
  conditionRef: Ref<HTMLInputElement>
  error: WeatherField | null
  onChange: (field: WeatherField, value: string) => void
}) {
  const errorId = useId()
  return (
    <div className="manual-weather">
      <div className="manual-weather-fields">
        <label>
          温度（℃）
          <input
            aria-label="手动温度（℃）"
            ref={temperatureRef}
            type="number"
            step="any"
            min="-90"
            max="60"
            required
            placeholder="如 15"
            aria-invalid={error === 'temperature'}
            aria-describedby={error === 'temperature' ? errorId : undefined}
            value={temperature}
            onChange={(e) => onChange('temperature', e.target.value)}
          />
        </label>
        <label>
          天气现象
          <input
            ref={conditionRef}
            required
            maxLength={80}
            placeholder="点选或输入"
            aria-invalid={error === 'condition'}
            aria-describedby={error === 'condition' ? errorId : undefined}
            value={condition}
            onChange={(e) => onChange('condition', e.target.value)}
          />
        </label>
        {error && (
          <p id={errorId} role="alert" className="error" data-field={error}>
            {error === 'temperature' ? '请输入 -90 至 60℃ 的温度' : '请选择或填写天气现象'}
          </p>
        )}
      </div>
      <div className="weather-presets" role="group" aria-label="常见天气">
        {options.map(([name, Icon]) => (
          <button
            key={name}
            type="button"
            aria-pressed={condition.trim() === name}
            onClick={() => onChange('condition', condition.trim() === name ? '' : name)}
          >
            <Icon size={18} aria-hidden="true" />
            {name}
          </button>
        ))}
      </div>
    </div>
  )
}
