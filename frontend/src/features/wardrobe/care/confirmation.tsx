import { useQuery } from '@tanstack/react-query'
import { Button } from '../../../components/ui/button'
import { SheetFooter } from '../../../components/ui/sheet'
import { entityId } from '../../../lib/id'
import { GarmentImage } from '../image'
import { changeConcern, changePreview } from './preview'
import { getGarment, type Garment } from '../api'
import { actions, type CareBatch } from './api'
import { status, type CareDraft } from './state'

export function CareConfirmation({
  draft,
  tags,
  busy,
  onReselect,
  onConfirm,
}: {
  draft: CareDraft
  tags: { id: string; name: string }[]
  busy: boolean
  onReselect?: () => void
  onConfirm: (payload: CareBatch, selected: Garment[]) => void
}) {
  const query = useQuery({
    queryKey: ['care-confirm', draft.selected.map((g) => g.id)],
    queryFn: () =>
      Promise.all(
        draft.selected.map(async (g) => {
          try {
            return await getGarment(g.id)
          } catch (error) {
            throw new Error(
              `${g.name || '未命名单品'}：${error instanceof Error ? error.message : '无法读取，请重试'}`,
            )
          }
        }),
      ),
    staleTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  })
  const compact = !!onReselect
  const wash = draft.action === 'wash_done' || draft.action === 'mark_washing'
  const items = query.data
  const concerns = items?.filter((g) => changeConcern(g, draft)).length ?? 0
  const allBlocked = compact && !!items?.length && concerns === items.length
  const extra = draft.action.startsWith('tags_')
    ? draft.tag_ids.map((id) => tags.find((t) => t.id === id)?.name ?? '标签已失效').join('、')
    : draft.action === 'location_set'
      ? draft.location.trim()
      : ''
  return (
    <div className="care-confirm">
      {compact ? (
        <p className="quick-target">
          {wash
            ? `核对这 ${draft.selected.length} 件衣服`
            : `${actions[draft.action]}${extra && ' · ' + extra} · ${draft.selected.length} 件`}
        </p>
      ) : (
        <p className="notice">
          <strong>{actions[draft.action]}</strong>
          {extra && `：${extra}`}
          <br />
          仅处理下面明确选中的 {draft.selected.length} 件，逐件校验并显示结果。
        </p>
      )}
      {query.isFetching && <p role="status">正在重新核对所选单品…</p>}
      {query.isError && (
        <div role="alert">
          <p>{query.error.message}。请重试，或返回已选列表移除失效单品。</p>
          <Button variant="outline" onClick={() => void query.refetch()}>
            重新核对
          </Button>
        </div>
      )}
      {!query.isFetching && !query.isError && concerns > 0 && (
        <p className="care-conflict-note" role="status">
          {allBlocked
            ? draft.action === 'wash_done' &&
              items?.every((g) => g.lifecycle.unavailable_reason !== 'washing')
              ? '所选衣服都没有标为待洗，请重新选择。'
              : '所选衣服都无法执行这项操作，请重新选择。'
            : `其中 ${concerns} 件当前无法执行，将保留原状态。你可以先调整选择。`}
        </p>
      )}
      {!query.isFetching && !query.isError && items && (
        <ul className="care-confirm-items">
          {items.map((g) => (
            <li key={g.id} className="care-confirm-item">
              <GarmentImage className="care-confirm-image" src={g.image_url} alt="" retry={false} />
              <div>
                <strong>{g.name || '未命名单品'}</strong>
                {compact && wash ? (
                  <p className="care-change-preview">
                    {status(g)} →{' '}
                    {changeConcern(g, draft)
                      ? '保持原状'
                      : draft.action === 'wash_done'
                        ? '可穿'
                        : g.lifecycle.unavailable_reason === 'washing'
                          ? '已是待洗'
                          : '待洗'}
                  </p>
                ) : (
                  <>
                    <span>
                      {status(g)} · 位置：{g.lifecycle.location || '未填写'}
                    </span>
                    <p className="care-change-preview">{changePreview(g, draft)}</p>
                  </>
                )}
                {changeConcern(g, draft) && (
                  <p className="care-conflict-note">{changeConcern(g, draft)}</p>
                )}
                {g.version !== draft.selected.find((s) => s.id === g.id)?.version && (
                  <small>资料已更新，本次按以上最新状态确认。</small>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {!compact && (
        <p className="muted">发生冲突的单品保持原样；成功项不会在后续重试中再次处理。</p>
      )}
      <SheetFooter>
        {allBlocked && !query.isFetching && !query.isError ? (
          <Button onClick={onReselect}>重新选择</Button>
        ) : (
          <Button
            disabled={busy || query.isFetching || query.isError || !items?.length || allBlocked}
            onClick={() => {
              if (!items || query.isFetching || query.isError) return
              onConfirm(
                {
                  items: items.map((g) => ({
                    id: entityId(),
                    garment_id: g.id,
                    expected_version: g.version,
                    action: draft.action,
                    tag_ids: draft.action.startsWith('tags_') ? draft.tag_ids : [],
                    location: draft.action === 'location_set' ? draft.location.trim() : null,
                  })),
                },
                items,
              )
            }}
          >
            {compact
              ? `确认${draft.action === 'wash_done' ? '恢复可穿' : actions[draft.action]}`
              : `确认对 ${draft.selected.length} 件执行`}
          </Button>
        )}
      </SheetFooter>
    </div>
  )
}
