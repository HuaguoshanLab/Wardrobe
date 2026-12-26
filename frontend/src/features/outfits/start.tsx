import { ArrowRight, Plus, Shirt, Sparkles } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import { GarmentImage, useWearablePreview } from '../wardrobe'
import type { OutfitController } from './use-outfits'
import './start.css'

export function OutfitStart({
  preparePath,
  controller,
}: {
  preparePath: string
  controller: OutfitController
}) {
  const { pathname } = useLocation()
  const waiting = controller.active || controller.submitting
  const locked = !!controller.session?.locked_garment_ids.length
  const garments = useWearablePreview(
    !waiting && !controller.pending && !controller.error && !locked,
  )
  const items = garments.isSuccess && garments.isEnabled ? garments.data : undefined
  const empty = items?.length === 0
  if (waiting) return null
  if (garments.isEnabled && garments.isPending)
    return (
      <div className="lookbook-loading" role="status">
        正在读取可穿单品…
      </div>
    )

  const prepare = (
    <Link to={preparePath} className={empty ? 'start-secondary' : 'button button-primary'}>
      <Sparkles size={18} aria-hidden="true" />
      准备搭配
    </Link>
  )
  return (
    <>
      <section className="lookbook-empty">
        <div className="start-copy">
          <h2>{empty ? '从一件衣服开始' : '今天想怎么穿？'}</h2>
          <p>
            {empty
              ? '还没有可穿单品。可上传照片或导入表格。'
              : '选个场合，看看衣橱里的衣服怎么搭。'}
          </p>
          <div className="start-actions">
            {empty && (
              <Link to="/imports" className="button button-primary">
                <Plus size={19} aria-hidden="true" />
                录入衣服
              </Link>
            )}
            {prepare}
            {!empty && (
              <Link
                className="start-secondary"
                to="/collections/manual"
                state={{ manualReturn: pathname }}
              >
                <Shirt size={18} aria-hidden="true" />
                手动搭配
              </Link>
            )}
          </div>
        </div>
      </section>
      {garments.isEnabled && garments.isError && (
        <p className="start-error" role="alert">
          暂时无法读取可穿单品。
          <button className="text-link" onClick={() => void garments.refetch()}>
            重新读取
          </button>
        </p>
      )}
      {items && items.length > 0 && (
        <section className="start-pieces">
          <header>
            <h2>围绕一件单品搭配</h2>
            <Link to="/wardrobe">
              查看衣橱 <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </header>
          <div>
            {items.map((item) => (
              <Link to={`${preparePath}?anchor=${item.id}`} key={item.id}>
                <GarmentImage src={item.image_url} retry={false} alt="" />
                <span>{item.name || '未命名单品'}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  )
}
