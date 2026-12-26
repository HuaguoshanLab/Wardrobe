import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CategoryRail, WardrobeFilters } from './filters'
import './wardrobe-browser.css'
import { Link, useSearchParams } from 'react-router'
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Check, Plus, Shirt, SquareCheckBig } from 'lucide-react'
import { waitForSheetCleanup } from '../../components/ui/sheet-history'
import { Button } from '../../components/ui/button'
import { getGarments, getTags, getTaxonomy } from './api'
import { WardrobeTools } from './tools'
import { SelectionActions, SelectionHeader, useWardrobeSelection } from './selection'
import { CardStatus, type CardTarget } from './card-status'
import { StatusControl } from './status-control'
import { garmentSummary } from './garment-summary'
import '../../components/ui/header-tools.css'
import { GarmentImage } from './image'
import './wardrobe-controls.css'

export function WardrobePage() {
  const selection = useWardrobeSelection()
  useEffect(() => {
    void waitForSheetCleanup()
  }, [])
  const [target, setTarget] = useState<CardTarget | null>(null)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(t)
  }, [notice])
  const [reviewing, setReviewing] = useState(false)
  const {
    active: selecting,
    draft: { selected },
  } = selection
  const [searchParams, setSearchParams] = useSearchParams()
  const filters = Object.fromEntries(searchParams)
  const listRef = useRef<HTMLDivElement>(null)
  const positionKey = `wardrobe-scroll:${searchParams.toString()}`
  const positions = useRef<Record<string, number>>({})
  useLayoutEffect(() => {
    const element = listRef.current
    if (!element) return
    element.scrollTop = Number(sessionStorage.getItem(positionKey) ?? 0)
    return () => {
      sessionStorage.setItem(
        positionKey,
        String(positions.current[positionKey] ?? element.scrollTop),
      )
    }
  }, [positionKey])
  const activeFilters = [
    'q',
    'category',
    'season',
    'occasion',
    'availability',
    'tag_id',
    'ownership',
    'location_mode',
  ].some((key) => !!filters[key])
  const taxonomy = useQuery({ queryKey: ['taxonomies'], queryFn: getTaxonomy })
  const tags = useQuery({ queryKey: ['tags'], queryFn: getTags })
  const params = new URLSearchParams({
    ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)),
  })
  params.delete('cursor')
  const query = useInfiniteQuery({
    queryKey: ['garments', 'infinite', params.toString()],
    initialPageParam: '',
    queryFn: ({ pageParam }) => {
      const next = new URLSearchParams(params)
      if (pageParam) next.set('cursor', pageParam)
      return getGarments(next)
    },
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    gcTime: 30 * 60_000,
  })
  const items = query.data?.pages.flatMap((page) => page.items) ?? []
  const hasSelectable = items.some((g) => !g.is_demo && g.ownership === 'owned')
  const showImport =
    query.isSuccess &&
    !query.isPlaceholderData &&
    !activeFilters &&
    !query.hasNextPage &&
    !hasSelectable &&
    !selected.length &&
    !selection.operation.pending
  useLayoutEffect(() => {
    if (!query.isPlaceholderData && items.length && listRef.current) {
      listRef.current.scrollTop =
        positions.current[positionKey] ?? Number(sessionStorage.getItem(positionKey) ?? 0)
    }
  }, [positionKey, query.isPlaceholderData, items.length])
  const applyFilters = (next: URLSearchParams) => {
    next.delete('cursor')
    sessionStorage.removeItem(`wardrobe-scroll:${next.toString()}`)
    positions.current[`wardrobe-scroll:${next.toString()}`] = 0
    if (listRef.current) listRef.current.scrollTop = 0
    setSearchParams(next, { replace: true, state: selecting ? { selectClothes: true } : null })
  }
  const filter = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    applyFilters(next)
  }
  return (
    <section className="wardrobe-page" data-selecting={selecting || undefined}>
      {selecting ? (
        <SelectionHeader selection={selection} onReview={() => setReviewing(true)} />
      ) : (
        <header className="library-heading">
          <h1>我的衣橱</h1>
          <div className="library-actions">
            <Link className="button button-primary" to="/imports" aria-label="录入衣服">
              <Plus size={16} aria-hidden="true" />
              <span>
                录入<span className="wardrobe-add-detail">衣服</span>
              </span>
            </Link>
            <WardrobeTools
              returnTo={selection.path}
              showImport={showImport}
              selectedCount={selected.length}
              onSelect={selection.enter}
            />
          </div>
        </header>
      )}
      <WardrobeFilters
        filters={filters}
        fields={taxonomy.data?.fields ?? {}}
        filter={filter}
        tags={tags.data ?? []}
        selectLocation={(value) => {
          const next = new URLSearchParams(searchParams)
          next.delete('location')
          next.delete('location_mode')
          if (value) {
            next.set('location_mode', value.mode)
            if (value.mode === 'named' && value.location) next.set('location', value.location)
          }
          applyFilters(next)
        }}
        resetExtra={() => {
          const next = new URLSearchParams(searchParams)
          for (const key of ['occasion', 'availability', 'tag_id', 'ownership', 'cursor'])
            next.delete(key)
          applyFilters(next)
        }}
      />
      {(taxonomy.error || tags.error) && (
        <p role="alert" className="error">
          筛选选项读取失败。
          <button
            onClick={() => {
              void taxonomy.refetch()
              void tags.refetch()
            }}
          >
            重试筛选选项
          </button>
        </p>
      )}
      {!selecting && selection.operation.pending && (
        <button className="quick-pending" onClick={selection.enter}>
          有一次批量操作待确认，查看结果
        </button>
      )}
      <div className="wardrobe-browser">
        <CategoryRail filters={filters} fields={taxonomy.data?.fields ?? {}} filter={filter} />
        <div
          className="wardrobe-results"
          ref={listRef}
          onScroll={(event) => {
            positions.current[positionKey] = event.currentTarget.scrollTop
          }}
          aria-busy={query.isFetching}
          role="region"
          aria-label="衣橱列表"
          tabIndex={0}
        >
          {filters.location_mode && <p className="location-help">按位置查看真实单品，不含示例。</p>}
          <div className="wardrobe-summary">
            <span role="status">
              {query.isPending
                ? '正在读取衣橱…'
                : selecting
                  ? selected.length === 20
                    ? '已选满 20 件'
                    : '最多选 20 件'
                  : query.data
                    ? `${query.isFetching && !query.isFetchingNextPage ? '更新中 · ' : ''}已显示 ${items.length} 件`
                    : ''}
            </span>
            {activeFilters && (
              <Button variant="outline" onClick={() => applyFilters(new URLSearchParams())}>
                清除筛选
              </Button>
            )}
            {!selecting && (hasSelectable || query.hasNextPage || selected.length > 0) && (
              <button className="start-wardrobe-selection" onClick={selection.enter}>
                <SquareCheckBig size={16} aria-hidden="true" />
                {selected.length ? `已选 ${selected.length} 件` : '多选'}
              </button>
            )}
          </div>
          {query.isPending && (
            <div className="garment-grid" aria-hidden="true">
              {Array.from({ length: 8 }, (_, i) => (
                <div className="garment-skeleton" key={i} />
              ))}
            </div>
          )}
          {query.error && (
            <p className="error" role="alert">
              {query.error.message}
              <Button variant="outline" onClick={() => void query.refetch()}>
                重试读取衣橱
              </Button>
            </p>
          )}
          {!query.isPending && !query.error && items.length === 0 && (
            <section className="panel planned">
              <Shirt size={40} />
              <h2>{activeFilters ? '没有找到匹配的单品' : '让第一件衣服住进来'}</h2>
              <p>
                {activeFilters
                  ? '试试其他关键词，或清除筛选查看全部衣服。'
                  : '上传照片或导入 Excel，审核后就会出现在这里。'}
              </p>
              {activeFilters ? (
                <Button variant="outline" onClick={() => applyFilters(new URLSearchParams())}>
                  查看全部衣服
                </Button>
              ) : (
                <Link to="/imports" className="button button-primary">
                  开始录入
                </Link>
              )}
            </section>
          )}
          <div className="garment-grid">
            {items.map((item) => {
              const summary = garmentSummary(item, taxonomy.data?.fields)
              const { name } = summary
              const available = summary.state === 'available'
              const ineligible = item.is_demo || item.ownership !== 'owned'
              const checked = selected.some((g) => g.id === item.id)
              const image = (
                <GarmentImage key={item.image_url} retry={false} src={item.image_url} alt="" />
              )
              return selecting ? (
                <label
                  key={item.id}
                  className="garment-card wardrobe-select-card"
                  data-selected={checked || undefined}
                >
                  <input
                    type="checkbox"
                    aria-label={`选择：${name}`}
                    checked={checked}
                    disabled={
                      selection.operation.busy ||
                      query.isPlaceholderData ||
                      (!checked && (ineligible || selected.length >= 20))
                    }
                    onChange={() => selection.toggle(item)}
                  />
                  <span className="wardrobe-check" aria-hidden="true">
                    {checked && <Check size={16} strokeWidth={3} />}
                  </span>
                  {image}
                  <div>
                    <h3>{name}</h3>
                    <div className="garment-meta">
                      <p className={`availability ${available ? 'available' : 'unavailable'}`}>
                        {summary.status}
                      </p>
                      <span>{summary.seasons}</span>
                    </div>
                  </div>
                </label>
              ) : (
                <article key={item.id} className="garment-card">
                  <Link
                    className="wardrobe-detail-link"
                    to={`/wardrobe/${item.id}`}
                    state={{ wardrobeSearch: searchParams.toString() }}
                  >
                    {image}
                    <h3>{name}</h3>
                  </Link>
                  <div>
                    <div className="garment-meta">
                      <StatusControl
                        card
                        summary={summary}
                        disabled={query.isPlaceholderData}
                        onOpen={(trigger) => {
                          setNotice('')
                          setTarget({ item, trigger })
                        }}
                      />
                      <span>{summary.seasons}</span>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
          {query.hasNextPage && (
            <div className="wardrobe-load-more">
              <Button
                variant="outline"
                disabled={query.isFetching}
                onClick={() => void query.fetchNextPage()}
              >
                {query.isFetchingNextPage ? '正在加载…' : '加载更多'}
              </Button>
            </div>
          )}
        </div>
      </div>
      {target && (
        <CardStatus
          key={target.item.id}
          target={target}
          onClose={(text) => {
            setTarget(null)
            if (text) setNotice(text)
            // Closing the discard prompt also unmounts the sheet below it.
            // A save can remove this card from the currently filtered results.
            requestAnimationFrame(() => {
              if (
                document.activeElement === document.body ||
                document.activeElement === listRef.current
              ) {
                const el = target.trigger.isConnected ? target.trigger : listRef.current
                el?.focus({ preventScroll: true })
              }
            })
          }}
        />
      )}
      {notice && (
        <p className="detail-saved" role="status">
          {notice}
        </p>
      )}
      {selecting && (
        <SelectionActions
          selection={selection}
          reviewing={reviewing}
          onReviewClose={() => setReviewing(false)}
          tags={tags.data ?? []}
          tagsLoading={tags.isPending}
          tagsError={tags.isError}
          retryTags={() => void tags.refetch()}
        />
      )}
    </section>
  )
}

export { GarmentPage } from './detail'
