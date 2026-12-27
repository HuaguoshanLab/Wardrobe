import type { ReactNode } from 'react'
import '../../components/ui/header-tools.css'
import './tools.css'

export function WardrobeHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="wardrobe-header library-heading">
      <h1>{title}</h1>
      {children && <div className="library-actions">{children}</div>}
    </header>
  )
}
