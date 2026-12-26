import { Link, useNavigate } from 'react-router'
import type { ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import './page-header.css'

export function PageHeader({
  title,
  backTo,
  backLabel,
  backState,
  backInHistory,
  children,
}: {
  title: string
  backTo: string
  backLabel: string
  backState?: unknown
  backInHistory?: boolean
  children?: ReactNode
}) {
  const navigate = useNavigate()
  return (
    <header className="subpage-header">
      <Link
        to={backTo}
        state={backState}
        aria-label={backLabel}
        onClick={(event) => {
          // Only opt in for a known in-app parent. Deep links still have a real href.
          if (
            !backInHistory ||
            !history.state?.idx ||
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.altKey ||
            event.shiftKey
          )
            return
          event.preventDefault()
          void navigate(-1)
        }}
      >
        <ArrowLeft size={20} aria-hidden="true" />
      </Link>
      <h1>{title}</h1>
      {children}
    </header>
  )
}
