import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import {
  ChartColumn,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Layers,
  LayoutGrid,
  ListChecks,
  Plus,
  Shirt,
  SquareCheckBig,
  WashingMachine,
} from 'lucide-react'
import { Sheet } from '../../components/ui/sheet'
import { waitForSheetCleanup } from '../../components/ui/sheet-history'
import { Tags } from './tags'
import './tools.css'

const more = [
  ['usage', '穿着统计', '看哪些常穿，哪些没有穿着记录', ChartColumn],
  ['inventory', '四季盘点', '按季节对照已有件数和目标', ClipboardList],
  ['organization', '补充与处理', '计划添置、保留或处理衣服', ListChecks],
  ['seasonal', '换季整理', '分批收好或取出换季衣服', Layers],
] as const

export function WardrobeTools({
  returnTo,
  showImport,
  onSelect,
  selectedCount,
}: {
  returnTo: string
  showImport: boolean
  onSelect: () => void
  selectedCount: number
}) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const next = useRef<(() => void) | null>(null)
  // A sheet owns a same-URL history entry. Remove it before leaving this page.
  useEffect(() => {
    if (open || !next.current) return
    const action = next.current
    next.current = null
    void waitForSheetCleanup().then(action)
  }, [open])

  function closeThen(action: () => void) {
    next.current = action
    setOpen(false)
  }
  function link(path: string) {
    return {
      to: path,
      onClick: (event: MouseEvent<HTMLAnchorElement>) => {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.button !== 0)
          return
        event.preventDefault()
        closeThen(
          () =>
            void navigate(path, { state: { manualReturn: returnTo, wardrobeReturn: returnTo } }),
        )
      },
    }
  }
  return (
    <Sheet
      title="衣橱工具"
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button className="wardrobe-tool-trigger" aria-label="更多衣橱工具">
          <LayoutGrid size={17} aria-hidden="true" />
          工具
        </button>
      }
    >
      <div className="wardrobe-toolbox">
        {showImport ? (
          <Link className="wardrobe-pick-start" {...link('/imports')}>
            <Plus size={23} aria-hidden="true" />
            <span>
              <strong>录入第一件衣服</strong>
              <small>添加自己的衣服后就能多选和搭配</small>
            </span>
            <ChevronRight size={19} aria-hidden="true" />
          </Link>
        ) : (
          <button className="wardrobe-pick-start" onClick={() => closeThen(onSelect)}>
            <SquareCheckBig size={23} aria-hidden="true" />
            <span>
              <strong>{selectedCount ? `继续多选（已选 ${selectedCount} 件）` : '多选衣服'}</strong>
              <small>一起搭配、洗衣、改标签或换位置</small>
            </span>
            <ChevronRight size={19} aria-hidden="true" />
          </button>
        )}
        <div className="wardrobe-shortcuts">
          <Link {...link('/collections/manual')}>
            <Shirt aria-hidden="true" />
            手动搭配
          </Link>
          <Link {...link('/wardrobe/care')}>
            <WashingMachine aria-hidden="true" />
            洗衣清单
          </Link>
          <Tags />
        </div>
        <details
          className="wardrobe-more-tools"
          onToggle={({ currentTarget }) => {
            if (currentTarget.open) currentTarget.scrollIntoView({ block: 'nearest' })
          }}
        >
          <summary>
            <span>
              <strong>整理与统计</strong>
              <small>穿着频率、四季盘点、添置与换季</small>
            </span>
            <ChevronDown size={19} aria-hidden="true" />
          </summary>
          {more.map(([path, title, description, Icon]) => (
            <Link {...link('/wardrobe/' + path)} key={path} aria-label={title}>
              <Icon size={20} aria-hidden="true" />
              <span>
                <strong>{title}</strong>
                <small>{description}</small>
              </span>
              <ChevronRight size={17} aria-hidden="true" />
            </Link>
          ))}
        </details>
      </div>
    </Sheet>
  )
}
