import { useQuery } from '@tanstack/react-query'
import { Button } from '../../../components/ui/button'
import { SheetFooter } from '../../../components/ui/sheet'
import { ApiError } from '../../../lib/http'
import { entityId } from '../../../lib/id'
import { wearState } from '../garment-summary'
import { GarmentImage } from '../image'
import { changeConcern, changePreview } from './preview'
import { getGarment, type Garment } from '../api'
import { actions, type CareBatch } from './api'
import { status, type CareDraft } from './state'

// 任何读取失败都阻止提交。只有后端明确返回不存在时才提供移除失效项。
async function checkItems(selected: Garment[]) {
  const responses = await Promise.allSettled(selected.map((g) => getGarment(g.id)))
  const missing: string[] = []
  const problems: string[] = []
  const items: Garment[] = []
  responses.forEach((response, index) => {
    const item = selected[index]
    const name = item.name || '未命名单品'
    if (response.status === 'rejected') {
      if (response.reason instanceof ApiError && response.reason.status === 404) {
        missing.push(item.id)
        problems.push(`${name} 已不存在`)
      } else {
        problems.push(`${name} 读取失败`)
      }
    } else if (response.value.id !== item.id) {
      problems.push(`${name} 单品信息不匹配`)
    } else {
      items.push(response.value)
    }
  })
  return { items, missing, problems }
}

export function CareConfirmation({
  draft,
  tags,
  busy,
  onReselect,
  onRemove,
  onConfirm,
}: {
  draft: CareDraft
  tags: { id: string; name: string }[]
  busy: boolean
  onReselect: () => void
  onRemove: (ids: string[]) => void
  onConfirm: (payload: CareBatch, selected: Garment[]) => void
}) {
  const query = useQuery({
    queryKey: ['care-confirm', draft.selected.map((g) => g.id)],
    queryFn: () => checkItems(draft.selected),
    staleTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  })
  const wash = draft.action === 'wash_done' || draft.action === 'mark_washing'
  const { items = [], missing = [], problems = [] } = query.data ?? {}
  const ready =
    query.isSuccess &&
    !query.isFetching &&
    !problems.length &&
    items.length === draft.selected.length
  const blocked = items.filter((g) => changeConcern(g, draft))
  const allBlocked = ready && blocked.length === items.length
  const tagNames = draft.action.startsWith('tags_')
    ? draft.tag_ids.map((id) => tags.find((t) => t.id === id)?.name ?? '标签已失效').join('、')
    : ''
  return (
    <div className="care-confirm">
      <p className="quick-target">核对 {draft.selected.length} 件衣服</p>
      {tagNames && (
        <p className="care-target-tags">
          {actions[draft.action]} · {tagNames}
        </p>
      )}
      {query.isFetching && <p role="status">正在核对…</p>}
      {!query.isFetching && (query.isError || problems.length > 0) && (
        <div role="alert">
          <p>{query.error?.message ?? problems.join('、')}</p>
          <div className="actions">
            <Button variant="outline" onClick={() => void query.refetch()}>
              重新核对
            </Button>
            {missing.length > 0 && (
              <Button disabled={busy} onClick={() => onRemove(missing)}>
                移除失效项（{missing.length} 件）
              </Button>
            )}
          </div>
        </div>
      )}
      {ready && blocked.length > 0 && (
        <div className="care-conflict-note" role="status">
          {allBlocked ? (
            draft.action === 'wash_done' && items.every((g) => wearState(g) !== 'washing') ? (
              '未选中待洗衣服，请重选。'
            ) : (
              '所选衣服均无法修改，请重选。'
            )
          ) : (
            <>
              {blocked.length} 件无法修改，将保持原状。
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => onRemove(blocked.map((g) => g.id))}
              >
                仅保留可处理的 {items.length - blocked.length} 件
              </Button>
            </>
          )}
        </div>
      )}
      {ready && (
        <ul className="care-confirm-items">
          {items.map((g) => (
            <li key={g.id} className="care-confirm-item">
              <GarmentImage className="care-confirm-image" src={g.image_url} alt="" retry={false} />
              <div>
                <strong>{g.name || '未命名单品'}</strong>
                {wash ? (
                  <p className="care-change-preview">
                    {status(g)} →{' '}
                    {changeConcern(g, draft)
                      ? '保持原状'
                      : draft.action === 'wash_done'
                        ? '可穿'
                        : wearState(g) === 'washing'
                          ? '已是待洗'
                          : '待洗'}
                  </p>
                ) : (
                  <>
                    <span>
                      {status(g)}
                      {g.lifecycle.location && ' · ' + g.lifecycle.location}
                    </span>
                    <p className="care-change-preview">{changePreview(g, draft)}</p>
                  </>
                )}
                {changeConcern(g, draft) && (
                  <p className="care-conflict-note">{changeConcern(g, draft)}</p>
                )}
                {g.version !== draft.selected.find((s) => s.id === g.id)?.version && (
                  <small>资料已更新，请核对。</small>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <SheetFooter>
        {allBlocked ? (
          <Button onClick={onReselect}>重新选择</Button>
        ) : (
          <Button
            disabled={busy || !ready || !items.length}
            onClick={() => {
              if (!ready || !items.length || busy || allBlocked) return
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
            确认{actions[draft.action]}
          </Button>
        )}
      </SheetFooter>
    </div>
  )
}
