import { ChevronDown, ChevronRight, MapPin, RefreshCw } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation } from 'react-router'
import { Button } from '../../components/ui/button'
import { validCurrent } from './weather-summary'
import { getWeather, type City } from './api'

const temperature = (value: number | null) =>
  value === null
    ? '未知'
    : new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 }).format(value)

export function WeatherPanel({
  city,
  draftKey,
  manual,
  onSourceChange,
}: {
  city: City | null
  draftKey: string
  manual: boolean
  onSourceChange: (manual: boolean) => void
}) {
  const location = useLocation()
  return (
    <section className="weather-panel">
      <div className="weather-toolbar">
        <Link
          to={`/settings/location?returnTo=${encodeURIComponent(location.pathname + location.search)}`}
          state={{ conditionsDraftKey: draftKey, conditionsDraftCity: city }}
          className="weather-city"
          aria-label={city ? `更换城市，当前${city.name}` : undefined}
        >
          <MapPin size={16} aria-hidden="true" />
          {city ? <h2>{city.name}</h2> : '选择城市'}
          <ChevronRight size={15} aria-hidden="true" />
        </Link>
        <div className="weather-source-picker">
          <select
            aria-label="天气来源"
            value={manual ? 'manual' : 'qweather'}
            onChange={(e) => onSourceChange(e.target.value === 'manual')}
          >
            <option value="qweather">自动获取</option>
            <option value="manual">手动填写</option>
          </select>
          <ChevronDown size={16} aria-hidden="true" />
        </div>
      </div>
      {!manual &&
        (city?.id ? (
          <WeatherReadings cityId={city.id} />
        ) : (
          <div className="weather-fallback">
            <span>{city ? '手填城市无法自动获取天气' : '未选城市，可直接填写天气'}</span>
            <button type="button" onClick={() => onSourceChange(true)}>
              手动填写
            </button>
          </div>
        ))}
    </section>
  )
}

function WeatherReadings({ cityId }: { cityId: string }) {
  const query = useQuery({
    queryKey: ['weather', cityId],
    queryFn: () => getWeather(cityId),
    retry: false,
    staleTime: 60000,
    refetchInterval: 60000,
  })
  return (
    <>
      {query.isFetching && <p role="status">正在查询天气…</p>}
      {query.error && (
        <p className="error" role="alert">
          {query.error.message}
        </p>
      )}
      {!!query.data?.errors.length && !validCurrent(query.data, cityId) && (
        <p className="error" role="alert">
          天气信息不全，请手动填写。过期数据仅供参考。
        </p>
      )}
      <div className="weather-readings">
        {[query.data?.current, query.data?.daily].map(
          (reading) =>
            reading && (
              <article key={reading.kind} className="weather-reading">
                <strong>
                  {reading.kind === 'current' ? '当前实况' : '今日预报'} · {reading.condition}
                </strong>
                {reading.kind === 'current' && reading.temperature_c !== null && (
                  <p className="weather-temperature">{temperature(reading.temperature_c)}℃</p>
                )}
                {reading.kind !== 'current' &&
                  reading.minimum_c !== null &&
                  reading.maximum_c !== null && (
                    <p className="weather-temperature">
                      {temperature(reading.minimum_c)}–{temperature(reading.maximum_c)}℃
                    </p>
                  )}
                {reading.feels_like_c !== null && (
                  <p className="weather-feels">体感 {temperature(reading.feels_like_c)}℃</p>
                )}
                {reading.stale ||
                Date.parse(reading.expires_at) <= Date.now() ||
                reading.valid_for !==
                  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(
                    new Date(),
                  ) ? (
                  <p className="error">已过期，仅供参考</p>
                ) : null}
                <details className="weather-source">
                  <summary>来源与更新时间</summary>
                  <small>
                    和风天气 · 适用日期 {reading.valid_for} · 获取于{' '}
                    {new Date(reading.fetched_at).toLocaleString('zh-CN', {
                      timeZone: 'Asia/Shanghai',
                    })}
                    （北京时间）
                  </small>
                  <p className="muted">
                    {reading.observed_at ? `观测时间 ${reading.observed_at}` : '观测时间未知。'}
                  </p>
                  <a href="https://www.qweather.com/" target="_blank" rel="noreferrer">
                    和风天气
                  </a>
                  {reading.attribution.map((text) => (
                    <p className="weather-attribution" key={text}>
                      {text}
                    </p>
                  ))}
                </details>
              </article>
            ),
        )}
      </div>
      <div className="weather-actions">
        {query.data && <p className="weather-credit">和风天气 · 今日实况与预报</p>}
        <Button
          type="button"
          variant="outline"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw size={15} aria-hidden="true" />
          {query.error || query.data?.errors.length ? '重试天气' : '刷新天气'}
        </Button>
      </div>
    </>
  )
}
