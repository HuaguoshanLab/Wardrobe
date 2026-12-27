import { useEffect, useState } from 'react'
import { CheckCircle2 } from 'lucide-react'

export function WardrobeToast({ children }: { children: string }) {
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), 2500)
    return () => window.clearTimeout(timer)
  }, [])
  return visible ? (
    <p role="status" className="detail-saved">
      <CheckCircle2 size={17} aria-hidden="true" />
      {children}
    </p>
  ) : null
}
