import { useEffect, useState } from 'react'

const calendar = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' })
const localDay = () => calendar.format(new Date())

export function useLocalDay() {
  const [date, setDate] = useState(localDay)
  useEffect(() => {
    const refresh = () => setDate(localDay())
    const timer = window.setInterval(refresh, 30000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  return date
}
