import { useLayoutEffect, useRef } from 'react'
import { CategoryRail, WardrobeFilters } from './filters'
import './wardrobe-browser.css'
import { Link, useSearchParams } from 'react-router'
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import {
  ChartColumn,
  ClipboardList,
  Layers,
  ListChecks,
  Plus,
  Shirt,
  WashingMachine,
} from 'lucide-react'
import { Button } from '../../components/ui/button'
import { getGarments, getTags, getTaxonomy } from './api'
import { HeaderTools } from '../../components/ui/header-tools'
import { Tags } from './tags'
import { GarmentImage } from './image'
import './wardrobe-controls.css'

export function WardrobePage() {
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
    setSearchParams(next, { replace: true })
  }
  const filter = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    applyFilters(next)
  }
  return (
    <section className="wardrobe-page">
      <header className="library-heading">
        <h1>我的衣橱</h1>
        <div className="library-actions">
          <Link className="button button-primary" to="/imports">
            <Plus size={16} aria-hidden="true" />
            录入衣服
          </Link>
          <HeaderTools label="更多衣橱工具">
            <Link to="/collections/manual" state={{ manualReturn: `/wardrobe?${searchParams}` }}>
              <Shirt size={18} aria-hidden="true" />
              手动搭配
            </Link>
            <Link to="/wardrobe/care">
              <WashingMachine size={18} aria-hidden="true" />
              洗衣与批量管理
            </Link>
            <Tags />
            <Link to="/wardrobe/inventory">
              <ClipboardList size={18} aria-hidden="true" />
              四季盘点
            </Link>
            <Link to="/wardrobe/organization">
              <ListChecks size={18} aria-hidden="true" />
              补充与处理
            </Link>
            <Link to="/wardrobe/seasonal">
              <Layers size={18} aria-hidden="true" />
              换季整理
            </Link>
            <Link to="/wardrobe/usage">
              <ChartColumn size={18} aria-hidden="true" />
              利用情况
            </Link>
          </HeaderTools>
        </div>
      </header>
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
                : query.data
                  ? `${query.isFetching && !query.isFetchingNextPage ? '更新中 · ' : ''}已显示 ${items.length} 件`
                  : ''}
            </span>
            {activeFilters && (
              <Button variant="outline" onClick={() => applyFilters(new URLSearchParams())}>
                清除筛选
              </Button>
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
            {items.map((item) => (
              <Link
                to={`/wardrobe/${item.id}`}
                state={{ wardrobeSearch: searchParams.toString() }}
                key={item.id}
                className="garment-card"
              >
                <GarmentImage retry={false} src={item.image_url} alt={item.name ?? '衣服'} />
                <div>
                  <h3>
                    {item.name ||
                      taxonomy.data?.fields.category[item.category ?? ''] ||
                      '未命名单品'}
                  </h3>
                  <p
                    className={`availability ${item.availability === 'available' ? 'available' : 'unavailable'}`}
                  >
                    {item.ownership === 'retired'
                      ? '已退出'
                      : item.availability === 'available'
                        ? '可穿'
                        : '暂不可用'}
                    {item.is_demo ? ' · 示例' : ''}
                  </p>
                  <span>
                    {item.seasons.map((s) => taxonomy.data?.fields.seasons[s] ?? s).join(' / ') ||
                      '季节未标注'}
                  </span>
                </div>
              </Link>
            ))}
          </div>
          <div className="wardrobe-load-more">
            {query.hasNextPage && (
              <Button
                variant="outline"
                disabled={query.isFetching}
                onClick={() => void query.fetchNextPage()}
              >
                {query.isFetchingNextPage ? '正在加载…' : '加载更多'}
              </Button>
            )}
            {!query.hasNextPage && items.length > 0 && (
              <span className="muted">已显示全部匹配单品</span>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

export { GarmentPage } from './detail'
