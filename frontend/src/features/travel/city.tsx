import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { useQuery } from '@tanstack/react-query'
import { MapPin, Search } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { getProvinces, searchCities, type City } from '../profile'

const manualCity = (name: string, adm1 = ''): City => ({
  name,
  adm1,
  adm2: '',
  id: null,
  source: 'manual',
  latitude: null,
  longitude: null,
})

export type CityLookup = { resolve: () => Promise<City | undefined> }
export function TravelCity({
  value,
  onChange,
  ref,
}: {
  value: City
  onChange: (city: City) => void
  ref: Ref<CityLookup>
}) {
  const [manual, setManual] = useState(value.source === 'manual' && !!value.adm1)
  const [matches, setMatches] = useState<City[]>([])
  const [issue, setIssue] = useState('')
  const [searching, setSearching] = useState(false)
  const serial = useRef(0)
  const provinces = useQuery({ queryKey: ['provinces'], queryFn: getProvinces, enabled: manual })
  function change(city: City, byHand = false) {
    ++serial.current
    setSearching(false)
    setIssue('')
    setMatches([])
    setManual(byHand)
    onChange(city)
  }
  useEffect(
    () => () => {
      ++serial.current
    },
    [],
  )
  useImperativeHandle(ref, () => ({
    resolve: async () => {
      if (value.adm1 && value.name.trim()) return { ...value, name: value.name.trim() }
      if (!manual && !matches.length) return search()
    },
  }))
  async function search() {
    const name = value.name.trim()
    if (!name || searching) return
    const request = ++serial.current
    setMatches([])
    setSearching(true)
    setIssue('')
    try {
      const cities = await searchCities(name)
      if (serial.current !== request) return
      if (cities.length === 1 && cities[0].name === name) {
        change(cities[0])
        return cities[0]
      } else if (cities.length) setMatches(cities)
      else {
        setManual(true)
        setIssue('没找到匹配城市，请补充省份。')
      }
    } catch {
      if (serial.current !== request) return
      setManual(true)
      setIssue('城市搜索暂不可用，请手动填写。')
    } finally {
      if (serial.current === request) setSearching(false)
    }
  }
  return (
    <div className="trip-destination">
      <div className="trip-label">
        <strong>目的地</strong>
        {value.source === 'qweather' ? (
          <button type="button" onClick={() => change(manualCity(''))}>
            更换城市
          </button>
        ) : (
          <button type="button" onClick={() => change(manualCity(value.name), !manual)}>
            {manual ? '搜索城市' : '手动填写目的地'}
          </button>
        )}
      </div>
      {value.source === 'qweather' ? (
        <div role="status" className="trip-city">
          <MapPin size={18} aria-hidden="true" />
          <strong>{value.name}</strong>
          <span>{value.adm1} · 自动预报</span>
        </div>
      ) : manual ? (
        <>
          {issue && <p role="status">{issue}</p>}
          <div className="travel-two">
            <label>
              省份
              <select
                value={value.adm1}
                onChange={(e) => change(manualCity(value.name, e.target.value), true)}
              >
                <option value="">请选择省份</option>
                {(provinces.data ?? (value.adm1 ? [value.adm1] : [])).map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <label>
              城市
              <input
                maxLength={80}
                value={value.name}
                placeholder="市或区县"
                onChange={(e) => change(manualCity(e.target.value, value.adm1), true)}
              />
            </label>
          </div>
          {provinces.error && (
            <Button type="button" onClick={() => void provinces.refetch()}>
              重试省份列表
            </Button>
          )}
        </>
      ) : (
        <>
          <div className="trip-search">
            <input
              aria-label="搜索预报城市"
              type="search"
              enterKeyHint="search"
              maxLength={80}
              value={value.name}
              placeholder="国内城市，如杭州"
              onChange={(e) => change(manualCity(e.target.value))}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                event.preventDefault()
                void search()
              }}
            />
            <Button
              type="button"
              variant="outline"
              aria-label="搜索城市"
              disabled={!value.name.trim() || searching}
              onClick={() => void search()}
            >
              <Search size={16} aria-hidden="true" />
              {searching ? '查找中' : '搜索'}
            </Button>
          </div>
          {matches.length > 0 && (
            <div className="trip-matches">
              {matches.map((city) => (
                <button type="button" key={city.id} onClick={() => change(city)}>
                  <strong>{city.name}</strong> {[city.adm1, city.adm2].filter(Boolean).join(' · ')}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
