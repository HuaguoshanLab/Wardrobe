import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

export function EditorGroup({
  title,
  summary,
  children,
  reveal = false,
}: {
  title: string
  summary?: string
  children: ReactNode
  reveal?: boolean
}) {
  const ref = useRef<HTMLDetailsElement>(null)
  useLayoutEffect(() => {
    if (!reveal || !ref.current) return
    const el = ref.current
    el.open = true
    const frame = requestAnimationFrame(() => {
      // A fast tap may have already placed the cursor in the newly revealed fields.
      if (!el.open || el.contains(el.ownerDocument.activeElement)) return
      el.scrollIntoView?.({ block: 'start' })
      el.querySelector('summary')?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [reveal])
  return (
    <details
      className="editor-group"
      ref={ref}
      onToggle={(e) => {
        const el = e.currentTarget
        if (!el.open) return
        const body = el.closest('.sheet-body')
        if (body && el.getBoundingClientRect().bottom > body.getBoundingClientRect().bottom)
          el.scrollIntoView?.({ block: 'start' })
      }}
    >
      <summary aria-label={title}>
        <span>{title}</span>
        <small>{summary}</small>
        <ChevronDown size={17} aria-hidden="true" />
      </summary>
      <div className="editor-group-body">{children}</div>
    </details>
  )
}
