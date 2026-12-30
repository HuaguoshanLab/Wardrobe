import { useEffect, useState } from 'react'

// Only for local wardrobe searches. External city lookups remain explicit.
export function usePickerSearch() {
  const [text, setText] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => {
    if (!text.trim()) {
      setSearch('')
      return
    }
    const timer = setTimeout(() => setSearch(text.trim()), 300)
    return () => clearTimeout(timer)
  }, [text])
  return { text, setText, search, submit: () => setSearch(text.trim()) }
}
