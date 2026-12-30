import type { ReactNode } from 'react'
import type { components } from '../../generated/api'
import './guidance.css'

type Guidance = components['schemas']['Guidance']

export function GuidanceLine({ value }: { value?: Guidance | null }) {
  if (!value?.summary && !value?.attention.length) return null
  return (
    <div className="guidance-line">
      {value.summary && <p>{value.summary}</p>}
      {!!value.attention.length && (
        <p className="guidance-attention">{[...new Set(value.attention)].join('')}</p>
      )}
    </div>
  )
}

export function MoreDetails({
  title,
  notes = [],
  children,
}: {
  title: string
  notes?: string[]
  children?: ReactNode
}) {
  const list = [...new Set(notes.filter((note) => note.trim()))]
  if (!list.length && !children) return null
  return (
    <details className="more-details">
      <summary>{title}</summary>
      <div>
        {children}
        {list.length > 0 && (
          <ul>
            {list.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </div>
    </details>
  )
}
