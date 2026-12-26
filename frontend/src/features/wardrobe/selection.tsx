import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { ChevronDown, MapPin, Shirt, Tags, WashingMachine, Wind, X } from 'lucide-react'
import { Sheet, SheetFooter } from '../../components/ui/sheet'
import { waitForSheetCleanup } from '../../components/ui/sheet-history'
import { Button } from '../../components/ui/button'
import { prepareManualSelection, type ManualChoice } from '../collections'
import { GarmentImage } from './image'
import { status, useCareDraft } from './care/state'
import { type CareAction } from './care/api'
import { useCareOperation } from './care/use-care-operation'
import { CareControls } from './care/controls'
import { CareConfirmation } from './care/confirmation'
import { CareResults } from './care/results'
import { Tags as TagManager } from './tags'
import './care/operation.css'
import './selection.css'

const operations = [
  ['mark_washing', '标待洗', WashingMachine],
  ['wash_done', '洗好了', Wind],
  ['tags_add', '标签', Tags],
  ['location_set', '位置', MapPin],
] as const

export function useWardrobeSelection() {
  const navigate = useNavigate()
  const location = useLocation()
  const path = location.pathname + location.search
  const active = location.state?.selectClothes === true
  const origin = useRef<HTMLButtonElement>(null)
  const exitButton = useRef<HTMLButtonElement>(null)
  const care = useCareDraft()
  const operation = useCareOperation((failed) => {
    care.update({
      ...care.draft,
      action: failed.length ? care.draft.action : 'wash_done',
      selected: failed,
    })
  })
  return {
    ...care,
    operation,
    active,
    path,
    origin,
    exitButton,
    enter: () => void navigate(path, { state: { selectClothes: true }, preventScrollReset: true }),
    exit: () => void waitForSheetCleanup().then(() => navigate(-1)),
  }
}
type Selection = ReturnType<typeof useWardrobeSelection>
type Panel = 'selected' | 'manual' | 'change' | 'result'

export function SelectionHeader({
  selection: s,
  onReview,
}: {
  selection: Selection
  onReview: () => void
}) {
  const count = s.draft.selected.length
  return (
    <header className="wardrobe-selection-heading">
      <button ref={s.exitButton} onClick={s.exit} disabled={s.operation.sending}>
        退出多选
      </button>
      <h1>
        <button
          onClick={(event) => {
            s.origin.current = event.currentTarget
            onReview()
          }}
          disabled={!count || s.operation.busy}
        >
          已选 {count} 件 <ChevronDown size={16} aria-hidden="true" />
        </button>
      </h1>
      <button
        disabled={!count || s.operation.busy}
        onClick={() => s.update({ ...s.draft, selected: [] })}
      >
        清空
      </button>
    </header>
  )
}

export function SelectionActions({
  selection: s,
  reviewing,
  onReviewClose,
  tags,
  tagsLoading,
  tagsError,
  retryTags,
}: {
  selection: Selection
  reviewing: boolean
  onReviewClose: () => void
  tags: { id: string; name: string }[]
  tagsLoading: boolean
  tagsError: boolean
  retryTags: () => void
}) {
  const { draft, update, operation: op } = s
  const navigate = useNavigate()
  const [panel, setPanel] = useState<Panel | null>(op.pending ? 'result' : null)
  const [choice, setChoice] = useState<ManualChoice | null>(null)
  const deferred = useRef<(() => void) | null>(null)
  const current = reviewing ? 'selected' : panel
  const count = draft.selected.length
  const isTag = draft.action.startsWith('tags_')
  const isPlace = draft.action.startsWith('location_')
  const valid =
    (!isTag ||
      (!tagsError &&
        !tagsLoading &&
        !!draft.tag_ids.length &&
        draft.tag_ids.every((id) => tags.some((tag) => tag.id === id)))) &&
    (draft.action !== 'location_set' || !!draft.location.trim())
  const title =
    current === 'selected'
      ? `已选衣服（${count}/20）`
      : current === 'manual'
        ? '继续手动搭配'
        : current === 'result'
          ? op.pending
            ? '确认处理结果'
            : '处理结果'
          : isTag
            ? '整理标签'
            : isPlace
              ? '收纳位置'
              : draft.action === 'wash_done'
                ? '洗好了'
                : '标为待洗'

  useEffect(() => {
    if (current || !deferred.current) return
    const run = deferred.current
    deferred.current = null
    void waitForSheetCleanup().then(run)
  }, [current])
  function close() {
    if (op.sending) return
    onReviewClose()
    setPanel(null)
  }
  function openManual() {
    const go = () =>
      void navigate('/collections/manual', { replace: true, state: { manualReturn: s.path } })
    if (!current) return go()
    deferred.current = go
    close()
  }
  function prepare(next: ManualChoice | null) {
    if (!next) return openManual()
    setChoice(next)
    setPanel('manual')
  }
  function change(action: CareAction) {
    if (update({ ...draft, action })) setPanel('change')
  }
  return (
    <>
      {!current && s.storageError && (
        <p className="error" role="alert">
          {s.storageError}
        </p>
      )}
      <div
        className="wardrobe-selection-actions"
        role="group"
        aria-label="处理已选衣服"
        onClickCapture={(event) => {
          s.origin.current = (event.target as Element).closest('button')
        }}
      >
        {op.pending ? (
          <Button onClick={() => setPanel('result')}>查看上次操作 · 结果待确认</Button>
        ) : (
          <>
            <button
              disabled={!count}
              onClick={() => prepare(prepareManualSelection(draft.selected))}
            >
              <Shirt aria-hidden="true" />
              搭配
            </button>
            {operations.map(([action, label, Icon]) => (
              <button disabled={!count} key={action} onClick={() => change(action)}>
                <Icon aria-hidden="true" />
                {label}
              </button>
            ))}
          </>
        )}
      </div>
      <Sheet
        title={title}
        trigger={<span hidden />}
        finalFocus={() =>
          s.origin.current?.isConnected && !s.origin.current.disabled
            ? s.origin.current
            : s.exitButton.current
        }
        open={!!current}
        onOpenChange={(value) => {
          if (!value) close()
        }}
      >
        {current && s.storageError && (
          <p className="error" role="alert">
            {s.storageError}
          </p>
        )}
        {current === 'selected' && (
          <>
            <ul className="wardrobe-picked">
              {draft.selected.map((item) => (
                <li key={item.id}>
                  <GarmentImage src={item.image_url} alt="" retry={false} />
                  <span>
                    <strong>{item.name || '未命名单品'}</strong>
                    <small>{status(item)}</small>
                  </span>
                  <button
                    aria-label={`取消选择${item.name || '未命名单品'}`}
                    onClick={() => {
                      s.toggle(item)
                      if (count === 1) close()
                    }}
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <SheetFooter>
              <Button onClick={close}>继续选择</Button>
            </SheetFooter>
          </>
        )}
        {current === 'manual' && choice && (
          <>
            <p>{choice.message}</p>
            <div className="actions">
              <Button variant="outline" onClick={openManual}>
                查看原草稿
              </Button>
              {choice.merge && <Button onClick={() => prepare(choice.merge!())}>加入原草稿</Button>}
            </div>
          </>
        )}
        {current === 'change' && (
          <div className="wardrobe-quick-change">
            {(isTag || isPlace) && (
              <CareControls
                compact
                draft={draft}
                busy={op.busy}
                tags={tags}
                loading={tagsLoading}
                onChange={update}
              />
            )}
            {isTag &&
              (tagsError ? (
                <div role="alert">
                  读取标签失败。
                  <Button variant="outline" onClick={retryTags}>
                    重试
                  </Button>
                </div>
              ) : (
                !tagsLoading && (
                  <div className="quick-tag-manager">
                    {!tags.length && <p>还没有标签，先在这里新建一个。</p>}
                    <TagManager />
                  </div>
                )
              ))}
            {valid ? (
              <CareConfirmation
                onReselect={close}
                draft={draft}
                tags={tags}
                busy={op.busy}
                onConfirm={(body, selected) => {
                  setPanel('result')
                  op.send(body, selected)
                }}
              />
            ) : (
              (!isTag ||
                (!tagsError && !tagsLoading && !!tags.length && !draft.tag_ids.length)) && (
                <p className="muted">
                  {isTag ? '选择标签后可核对修改。' : '填写新位置，或直接选择已有位置。'}
                </p>
              )
            )}
          </div>
        )}
        {current === 'result' && (
          <CareResults
            operation={{
              ...op,
              dismiss: () => {
                op.dismiss()
                close()
              },
              editRejected: () => {
                op.editRejected()
                close()
              },
            }}
            returnTo="/wardrobe/care"
            quick={{
              finish: () => {
                op.dismiss()
                deferred.current = s.exit
                close()
              },
              view: (id) => {
                deferred.current = () =>
                  void navigate(`/wardrobe/${id}`, { state: { selectionReturn: s.path } })
                close()
              },
            }}
            onRetry={() => {
              if (!op.saved) return
              const failed = new Set(
                op.saved.result.items
                  .filter((item) => !item.success)
                  .map((item) => item.garment_id),
              )
              const { action, tag_ids, location } = op.saved.body.items[0]
              if (
                update({
                  action,
                  tag_ids,
                  location: location ?? '',
                  selected: op.saved.selected.filter((g) => failed.has(g.id)),
                })
              )
                setPanel('change')
            }}
          />
        )}
      </Sheet>
    </>
  )
}
