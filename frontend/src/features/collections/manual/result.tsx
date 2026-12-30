import './result.css'
import { ArrowLeft, CalendarCheck, Check, Shirt } from 'lucide-react'
import { Link } from 'react-router'
import { RecordImage } from '../preview'
import type { ManualResult } from './state'

export function ManualSaved({ result, returnTo }: { result: ManualResult; returnTo: string }) {
  return (
    <section className="manual-success">
      <div className="manual-success-mark">
        <Check size={26} aria-hidden="true" />
      </div>
      <div role="status">
        <h2>{result.wear ? '穿着已记录' : '手动搭配已保存'}</h2>
        <p className="muted">
          {result.wear
            ? `这 ${result.revision.items.length} 件，已记入 ${result.wear.worn_on} 的穿着日历。`
            : '已存入历史，未记为穿过。'}
        </p>
      </div>
      <div className="manual-saved-images" aria-label="已保存的搭配">
        {result.revision.items.map((item) => (
          <RecordImage
            key={item.item_id}
            src={item.image_url}
            name={String(item.attributes.name || '单品')}
          />
        ))}
      </div>

      <div className="manual-success-actions action-grid">
        {result.wear && (
          <Link
            className="button button-primary"
            to={`/collections?view=calendar&month=${result.wear.worn_on.slice(0, 7)}&date=${result.wear.worn_on}`}
          >
            <CalendarCheck size={17} aria-hidden="true" />
            查看穿着日历
          </Link>
        )}
        <Link
          className={`button ${result.wear ? 'button-outline' : 'button-primary'}`}
          to={`/collections/${result.revision.id}`}
        >
          <Shirt size={17} aria-hidden="true" />
          查看保存的搭配
        </Link>
        <Link
          className={result.wear ? 'button button-soft' : 'button button-outline'}
          to={returnTo}
        >
          <ArrowLeft size={17} aria-hidden="true" />
          返回
          {returnTo.startsWith('/wardrobe')
            ? '衣橱'
            : returnTo.startsWith('/collections')
              ? '穿搭记录'
              : '今日穿搭'}
        </Link>
      </div>
    </section>
  )
}
