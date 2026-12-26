import { useRef, useState, type ReactNode } from 'react'
import { Download, Maximize2 } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Sheet, SheetFooter } from '../../components/ui/sheet'
import type { Garment } from './api'
import { GarmentImage } from './image'

export function DetailPhoto({
  item,
  name,
  busy,
  onSave,
  onClose,
  error,
}: {
  item: Garment
  name: string
  busy: boolean
  onSave: (variant: Garment['display_variant']) => void
  onClose: () => void
  error: ReactNode
}) {
  const [preview, setPreview] = useState<Garment['display_variant'] | null>(null)
  const coverFailed = useRef(false)
  const [retry, setRetry] = useState(0)
  const media = `/api/v1/media/${item.image_asset_id}?variant=`
  const variant = preview ?? item.display_variant
  return (
    <Sheet
      title="单品图片"
      open={preview !== null}
      onOpenChange={(open) => {
        if (busy) return
        setPreview(open ? item.display_variant : null)
        if (!open) onClose()
      }}
      trigger={
        <button
          className="detail-image-trigger"
          aria-label="放大查看图片"
          onErrorCapture={() => {
            coverFailed.current = true
          }}
        >
          <GarmentImage
            retry={false}
            key={item.image_url + retry}
            className="detail-image"
            src={item.image_url}
            alt={name}
          />
          <span className="detail-expand">
            <Maximize2 size={17} aria-hidden="true" />
          </span>
        </button>
      }
    >
      <GarmentImage
        key={variant}
        className="detail-zoom-image"
        src={media + variant}
        alt={name}
        onLoad={() => {
          if (coverFailed.current && variant === item.display_variant) {
            coverFailed.current = false
            setRetry((value) => value + 1)
          }
        }}
      />
      <div className="detail-image-controls" role="group" aria-label="预览图片">
        {item.has_cutout && (
          <>
            <button
              disabled={busy}
              aria-pressed={variant === 'original'}
              onClick={() => setPreview('original')}
            >
              原图
            </button>
            <button
              disabled={busy}
              aria-pressed={variant === 'cutout'}
              onClick={() => setPreview('cutout')}
            >
              去背景
            </button>
          </>
        )}
        <a className="detail-download" aria-label="下载原始文件" href={media + 'source'}>
          <Download size={17} aria-hidden="true" />
          下载原图
        </a>
      </div>
      {error}
      {variant !== item.display_variant && (
        <SheetFooter>
          <Button disabled={busy} onClick={() => onSave(variant)}>
            {busy ? '正在保存…' : '设为默认展示图'}
          </Button>
        </SheetFooter>
      )}
    </Sheet>
  )
}
