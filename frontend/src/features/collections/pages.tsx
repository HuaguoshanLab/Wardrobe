import { useLayoutEffect, useMemo, useRef } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link, Navigate } from 'react-router'
import { Album, CalendarDays, Heart, Image, Luggage, Plus } from 'lucide-react'
import { HeaderTools } from '../../components/ui/header-tools'
import { Button } from '../../components/ui/button'
import { getAllFavorites, getHistory, today } from './api'
import { useRecordActions } from './actions'
import { RecordCard } from './record-card'
import { RecordFilters, useWearMonth } from './record-filters'
import { dateLabel, useRecordLocation } from './record-location'
import { recordGroups } from './record-list'
import './records.css'

export function CollectionsPage() {
  const filters = useRecordLocation()
  const { date, onlyFavorites, recordOn, returnTo, scrollKey } = filters
  const showHistory = !date && !onlyFavorites
  const actions = useRecordActions(filters.afterWear)
  const history = useInfiniteQuery({
    queryKey: ['history'],
    queryFn: ({ pageParam }) => getHistory(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
    enabled: showHistory,
    staleTime: 30_000,
    gcTime: 30 * 60_000,
  })
  const favorites = useQuery({
    queryKey: ['favorites', 'all'],
    queryFn: getAllFavorites,
    staleTime: 30_000,
  })
  const wears = useWearMonth(date?.slice(0, 7) ?? '')
  const active = date ? wears : onlyFavorites ? favorites : history
  const loading = active.isPending || (onlyFavorites && favorites.isPending)
  const failed = active.isError || (onlyFavorites && favorites.isError)
  const groups = useMemo(
    () =>
      recordGroups({
        date,
        onlyFavorites,
        history: history.data?.pages.flatMap((page) => page.items) ?? [],
        favorites: favorites.data ?? [],
        wears: wears.data ?? [],
      }),
    [date, onlyFavorites, history.data, favorites.data, wears.data],
  )
  const region = useRef<HTMLDivElement>(null)
  const position = useRef(0)
  useLayoutEffect(() => {
    position.current = Number(sessionStorage.getItem(scrollKey) ?? 0)
    if (region.current) region.current.scrollTop = position.current
    return () => {
      sessionStorage.setItem(scrollKey, String(position.current))
    }
  }, [scrollKey])
  useLayoutEffect(() => {
    if (!loading && region.current) region.current.scrollTop = position.current
  }, [loading, scrollKey])
  const EmptyIcon = onlyFavorites ? Heart : date ? CalendarDays : Album
  return (
    <section className="records-page">
      <header className="library-heading">
        <h1>穿搭记录</h1>
        <div className="library-actions">
          <Link
            className="button button-primary"
            to={`/collections/manual?date=${date ?? recordOn ?? today()}`}
            state={{ manualReturn: returnTo }}
          >
            <Plus size={18} aria-hidden="true" />
            记穿着
          </Link>
          <HeaderTools label="更多穿搭工具">
            <Link to="/collections/travel">
              <Luggage size={18} aria-hidden="true" />
              旅行胶囊衣橱
            </Link>
            <Link to="/collections/reference">
              <Image size={18} aria-hidden="true" />
              参考图搭配
            </Link>
          </HeaderTools>
        </div>
      </header>
      <RecordFilters filters={filters} favorites={favorites} />
      {actions.feedback}
      <div
        className="records-body"
        role="region"
        aria-label="穿搭记录列表"
        tabIndex={0}
        ref={region}
        onScroll={(event) => {
          position.current = event.currentTarget.scrollTop
        }}
      >
        {date && (
          <div className="record-day-heading">
            <h2>{date === today() ? '今天' : '当天'}的穿着</h2>
            <Link replace to={filters.backfillTo} className="text-link">
              从历史补记
            </Link>
          </div>
        )}
        {loading && !failed && (
          <div className="record-skeleton" role="status">
            正在读取穿搭记录…
          </div>
        )}
        {active.error && (
          <p className="error" role="alert">
            {active.error.message}
            <Button variant="outline" onClick={() => void active.refetch()}>
              重新读取记录
            </Button>
          </p>
        )}
        {favorites.error && (date || !onlyFavorites) && (
          <p role="alert" className="error">
            收藏状态读取失败。
            <Button variant="outline" onClick={() => void favorites.refetch()}>
              重试收藏状态
            </Button>
          </p>
        )}
        {!loading && !failed && groups.size === 0 && (
          <div className="record-empty">
            <EmptyIcon size={32} strokeWidth={1.5} aria-hidden="true" />
            <h2>
              {onlyFavorites
                ? date
                  ? '当天没有已收藏的穿搭'
                  : '还没有收藏的搭配'
                : date
                  ? '这天还没有穿着记录'
                  : '第一套搭配，从今天开始'}
            </h2>
            <p>
              {onlyFavorites
                ? date
                  ? '试试关闭「只看收藏」。'
                  : '点搭配上的爱心，方便下次找到它。'
                : date
                  ? '点「记穿着」挑选衣服，也可以从历史搭配中补记。'
                  : '生成或手动保存的搭配会出现在这里。'}
            </p>
            {onlyFavorites ? (
              <Button variant="outline" onClick={filters.toggleFavorites}>
                {date ? '查看当天全部穿着' : '查看全部搭配'}
              </Button>
            ) : date ? (
              <Button variant="outline" onClick={() => filters.setDate()}>
                查看全部搭配
              </Button>
            ) : (
              <Link className="button button-outline" to="/">
                去搭配
              </Link>
            )}
          </div>
        )}
        {[...groups].map(([day, entries]) => (
          <section className="record-date-group" key={day}>
            {!date && (
              <h2>
                <time dateTime={day}>{day === today() ? '今天' : dateLabel(day)}</time>
                <span>
                  {new Intl.DateTimeFormat('zh-CN', {
                    weekday: 'short',
                    timeZone: 'Asia/Shanghai',
                  }).format(new Date(day))}
                </span>
              </h2>
            )}
            <div className="record-grid">
              {entries.map((row) => (
                <RecordCard
                  key={row.wear?.id ?? row.revision.id}
                  {...row}
                  returnTo={returnTo}
                  onAction={actions.open}
                  busy={actions.busy}
                  favoritesReady={favorites.isSuccess}
                  recordOn={recordOn}
                />
              ))}
            </div>
          </section>
        ))}
        {showHistory && history.hasNextPage && (
          <div className="record-load">
            <Button
              variant="outline"
              disabled={history.isFetching}
              onClick={() => void history.fetchNextPage()}
            >
              {history.isFetchingNextPage ? '正在加载…' : '加载更多'}
            </Button>
          </div>
        )}
      </div>
      {actions.panel}
    </section>
  )
}
export function CalendarPage() {
  return <Navigate to="/collections?view=calendar" replace />
}
