import { CalendarCheck, Pencil } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery, useInfiniteQuery } from '@tanstack/react-query'
import { GuidanceLine, MoreDetails } from '../../components/ui/guidance'
import { Button } from '../../components/ui/button'
import { Sheet, SheetFooter } from '../../components/ui/sheet'
import { GarmentImage, getTaxonomy } from '../wardrobe'
import { TravelPacking } from './packing'
import { getRevisions, today, type Travel, type TravelRevision } from './api'

function Weather({ value }: { value: Record<string, unknown> }) {
  return (
    <div>
      <p>
        {value.source === 'manual' ? '手填天气' : '对应日期预报'} · {String(value.condition)} ·{' '}
        {value.temperature_c != null
          ? `${value.temperature_c}℃`
          : `${value.minimum_c}～${value.maximum_c}℃`}
      </p>
      {value.fetched_at != null && (
        <small>
          预报读取于 {new Date(String(value.fetched_at)).toLocaleString('zh-CN')}（生成时）
        </small>
      )}
      {Array.isArray(value.attribution) && (
        <small>{value.attribution.map(String).join(' · ')}</small>
      )}
    </div>
  )
}
export function TravelResults({
  plan,
  busy,
  submitting,
  changed,
  onAction,
  children,
}: {
  children: ReactNode
  plan: Travel
  busy: boolean
  submitting: boolean
  changed: boolean
  onAction: (action: string, body: object) => Promise<boolean>
}) {
  const [params, setParams] = useSearchParams()
  const [messages, setMessages] = useState<Record<string, string>>({})
  const daysRef = useRef<HTMLDivElement>(null)
  const packingRef = useRef<HTMLElement>(null)
  const actionTrigger = useRef<HTMLButtonElement | null>(null)
  const [adjust, setAdjust] = useState<string | null>(null)

  const [actionError, setActionError] = useState('')
  const [wear, setWear] = useState<string | null>(null)
  const [history, setHistory] = useState(false)
  const [selected, setSelected] = useState<TravelRevision | null>(null)
  const revisions = useInfiniteQuery({
    queryKey: ['travel-history', plan.id, plan.revision?.id],
    queryFn: ({ pageParam }) => getRevisions(plan.id, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.length === 20 ? pages.length * 20 : undefined),
    enabled: history,
  })
  const taxonomy = useQuery({ queryKey: ['taxonomies'], queryFn: getTaxonomy })
  const revision = selected ?? plan.revision
  const packing = !selected && params.get('view') === 'packing'
  useEffect(() => {
    if (packing) packingRef.current?.focus({ preventScroll: true })
  }, [packing])
  const dayIndex = Math.max(
    0,
    revision?.days.findIndex((day) => day.date === (params.get('day') || today())) ?? 0,
  )
  useEffect(() => {
    const strip = daysRef.current
    const choice = strip?.children[dayIndex] as HTMLElement | undefined
    if (strip && choice && strip.scrollWidth > strip.clientWidth) {
      strip.scrollLeft +=
        choice.getBoundingClientRect().left -
        strip.getBoundingClientRect().left -
        (strip.clientWidth - choice.offsetWidth) / 2
    }
  }, [dayIndex, packing, revision?.id])
  if (!revision) return children
  const day = revision.days[dayIndex]
  const unknownDays = revision.days.filter((d) => d.weather.source === 'unknown')
  const notesByDay = new Map<string, string[]>()
  for (const d of revision.days) {
    for (const note of new Set(d.warnings)) {
      if (d.weather.source === 'unknown' && note === '这一天的天气未知，请出发前补充核对。')
        continue
      const dates = notesByDay.get(note) ?? []
      dates.push(d.date.slice(5).replace('-', '/'))
      notesByDay.set(note, dates)
    }
  }
  const dayNotes = Array.from(notesByDay, ([note, dates]) =>
    dates.length === revision.days.length ? note : dates.join('、') + ' · ' + note,
  )
  const message = adjust ? (messages[adjust] ?? '') : ''
  const chooseDay = (date: string) =>
    setParams({ day: date }, { replace: true, preventScrollReset: true })
  return (
    <>
      {!selected && children}
      <div className="travel-summary">
        <div className="trip-label">
          <h2>
            第 {revision.number} 版 · {revision.days.length} 天 ·{' '}
            {revision.provider_mode === 'fake' ? '模拟生成' : 'AI 规划'}
          </h2>
          <button type="button" onClick={() => setHistory((v) => !v)} aria-expanded={history}>
            历史版本
          </button>
        </div>
        {!selected && changed && <p className="notice">行程有变动，以下仍为原方案。</p>}
        {history && (
          <div className="travel-fields">
            {revisions.isPending && <p>正在读取历史…</p>}
            {revisions.error && <Button onClick={() => void revisions.refetch()}>重试历史</Button>}
            {revisions.data?.pages.flat().map((r) => (
              <Button
                key={r.id}
                variant="outline"
                onClick={() => {
                  setSelected(r.id === plan.revision?.id ? null : r)
                  setHistory(false)
                  chooseDay(r.days[0].date)
                }}
              >
                查看第 {r.number} 版{r.id === revision.id ? ' · 正在查看' : ''}
              </Button>
            ))}
            {revisions.hasNextPage && (
              <Button
                disabled={revisions.isFetchingNextPage}
                onClick={() => void revisions.fetchNextPage()}
              >
                更多历史版本
              </Button>
            )}
          </div>
        )}
        {selected && (
          <p role="status">
            {revision.request.city.name} · 历史版本 · 只读
            <Button onClick={() => setSelected(null)}>回到当前版本</Button>
          </p>
        )}
      </div>
      {!selected && (
        <nav className="travel-jumps" aria-label="行程快捷导航">
          <button
            type="button"
            aria-pressed={!packing}
            onClick={() => chooseDay(revision.days[dayIndex].date)}
          >
            每日搭配 · {revision.days.length} 天
          </button>
          <button
            type="button"
            aria-pressed={packing}
            onClick={() => {
              setParams(
                { view: 'packing', day: revision.days[dayIndex].date },
                { replace: true, preventScrollReset: true },
              )
            }}
          >
            行李清单 · {plan.packing.length} 件
          </button>
        </nav>
      )}
      {packing ? (
        <TravelPacking ref={packingRef} plan={plan} busy={busy} onAction={onAction} />
      ) : (
        <>
          {revision.days.length > 1 && (
            <div ref={daysRef} className="trip-day-tabs" role="group" aria-label="选择旅行日期">
              {revision.days.map((day, i) => (
                <button
                  key={day.date}
                  type="button"
                  aria-pressed={dayIndex === i}
                  onClick={() => chooseDay(day.date)}
                >
                  {day.date === today() ? '今天' : `第${i + 1}天`}
                  <small>
                    {Number(day.date.slice(5, 7))}/{Number(day.date.slice(8))}
                  </small>
                </button>
              ))}
            </div>
          )}
          <div className="travel-days" id="travel-days">
            <article className="panel travel-day" key={day.date}>
              <div className="travel-day-heading">
                <h2>
                  {day.date} ·{' '}
                  {taxonomy.data?.fields.occasion_codes?.[day.occasion] ?? day.occasion}
                </h2>
              </div>
              {day.weather.source !== 'unknown' && <Weather value={day.weather} />}
              <div className="travel-outfit">
                {day.items.map((item) => (
                  <div key={item.item_id}>
                    {item.image_url && (
                      <GarmentImage
                        src={item.image_url}
                        alt={String(item.attributes.name ?? '旅行搭配单品')}
                      />
                    )}
                    <span>
                      {String(
                        item.attributes.name ??
                          taxonomy.data?.fields.category?.[item.slot] ??
                          '未命名单品',
                      )}
                    </span>
                  </div>
                ))}
              </div>
              {!selected && (
                <div className="actions">
                  {!changed && (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={(event) => {
                        actionTrigger.current = event.currentTarget
                        setActionError('')
                        setAdjust(day.date)
                      }}
                    >
                      <Pencil size={17} aria-hidden="true" />
                      调整这一天
                    </Button>
                  )}
                  {day.date <= today() && (
                    <Button
                      disabled={busy}
                      onClick={(event) => {
                        actionTrigger.current = event.currentTarget
                        setActionError('')
                        setWear(day.date)
                      }}
                    >
                      <CalendarCheck size={17} aria-hidden="true" />
                      确认这天穿过
                    </Button>
                  )}
                </div>
              )}
            </article>
          </div>
        </>
      )}
      <section className="trip-guidance" key={revision.id}>
        {!revision.guidance && unknownDays.length > 0 && (
          <p>
            {unknownDays.length === revision.days.length
              ? '行程天气未知'
              : unknownDays.map((d) => d.date.slice(5).replace('-', '/')).join('、') + ' 天气未知'}
            ，出发前留意预报。
          </p>
        )}
        <GuidanceLine value={revision.guidance} />
        <MoreDetails title="查看行程说明" notes={[...revision.warnings, ...dayNotes]} />
      </section>
      <Sheet
        finalFocus={actionTrigger}
        title="只调整这一天"
        open={!!adjust}
        onOpenChange={(open) => {
          if (!open && !submitting) setAdjust(null)
        }}
      >
        <p>{adjust} · 只改当天搭配，并更新行李清单。</p>
        <label>
          这一天的调整要求
          <textarea
            value={message}
            onChange={(e) => {
              if (adjust) setMessages({ ...messages, [adjust]: e.target.value })
            }}
            maxLength={1000}
            placeholder="例如：这天需要更正式一些"
          />
        </label>
        {actionError && (
          <p role="alert" className="error">
            {actionError}
          </p>
        )}
        <SheetFooter>
          <Button
            variant="outline"
            disabled={submitting}
            onClick={() => {
              setAdjust(null)
              setWear(null)
            }}
          >
            暂不操作
          </Button>
          <Button
            disabled={busy}
            onClick={async () => {
              if (
                await onAction('generate', {
                  expected_version: plan.version,
                  adjust_date: adjust,
                  message,
                })
              ) {
                if (adjust) setMessages({ ...messages, [adjust]: '' })
                setAdjust(null)
              } else setActionError('提交未完成。请关闭面板恢复操作，填写内容已保留。')
            }}
          >
            {busy ? '正在提交…' : '确认调整这一天'}
          </Button>
        </SheetFooter>
      </Sheet>
      <Sheet
        finalFocus={actionTrigger}
        title="确认实际穿着"
        open={!!wear}
        onOpenChange={(open) => {
          if (!open && !submitting) setWear(null)
        }}
      >
        <p>确认在 {wear} 穿过这套搭配？将记录到穿着日历。</p>
        {actionError && (
          <p role="alert" className="error">
            {actionError}
          </p>
        )}
        <SheetFooter>
          <Button
            variant="outline"
            disabled={submitting}
            onClick={() => {
              setAdjust(null)
              setWear(null)
            }}
          >
            暂不操作
          </Button>
          <Button
            disabled={busy}
            onClick={async () => {
              if (await onAction('wear', { revision_id: revision.id, day: wear, notes: '' }))
                setWear(null)
              else setActionError('保存未完成，请关闭面板恢复操作。')
            }}
          >
            {busy ? '正在保存…' : '确认并记录穿着'}
          </Button>
        </SheetFooter>
      </Sheet>
    </>
  )
}
