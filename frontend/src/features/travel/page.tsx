import { useEffect, useRef, useState } from 'react'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearchParams, useLocation } from 'react-router'
import { PageHeader } from '../../components/ui/page-header'
import { Plus } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Sheet, SheetFooter } from '../../components/ui/sheet'
import { waitForSheetCleanup } from '../../components/ui/sheet-history'
import { TravelSummary } from './summary'
import { TravelEditor } from './editor'
import { TravelResults } from './results'
import {
  cancelJob,
  forgetOperation,
  getJob,
  getTravel,
  getTravels,
  operation,
  pendingOperation,
  sendOperation,
  terminal,
  type Operation,
  type Travel,
} from './api'
import './travel.css'

export function TravelPage() {
  const { planId } = useParams()
  const navigate = useNavigate()
  const cache = useQueryClient()
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const editRequested = params.get('edit') === '1'
  const [generating, setGenerating] = useState(false)

  const [deleting, setDeleting] = useState(false)
  const [deletedId, setDeletedId] = useState<string>()
  const deleted = !!planId && planId === deletedId
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState(pendingOperation)
  const lock = useRef(false)
  const activePage = useRef<string | null>(location.key)
  useEffect(() => {
    activePage.current = location.key
    return () => {
      activePage.current = null
    }
  }, [location.key])
  const feedback = useRef<HTMLParagraphElement>(null)
  const deleteTrigger = useRef<HTMLButtonElement | null>(null)
  const list = useInfiniteQuery({
    queryKey: ['travel-list'],
    queryFn: ({ pageParam }) => getTravels(pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.length === 20 ? pages.length * 20 : undefined),
    enabled: !planId,
  })
  const plan = useQuery({
    queryKey: ['travel', planId],
    queryFn: () => getTravel(planId!),
    enabled: !!planId && !deleted,
  })
  const job = useQuery({
    queryKey: ['travel-job', plan.data?.current_job_id],
    queryFn: () => getJob(plan.data!.current_job_id!),
    enabled: !!plan.data?.current_job_id,
    refetchInterval: (q) => (terminal(q.state.data?.status) ? false : 1500),
  })
  const running = !!plan.data?.current_job_id && (!job.data || !terminal(job.data.status))
  useEffect(() => {
    if (terminal(job.data?.status)) {
      void cache.invalidateQueries({ queryKey: ['travel', planId] })
      void cache.invalidateQueries({ queryKey: ['travel-list'] })
    }
  }, [job.data?.status, cache, planId])
  useEffect(() => {
    setError(location.state?.travelError ?? '')
    if (location.state?.travelError)
      void navigate(location.pathname, { replace: true, state: null })
    setNotice('')
  }, [planId, editRequested])
  useEffect(() => {
    if (error && !deleting) feedback.current?.focus()
  }, [error, deleting])
  useEffect(() => {
    if (!deleted || deleting) return
    // Closing the confirmation pops its own history entry before replacing the deleted detail.
    let cancelled = false
    void waitForSheetCleanup().then(() => {
      if (!cancelled) void navigate('/collections/travel', { replace: true })
    })
    return () => {
      cancelled = true
    }
  }, [deleted, deleting, navigate])
  async function execute(op: Operation, generate = false) {
    let saved: Travel | undefined
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    setGenerating(generate)
    setError('')
    setNotice('')
    try {
      const result = await sendOperation(op)
      setPending(null)
      if ('id' in result && op.method !== 'DELETE' && !op.path.endsWith('/packing')) {
        saved = result
        localStorage.removeItem(`wardrobe.travel.draft:${op.method === 'POST' ? 'new' : saved.id}`)
        cache.setQueryData(['travel', saved.id], saved)
        void cache.invalidateQueries({ queryKey: ['travel-list'], refetchType: 'none' })
        // Only an explicit combined action can start a job. Restoring a save never does.
        if (activePage.current !== location.key) return true
        if (generate) {
          const accepted = await sendOperation(
            operation(`/travel-plans/${saved.id}/generate`, { expected_version: saved.version }),
          )
          if ('job_id' in accepted)
            cache.setQueryData(['travel', saved.id], { ...saved, current_job_id: accepted.job_id })
        }
        void cache.invalidateQueries({ queryKey: ['travel', saved.id] })
        if (activePage.current === location.key)
          void navigate(`/collections/travel/${saved.id}`, { replace: editRequested })
        return true
      }
      if (op.method === 'DELETE' && 'id' in result) {
        setDeletedId(result.id)
        setDeleting(false)
        cache.removeQueries({ queryKey: ['travel', result.id], exact: true })
        await cache.invalidateQueries({ queryKey: ['travel-list'] })
        return true
      }
      if ('id' in result) cache.setQueryData(['travel', result.id], result)
      else await cache.invalidateQueries({ queryKey: ['travel'] })
      void cache.invalidateQueries({ queryKey: ['travel-list'], refetchType: 'none' })
      if ('wear_record_id' in result) {
        await cache.invalidateQueries({ queryKey: ['wears'] })
        await cache.invalidateQueries({ queryKey: ['history'] })
        setNotice('已记录到穿着日历。')
      }
      return true
    } catch (e) {
      const message = e instanceof Error ? e.message : '操作失败，请重试'
      setPending(pendingOperation())
      if (saved && activePage.current === location.key) {
        const travelError = '行程已保存。搭配生成未确认，' + message
        setError(travelError)
        void navigate(`/collections/travel/${saved.id}`, {
          replace: editRequested,
          state: { travelError },
        })
      } else setError(message)
      return false
    } finally {
      setBusy(false)
      setGenerating(false)
      lock.current = false
    }
  }
  const blocked = busy || !!pending || deleted
  const failure = job.data?.status === 'failed' ? job.data.error?.code : undefined
  const repeatLimit = failure === 'TRAVEL_REPEAT_LIMIT'
  const needClothes = failure === 'INSUFFICIENT_WARDROBE'
  const empty = !planId && list.isSuccess && list.data.pages[0]?.length === 0
  const editing = (editRequested && (!planId || (!!plan.data && !running))) || (empty && !pending)
  const changed =
    plan.data?.revision &&
    JSON.stringify(plan.data.draft) !== JSON.stringify(plan.data.revision.request)
  const backTo =
    editRequested && planId
      ? `/collections/travel/${planId}`
      : planId || (editRequested && !empty)
        ? '/collections/travel'
        : '/collections'
  const backLabel =
    backTo === '/collections'
      ? '返回穿搭记录'
      : editRequested && planId
        ? '返回旅行计划'
        : '返回全部旅行计划'
  return (
    <section className="travel-page subpage">
      <PageHeader
        title={editing && planId ? '编辑行程' : (plan.data?.draft.name ?? '旅行胶囊衣橱')}
        backTo={backTo}
        backLabel={backLabel}
        backInHistory={editRequested && !!location.state?.travelEditor}
      />
      {(error || notice) && (
        <p
          tabIndex={-1}
          ref={feedback}
          role={error ? 'alert' : 'status'}
          className={error ? 'error' : 'notice'}
        >
          {error || notice}
        </p>
      )}
      {pending && !busy && (
        <div className="notice">
          <h2>上次操作结果尚未确认</h2>
          <p>重发可继续上次操作，不会重复保存或生成。</p>
          <div className="actions">
            <Button disabled={busy} onClick={() => void execute(pending)}>
              重发原操作
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={async () => {
                const result = planId ? await plan.refetch() : await list.refetch()
                if (result.error) {
                  setError('读取失败，上次操作已保留，请重试。')
                  return
                }
                forgetOperation()
                setError('')
                setPending(null)
                setNotice('状态已更新，请核对。')
              }}
            >
              读取状态并结束恢复
            </Button>
          </div>
        </div>
      )}
      {planId && plan.isPending && !deleted && <p role="status">正在读取计划…</p>}
      {planId && plan.error && (
        <p role="alert">
          {plan.error.message}
          <Button onClick={() => void plan.refetch()}>重试读取计划</Button>
        </p>
      )}
      {!planId && !editing && (
        <>
          {!list.isPending && !pending && (
            <Button
              disabled={blocked}
              onClick={() => setParams({ edit: '1' }, { state: { travelEditor: true } })}
            >
              <Plus size={18} aria-hidden="true" />
              {localStorage.getItem('wardrobe.travel.draft:new')
                ? '继续未完成的行程'
                : '新建旅行计划'}
            </Button>
          )}
          {list.isPending && <p role="status">正在读取旅行计划…</p>}
          {list.error && (
            <p role="alert">
              {list.error.message}
              <Button onClick={() => void list.refetch()}>重试列表</Button>
            </p>
          )}
          <div className="travel-list">
            {list.data?.pages.flat().map((p) => (
              <article key={p.id} className="panel travel-list-card">
                <Link className="trip-open" to={`/collections/travel/${p.id}`}>
                  {p.revision && (
                    <div className="trip-thumbs">
                      {p.packing
                        .slice(0, 4)
                        .map(
                          (item) =>
                            item.item.image_url && (
                              <img
                                key={item.garment_id}
                                src={item.item.image_url}
                                alt=""
                                loading="lazy"
                              />
                            ),
                        )}
                    </div>
                  )}
                  <h2>{p.draft.name}</h2>
                  <p>
                    {p.draft.days[0].date} — {p.draft.days.at(-1)?.date}
                  </p>
                </Link>
                {p.revision ? (
                  <Link className="trip-pack-link" to={`/collections/travel/${p.id}?view=packing`}>
                    <span>行李清单</span>
                    <span>
                      已收拾 {p.packing.filter((i) => i.packed).length} / {p.packing.length} 件 →
                    </span>
                  </Link>
                ) : (
                  <span className="muted">已保存 · 待生成搭配</span>
                )}
              </article>
            ))}
          </div>
          {list.hasNextPage && (
            <Button disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
              更多计划
            </Button>
          )}
        </>
      )}
      {editing && (
        <TravelEditor
          key={planId ?? 'new'}
          id={planId ?? 'new'}
          value={plan.data?.draft}
          version={plan.data?.version}
          busy={blocked}
          generating={generating}
          focusRepeat={!!location.state?.focusRepeat}
          onSave={async (data, generate, version) => {
            await execute(
              operation(
                `/travel-plans${planId ? `/${planId}` : ''}`,
                planId ? { ...data, expected_version: version } : data,
                planId ? 'PATCH' : 'POST',
              ),
              generate,
            )
          }}
        />
      )}
      {plan.data && !editing && !deleted && (
        <TravelResults
          key={plan.data.id}
          plan={plan.data}
          changed={!!changed}
          busy={blocked || running}
          submitting={busy}
          onAction={(action, body) => execute(operation(`/travel-plans/${planId}/${action}`, body))}
        >
          <TravelSummary
            draft={plan.data.draft}
            disabled={blocked || running}
            onEdit={() => setParams({ edit: '1' }, { state: { travelEditor: true } })}
          >
            {plan.data.revision && !changed && !running && (
              <Button
                disabled={blocked}
                variant="outline"
                onClick={() =>
                  void execute(
                    operation(`/travel-plans/${planId}/generate`, {
                      expected_version: plan.data!.version,
                    }),
                  )
                }
              >
                重新生成完整计划
              </Button>
            )}
            <Button
              variant="outline"
              className="trip-delete button-danger"
              disabled={blocked || running}
              ref={deleteTrigger}
              onClick={() => setDeleting(true)}
            >
              删除计划
            </Button>
          </TravelSummary>
          {job.data && ['failed', 'interrupted', 'cancelled'].includes(job.data.status) && (
            <p role="alert" className="notice">
              {job.data.error?.message ?? '任务已取消'}。
              {plan.data.revision ? '已保留原方案。' : '行程已保存。'}
            </p>
          )}
          {!running && (!plan.data.revision || changed || repeatLimit || needClothes) && (
            <div className="action-grid">
              {repeatLimit && (
                <Button
                  disabled={blocked}
                  onClick={() =>
                    setParams({ edit: '1' }, { state: { travelEditor: true, focusRepeat: true } })
                  }
                >
                  调整重复穿设置
                </Button>
              )}
              {needClothes && (
                <Link className="button button-primary" to="/wardrobe">
                  查看衣橱
                </Link>
              )}
              {(!plan.data.revision || changed) && (
                <Button
                  variant={repeatLimit || needClothes ? 'outline' : 'default'}
                  disabled={blocked}
                  onClick={() =>
                    void execute(
                      operation(`/travel-plans/${planId}/generate`, {
                        expected_version: plan.data!.version,
                      }),
                    )
                  }
                >
                  {changed ? '按新行程重新生成' : '生成旅行计划'}
                </Button>
              )}
            </div>
          )}
          {running && (
            <div role="status" className="notice">
              {job.error ? '正在重新连接，不会重复生成。' : '正在规划或核对行程…'}
              <Button
                variant="outline"
                disabled={busy || job.data?.status === 'cancel_requested'}
                onClick={async () => {
                  setBusy(true)
                  try {
                    await cancelJob(plan.data!.current_job_id!)
                    await job.refetch()
                  } catch (e) {
                    setError(e instanceof Error ? e.message : '取消失败')
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                取消本次任务
              </Button>
            </div>
          )}
        </TravelResults>
      )}
      <Sheet
        finalFocus={deleteTrigger}
        title="删除旅行计划？"
        open={deleting}
        onOpenChange={(open) => {
          if (!busy) setDeleting(open)
        }}
      >
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <p>删除后，已记录的穿着和图片仍保留。</p>
        <SheetFooter>
          <Button variant="outline" disabled={busy} onClick={() => setDeleting(false)}>
            保留计划
          </Button>
          <Button
            className="button-danger"
            disabled={blocked}
            onClick={() =>
              void execute(
                operation(
                  `/travel-plans/${planId}`,
                  { expected_version: plan.data!.version },
                  'DELETE',
                ),
              )
            }
          >
            {busy ? '正在删除…' : '确认删除计划'}
          </Button>
        </SheetFooter>
      </Sheet>
    </section>
  )
}
