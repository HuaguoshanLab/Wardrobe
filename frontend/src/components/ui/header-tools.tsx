import { Popover } from '@base-ui/react/popover'
import { Ellipsis } from 'lucide-react'
import type { ReactNode } from 'react'
import './header-tools.css'

export function HeaderTools({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Popover.Root>
      <Popover.Trigger className="header-tools-trigger" aria-label={label} title={label}>
        <Ellipsis size={22} aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="end" sideOffset={6} className="header-tools-position">
          <Popover.Popup className="header-tools-popup" aria-label={label}>
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
