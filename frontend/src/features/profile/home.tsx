import { CalendarDays } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { useOutfits, OutfitLookbook } from '../outfits'
import { useLocalDay } from './use-local-day'

const day = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  month: 'long',
  day: 'numeric',
  weekday: 'short',
})

export function HomePage() {
  const date = useLocalDay()
  const label = day.format(new Date(date))
  const { sessionId } = useParams()
  const outfits = useOutfits(sessionId)
  const prepare = sessionId ? `/outfits/${sessionId}/prepare` : '/outfits/prepare'
  return (
    <div className="today-page">
      <header className="today-heading">
        <h1>今日穿搭</h1>
        <Link
          to={`/collections?view=calendar&month=${date.slice(0, 7)}&date=${date}`}
          aria-label={`${label}，查看穿着日历`}
        >
          <CalendarDays size={17} aria-hidden="true" />
          {label.replace('周', ' · 周')}
        </Link>
      </header>
      <OutfitLookbook controller={outfits} preparePath={prepare} />
    </div>
  )
}
