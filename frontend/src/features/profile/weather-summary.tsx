import { useQuery, type QueryClient } from '@tanstack/react-query'
import { getWeather, type City } from './api'

export function WeatherSummary({ city }: { city: City | null }) {
  const query = useQuery({
    queryKey: ['weather', city?.id],
    queryFn: () => getWeather(city!.id!),
    enabled: !!city?.id,
    retry: false,
    staleTime: 60000,
    refetchInterval: 60000,
  })
  const reading = validCurrent(query.data, city?.id)
  if (!city?.id) return <span>{city?.name || '未设城市'} · 请填天气</span>
  if (query.isPending) return <span>{city.name} · 正在查询</span>
  if (!reading || query.isError) return <span>{city.name} · 请核对天气</span>
  return (
    <span>
      {city.name} · {reading.temperature_c !== null && Math.round(reading.temperature_c) + '℃ · '}
      {reading.condition}
    </span>
  )
}

type Weather = Awaited<ReturnType<typeof getWeather>>

// Daily forecast failures do not invalidate a fresh observation for today's outfit.
export function validCurrent(data: Weather | undefined, cityId: string | null | undefined) {
  const reading = data?.current
  if (!cityId || !reading || reading.city.id !== cityId || reading.stale) return null
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date())
  return reading.valid_for === day && Date.parse(reading.expires_at) > Date.now() ? reading : null
}

export function cachedCurrent(client: QueryClient, city: City | null) {
  const query = client.getQueryState<Weather>(['weather', city?.id])
  return query?.status === 'success' && validCurrent(query.data, city?.id)
}
