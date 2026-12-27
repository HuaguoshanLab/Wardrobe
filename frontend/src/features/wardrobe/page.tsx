import { useEffect, useState } from 'react'
import { useWardrobeList } from './use-wardrobe-list'
import { CategoryRail, WardrobeFilters } from './filters'
import './wardrobe-browser.css'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Plus, Shirt, SquareCheckBig } from 'lucide-react'
import { waitForSheetCleanup } from '../../components/ui/sheet-history'
import { Button } from '../../components/ui/button'
import { getTags, getTaxonomy } from './api'
import { hasManualDraft } from '../collections'
import { WardrobeHeader } from './tools'
import { WardrobeToast } from './feedback'
import { SelectionActions, SelectionHeader, useWardrobeSelection } from './selection'
import { CardStatus, type CardTarget } from './card-status'
import { StatusControl } from './status-control'
import { SelectCard } from './garment-list'
import { garmentSummary } from './garment-summary'
import { GarmentImage } from './image'
import './wardrobe-controls.css'

export function WardrobePage() {
  const selection = useWardrobeSelection()
  const [resumeManual] = useState(hasManualDraft)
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
  const list = useWardrobeList(selecting)
  const { query, items, filters, activeFilters, listRef, filter } = list
  const taxonomy = useQuery({ queryKey: ['taxonomies'], queryFn: getTaxonomy })
  const tags = useQuery({ queryKey: ['tags'], queryFn: getTags })
  const demoCount = items.filter((item) => item.is_demo).length
  const hasSelectable = items.some((g) => !g.is_demo && g.ownership === 'owned')
  const onTagDeleted = (id: string) => {
    if (filters.tag_id === id) filter('tag_id', '')
    const draft = selection.draft
    if (!selection.operation.busy && draft.tag_ids.includes(id)) {
      selection.update({ ...draft, tag_ids: draft.tag_ids.filter((tag) => tag !== id) })
    }
  }
  const canSelect =
    !selection.operation.pending &&
    (hasSelectable || (query.hasNextPage && filters.ownership !== 'retired') || selected.length > 0)
  return (
    <section className="wardrobe-page" data-selecting={selecting || undefined}>
      <div className="wardrobe-toolbar">
        {selecting ? (
          <SelectionHeader selection={selection} onReview={() => setReviewing(true)} />
        ) : (
          <WardrobeHeader title="我的衣橱">
            {canSelect && (
              <button className="button button-outline" onClick={selection.enter}>
                <SquareCheckBig size={16} aria-hidden="true" />
                {selected.length ? `已选 ${selected.length} 件` : '多选'}
              </button>
            )}
            <Link
              className="button button-primary"
              to="/imports"
              state={{ wardrobeReturn: selection.path }}
              aria-label="录入衣服"
            >
              <Plus size={16} aria-hidden="true" />
              <span>
                录入<span className="wardrobe-add-detail">衣服</span>
              </span>
            </Link>
          </WardrobeHeader>
        )}
        <WardrobeFilters
          nameSearch={list.nameSearch}
          resetAll={items.length || query.isError ? list.resetAll : undefined}
          filters={filters}
          fields={taxonomy.data?.fields ?? {}}
          filter={filter}
          tags={tags.data ?? []}
          selectLocation={list.selectLocation}
          resetExtra={list.resetExtra}
          onTagDeleted={onTagDeleted}
        />
      </div>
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
          查看待确认操作
        </button>
      )}
      <div className="wardrobe-browser">
        <CategoryRail filters={filters} fields={taxonomy.data?.fields ?? {}} filter={filter} />
        <div
          className="wardrobe-results"
          ref={listRef}
          onScroll={(event) => {
            list.onScroll(event.currentTarget.scrollTop)
          }}
          aria-busy={query.isFetching}
          role="region"
          aria-label="衣橱列表"
          tabIndex={0}
        >
          {!selecting && (
            <div className={resumeManual ? 'wardrobe-summary' : 'wardrobe-count'}>
              <span role="status">
                {query.isPending
                  ? '正在读取衣橱…'
                  : query.data && (
                      <>
                        {query.isFetching && !query.isFetchingNextPage && '更新中 · '}
                        已显示 {items.length} 件{demoCount > 0 && ` · 含 ${demoCount} 件示例`}
                      </>
                    )}
              </span>
              {resumeManual && (
                <Link
                  className="start-wardrobe-selection"
                  to="/collections/manual"
                  state={selection.manualState}
                >
                  <Shirt size={16} aria-hidden="true" />
                  继续手动搭配
                </Link>
              )}
            </div>
          )}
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
              {!activeFilters && <p>上传照片或导入 Excel，确认后加入衣橱。</p>}
              {activeFilters ? (
                <Button variant="outline" onClick={list.resetAll}>
                  查看全部衣服
                </Button>
              ) : (
                <Link
                  to="/imports"
                  state={{ wardrobeReturn: selection.path }}
                  className="button button-primary"
                >
                  开始录入
                </Link>
              )}
            </section>
          )}
          <div className="garment-grid">
            {items.map((item) => {
              if (selecting)
                return (
                  <SelectCard
                    key={item.id}
                    item={item}
                    fields={taxonomy.data?.fields}
                    selected={selected}
                    busy={selection.operation.busy || query.isPlaceholderData}
                    toggle={selection.toggle}
                  />
                )
              const summary = garmentSummary(item, taxonomy.data?.fields)
              return (
                <article key={item.id} className="garment-card">
                  <Link
                    className="wardrobe-detail-link"
                    to={`/wardrobe/${item.id}`}
                    state={{
                      wardrobeSearch: list.search,
                    }}
                  >
                    <GarmentImage key={item.image_url} retry={false} src={item.image_url} alt="" />
                    <h3>{summary.name}</h3>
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
                      {!!item.seasons.length && <span>{summary.seasons}</span>}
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
            // 修改状态后，原卡片可能已移出筛选结果。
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
      {selection.operation.completed && (
        <WardrobeToast>{selection.operation.completed}</WardrobeToast>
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
          onTagDeleted={onTagDeleted}
        />
      )}
    </section>
  )
}

export { GarmentPage } from './detail'
