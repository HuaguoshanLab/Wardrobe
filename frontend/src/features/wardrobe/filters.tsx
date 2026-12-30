import { useState } from 'react'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import { Sheet, SheetFooter } from '../../components/ui/sheet'
import { Button } from '../../components/ui/button'
import { Tags } from './tags'
import { Choices } from './choices'
import { wearLabels } from './garment-summary'
import { LocationFilter } from './locations/filter'
import type { LocationSelection } from './locations/api'

type Props = {
  filters: Record<string, string>
  fields: Record<string, Record<string, string>>
  filter: (key: string, value: string) => void
}

export function CategoryRail({ filters, fields, filter }: Props) {
  return (
    <div className="category-rail" role="group" aria-label="品类筛选">
      {[['', '全部'], ...Object.entries(fields.category ?? {})].map(([code, name]) => (
        <button
          key={code}
          aria-pressed={(filters.category ?? '') === code}
          onClick={() => filter('category', filters.category === code ? '' : code)}
        >
          {name}
        </button>
      ))}
    </div>
  )
}

export function WardrobeFilters({
  nameSearch,
  resetAll,
  filters,
  fields,
  filter,
  tags,
  resetExtra,
  onTagDeleted,
  selectLocation,
}: Props & {
  resetAll?: () => void
  nameSearch: { value: string; change: (value: string) => void }
  tags: { id: string; name: string }[]
  selectLocation: (value: LocationSelection | null) => void
  resetExtra: () => void
  onTagDeleted: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [tagSearch, setTagSearch] = useState('')
  const state = filters.wear_state ?? (filters.availability ? 'all_unavailable' : '')
  const stateOptions: Record<string, string> = { '': '全部状态', ...wearLabels }
  if (state === 'all_unavailable') stateOptions.all_unavailable = '全部不可穿'
  const extraCount = [state, filters.occasion, filters.tag_id, filters.ownership].filter(
    Boolean,
  ).length
  const showTagSearch = tags.length > 8
  const visibleTags = showTagSearch ? tags.filter((tag) => tag.name.includes(tagSearch)) : tags
  const toggleFilters = (value: boolean) => {
    if (!value) setTagSearch('')
    setOpen(value)
  }
  const names: Record<string, string> = {
    location_mode:
      filters.location_mode === 'named'
        ? `位置：${filters.location}`
        : filters.location_mode === 'unassigned'
          ? '未填写位置'
          : '全部位置（不含示例）',
    ownership: filters.ownership === 'retired' ? '已退出档案' : '全部档案',
    q: filters.q,
    category: fields.category?.[filters.category] ?? filters.category,
    season: fields.seasons?.[filters.season] ?? filters.season,
    occasion: fields.occasion_codes?.[filters.occasion] ?? filters.occasion,
    wear_state: stateOptions[state],
    tag_id: tags.find((tag) => tag.id === filters.tag_id)?.name ?? '已删除标签',
  }
  const chips = Object.entries(names).filter(([key]) =>
    key === 'wear_state' ? state : filters[key],
  )
  return (
    <div className="wardrobe-controls">
      <div className="wardrobe-search-row">
        <label className="wardrobe-search">
          <Search size={18} aria-hidden="true" />
          <input
            aria-label="搜索衣服"
            type="search"
            placeholder="搜索衣服名称"
            maxLength={100}
            value={nameSearch.value}
            onChange={(e) => nameSearch.change(e.target.value)}
          />
        </label>
        <LocationFilter filters={filters} onSelect={selectLocation} />
        <Sheet
          title="更多筛选"
          open={open}
          onOpenChange={toggleFilters}
          trigger={
            <button
              className="wardrobe-more"
              aria-label={`筛选${extraCount > 0 ? ` ${extraCount} 项已选` : ''}`}
            >
              <SlidersHorizontal size={18} aria-hidden="true" />
              <span className="wardrobe-more-label">筛选</span>
              {extraCount > 0 && <span className="wardrobe-more-count">{extraCount}</span>}
            </button>
          }
        >
          <div className="wardrobe-extra-filters">
            {filters.ownership !== 'retired' && (
              <Choices
                label="状态"
                options={stateOptions}
                selected={[state]}
                onChange={(value) => filter('wear_state', state === value ? '' : value)}
              />
            )}
            <div className="wardrobe-filter-tags">
              <strong>自定义标签</strong>
              <Tags onDeleted={onTagDeleted} />
            </div>
            {showTagSearch && (
              <input
                aria-label="搜索标签"
                placeholder="搜索标签"
                value={tagSearch}
                onChange={(e) => setTagSearch(e.target.value)}
              />
            )}
            {showTagSearch && !visibleTags.length && <p role="status">没有匹配的标签</p>}
            {tags.length > 0 && (
              <Choices
                label="自定义标签"
                hideLabel
                options={{
                  '': '全部标签',
                  ...Object.fromEntries(visibleTags.map((tag) => [tag.id, tag.name])),
                }}
                selected={[filters.tag_id ?? '']}
                onChange={(value) => filter('tag_id', filters.tag_id === value ? '' : value)}
              />
            )}
            <Choices
              label="场合"
              options={{ '': '全部场合', ...fields.occasion_codes }}
              selected={[filters.occasion ?? '']}
              onChange={(value) => filter('occasion', filters.occasion === value ? '' : value)}
            />
            <Choices
              label="档案范围"
              options={{ '': '持有中', retired: '已退出档案', all: '全部档案' }}
              selected={[filters.ownership ?? '']}
              onChange={(value) => filter('ownership', filters.ownership === value ? '' : value)}
            />
          </div>
          <SheetFooter>
            <div className="wardrobe-filter-actions action-grid">
              {extraCount > 0 && (
                <Button variant="outline" aria-label="重置更多筛选" onClick={resetExtra}>
                  重置
                </Button>
              )}
              <Button onClick={() => toggleFilters(false)}>查看结果</Button>
            </div>
          </SheetFooter>
        </Sheet>
      </div>
      <div className="season-tabs" role="group" aria-label="季节筛选">
        {[['', '全部季节'], ...Object.entries(fields.seasons ?? {})].map(([code, name]) => (
          <button
            key={code}
            aria-pressed={(filters.season ?? '') === code}
            onClick={() => filter('season', filters.season === code ? '' : code)}
          >
            {name}
          </button>
        ))}
      </div>
      {chips.length > 0 && (
        <div className="wardrobe-filter-strip">
          <div className="wardrobe-active-filters" role="group" aria-label="已选筛选">
            {chips.map(([key, name]) => (
              <button
                key={key}
                data-location={key === 'location_mode'}
                aria-label={`移除筛选：${name}`}
                onClick={() => (key === 'location_mode' ? selectLocation(null) : filter(key, ''))}
              >
                <span title={name}>{name}</span>
                <X size={14} aria-hidden="true" />
              </button>
            ))}
          </div>
          {resetAll && (
            <button className="wardrobe-clear-filters" onClick={resetAll}>
              清除筛选
            </button>
          )}
        </div>
      )}
    </div>
  )
}
