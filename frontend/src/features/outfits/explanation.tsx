import { OutfitNotes, OutfitSummary } from './notes'
import type { Revision } from './api'

export function OutfitExplanation({ revision }: { revision: Revision }) {
  const weather = revision.weather_snapshot
  const source =
    weather.source === 'manual' ? '手动填写' : weather.source === 'qweather' ? '和风天气' : ''
  return (
    <div className="outfit-explanation">
      <OutfitSummary revision={revision} />
      <OutfitNotes revision={revision} />
      <section>
        <h3>生成时天气</h3>
        <p>
          {formatTemperature(weather.temperature_c)} · {String(weather.condition ?? '天气未知')}
        </p>
        <small className="muted">
          {source && source + ' · '}
          {new Date(revision.created_at).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' })}
        </small>
      </section>
    </div>
  )
}
export function formatTemperature(value: unknown) {
  return typeof value === 'number' ? `${Math.round(value)}℃` : '温度未知'
}
