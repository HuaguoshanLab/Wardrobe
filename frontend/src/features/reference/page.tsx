import { useEffect, useState } from 'react'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from 'react-router'
import { Expand, Pencil, RefreshCw } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { PageHeader } from '../../components/ui/page-header'
import { StepProgress } from '../../components/ui/step-progress'
import { waitForSheetCleanup } from '../../components/ui/sheet-history'
import { Sheet, SheetFooter } from '../../components/ui/sheet'
import { useOperation } from '../../lib/use-operation'
import {
  cancelJob,
  getJob,
  getReference,
  getReferences,
  terminal,
  referenceSchema,
  type Reference,
} from './api'
import { ReferenceUpload } from './upload'
import { ReferenceEditor, readDraft } from './editor'
import { PreviousReferenceResults, ReferenceGenerate, ReferenceResults } from './results'
import { AnalysisSheet } from './analysis-sheet'
import { GarmentImage } from '../wardrobe'
import './reference.css'

export function ReferencePage() {
  const { refId } = useParams()
  const navigate = useNavigate()
  const cache = useQueryClient()
  const [deleting, setDeleting] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  const [editing, setEditing] = useState(false)
  const [dirty, setDirty] = useState(() => !!refId && !!readDraft(refId))
  const [cancelError, setCancelError] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const reference = useQuery({
    queryKey: ['reference', refId],
    queryFn: () => getReference(refId!),
    enabled: !!refId,
  })
  const row = reference.data
  const list = useInfiniteQuery({
    queryKey: ['references'],
    queryFn: ({ pageParam }) => getReferences(pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.length === 20 ? pages.length * 20 : undefined),
    enabled: !refId,
  })
  const job = useQuery({
    queryKey: ['reference-job', row?.current_job_id],
    queryFn: () => getJob(row!.current_job_id!),
    enabled: !!row?.current_job_id,
    refetchInterval: (q) => (terminal(q.state.data?.status) ? false : 1500),
  })
  const running = !!row?.current_job_id && !terminal(job.data?.status)
  useEffect(() => {
    if (terminal(job.data?.status)) {
      void cache.invalidateQueries({ queryKey: ['reference', refId] })
      void cache.invalidateQueries({ queryKey: ['references'] })
    }
  }, [job.data?.status, job.data?.id, cache, refId])
  useEffect(() => {
    setDirty(!!refId && !!readDraft(refId))
    setEditing(false)
    setAnalyzing(false)
    setDeleting(false)
    setCancelError('')
  }, [refId])
  const op = useOperation('reference', (value, path, method) => {
    setAnalyzing(false)
    const target = path.split('/')[2]
    if (method === 'PATCH') {
      const confirmed = referenceSchema.parse(value)
      localStorage.removeItem(`wardrobe.reference.draft:${target}`)
      cache.setQueryData<Reference>(['reference', target], (latest) =>
        latest && latest.version > confirmed.version ? latest : confirmed,
      )
      setEditing(false)
      setDirty(false)
    }
    if (method === 'DELETE') {
      localStorage.removeItem(`wardrobe.reference.draft:${target}`)
      setDeleting(false)
      void waitForSheetCleanup().then(() => navigate('/collections/reference', { replace: true }))
    }
  })
  const blocked = op.busy || running || cancelling
  const reviewing = !!row?.analysis && (!row.confirmed || !row.clues.length || dirty || editing)
  const hasResults = !!row?.revision_ids.length
  const pendingId = op.pending?.path.split('/')[2]
  const analyzingJob = job.data?.kind === 'reference_analyze' || !row?.analysis
  const version = { expected_version: row?.version ?? 1 }
  const outcome = job.data?.result
  const noMatch =
    job.data?.status === 'succeeded' &&
    outcome?.no_match &&
    (outcome.reference_version == null || outcome.reference_version === row?.version)
      ? outcome
      : undefined
  return (
    <section className="reference-page subpage">
      <PageHeader
        title="参考图搭配"
        backTo={refId ? '/collections/reference' : '/collections'}
        backLabel={refId ? '返回全部参考图' : '返回穿搭记录'}
      />
      {op.error && !analyzing && !deleting && (
        <p role="alert" className="error">
          {op.error.message}
        </p>
      )}
      {op.pending && !op.sending && (
        <div className="notice">
          {pendingId && pendingId !== refId ? (
            <Link className="text-link" to={`/collections/reference/${pendingId}`}>
              查看上次未完成的操作
            </Link>
          ) : (
            <>
              <p>上次操作结果待确认，重发不会重复调用。</p>
              <div className="actions">
                <Button onClick={op.resend}>重发原操作</Button>
                <Button
                  variant="outline"
                  onClick={async () => {
                    const result = refId ? await reference.refetch() : await list.refetch()
                    if (!result.error) op.discard()
                  }}
                >
                  读取状态并结束恢复
                </Button>
              </div>
            </>
          )}
        </div>
      )}
      {!refId && (
        <>
          <ReferenceUpload
            blocked={op.busy}
            onUploaded={(ref, analyze) => {
              cache.setQueryData(['reference', ref.id], ref)
              void cache.invalidateQueries({ queryKey: ['references'], refetchType: 'none' })
              if (analyze)
                op.send(`/references/${ref.id}/analyze`, 'POST', { expected_version: ref.version })
              void navigate(`/collections/reference/${ref.id}`)
            }}
          />
          {list.isPending && <p role="status">正在读取参考图…</p>}
          {list.error && (
            <p role="alert">
              {list.error.message}
              <Button onClick={() => void list.refetch()}>重试列表</Button>
            </p>
          )}
          {!!list.data?.pages[0].length && (
            <>
              <h2>我的参考图</h2>
              <div className="reference-list">
                {list.data.pages.flat().map((r) => (
                  <Link key={r.id} className="panel" to={`/collections/reference/${r.id}`}>
                    <GarmentImage src={r.image_url} alt="已保存的参考图" retry={false} />
                    <strong>
                      {readDraft(r.id)
                        ? '继续编辑'
                        : !r.analysis
                          ? '查看参考图'
                          : !r.confirmed || !r.clues.length
                            ? '核对单品'
                            : r.revision_ids.length
                              ? `查看 ${r.revision_ids.length} 套搭配`
                              : '查看已确认单品'}
                    </strong>
                  </Link>
                ))}
              </div>
            </>
          )}
          {list.hasNextPage && (
            <Button disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
              更多参考图
            </Button>
          )}
        </>
      )}
      {refId && reference.isPending && <p role="status">正在读取参考记录…</p>}
      {refId && reference.error && !deleting && (
        <p role="alert">
          {reference.error.message}
          <Button onClick={() => void reference.refetch()}>重试读取</Button>
        </p>
      )}
      {row && (
        <>
          {(!hasResults || reviewing) && (
            <StepProgress
              label="参考图搭配进度"
              steps={['分析图片', '核对单品', '生成搭配']}
              current={!row.analysis ? 0 : reviewing ? 1 : 2}
            />
          )}
          <div className="ref-source" data-compact={!!row.analysis}>
            <Sheet
              title="查看参考图"
              trigger={
                <button type="button" aria-label="放大参考图" className="ref-enlarge">
                  <GarmentImage
                    key={row.id}
                    src={row.image_url}
                    alt="本次穿搭参考图"
                    retry={false}
                  />
                  <Expand aria-hidden="true" size={16} />
                </button>
              }
            >
              <GarmentImage
                src={row.image_url}
                alt="放大的穿搭参考图"
                className="reference-photo"
              />
            </Sheet>
            {row.analysis && (
              <div>
                <strong>
                  {row.provider_mode === 'fake' ? '模拟结果 · ' : ''}
                  {reviewing ? '参考原图' : `已确认 ${row.clues.length} 件单品`}
                </strong>
                {reviewing ? (
                  <small>点图放大对照</small>
                ) : (
                  !running && (
                    <button
                      className="ref-text"
                      disabled={blocked}
                      onClick={() => setEditing(true)}
                    >
                      <Pencil size={15} aria-hidden="true" />
                      修改单品
                    </button>
                  )
                )}
              </div>
            )}
          </div>
          {op.sending && !analyzing && !deleting && <p role="status">正在提交…</p>}
          {running && (
            <div role="status" className="notice ref-heading">
              <p>
                {job.error
                  ? '正在恢复连接…'
                  : job.data?.status === 'cancel_requested'
                    ? '正在取消…'
                    : analyzingJob
                      ? '正在识别图中单品…'
                      : '正在从衣橱搭配…'}
              </p>
              <Button
                variant="outline"
                disabled={cancelling || job.data?.status === 'cancel_requested'}
                onClick={async () => {
                  setCancelling(true)
                  setCancelError('')
                  try {
                    await cancelJob(row.current_job_id!)
                    await job.refetch()
                  } catch (e) {
                    setCancelError(e instanceof Error ? e.message : '取消失败')
                  } finally {
                    setCancelling(false)
                  }
                }}
              >
                取消任务
              </Button>
            </div>
          )}
          {cancelError && <p role="alert">{cancelError}</p>}
          {job.data?.error && (
            <p role="alert" className="error">
              {job.data.error.message}。再次提交可能计费。
            </p>
          )}
          {job.data?.status === 'cancelled' && <p role="status">任务已取消，原结果保留。</p>}
          {!running && !row.analysis && !op.busy && (
            <Button onClick={() => setAnalyzing(true)}>分析参考图</Button>
          )}
          {!running && reviewing && (
            <>
              {row.analysis?.subject !== 'single' && !row.clues.length && (
                <p className="notice">没能确定要参考哪位，请选单品或裁剪后重新上传。</p>
              )}
              <ReferenceEditor
                key={`${row.id}:${row.version}`}
                value={row}
                busy={blocked}
                onDirty={setDirty}
                onClose={row.confirmed && row.clues.length ? () => setEditing(false) : undefined}
                onSave={(clues, expected_version) =>
                  op.send(`/references/${row.id}`, 'PATCH', { clues, expected_version })
                }
              />
            </>
          )}
          {!running &&
            !reviewing &&
            row.confirmed &&
            !!row.clues.length &&
            (!hasResults || noMatch) && (
              <ReferenceGenerate
                noMatch={noMatch}
                disabled={blocked}
                onGenerate={() => op.send(`/references/${row.id}/generate`, 'POST', version)}
              />
            )}
          {hasResults &&
            (reviewing || noMatch || running ? (
              <PreviousReferenceResults key={row.id} value={row} />
            ) : (
              <ReferenceResults
                value={row}
                regenerate={
                  <Button
                    variant="outline"
                    className="button-soft"
                    disabled={blocked}
                    onClick={() => op.send(`/references/${row.id}/generate`, 'POST', version)}
                  >
                    <RefreshCw size={17} aria-hidden="true" />
                    重新生成近似搭配
                  </Button>
                }
              />
            ))}
          {!running && !dirty && (
            <details className="ref-tools">
              <summary>管理参考图</summary>
              <div className="actions">
                {row.analysis && (
                  <Button disabled={blocked} variant="outline" onClick={() => setAnalyzing(true)}>
                    重新分析参考图
                  </Button>
                )}
                <Button
                  variant="outline"
                  className="button-danger"
                  disabled={blocked}
                  onClick={() => setDeleting(true)}
                >
                  删除参考记录
                </Button>
              </div>
            </details>
          )}
        </>
      )}
      <AnalysisSheet
        open={analyzing}
        onClose={() => setAnalyzing(false)}
        busy={op.sending}
        disabled={blocked}
        repeat={!!row?.analysis}
        error={op.error?.message}
        onConfirm={() => op.send(`/references/${refId}/analyze`, 'POST', version)}
      />
      <Sheet
        title="删除参考记录？"
        open={deleting}
        onOpenChange={(v) => {
          if (!op.sending) setDeleting(v)
        }}
      >
        <p>删除后无法再打开参考图，原图、备份和已保存搭配仍保留。</p>
        {op.error && <p role="alert">{op.error.message}</p>}
        <SheetFooter>
          <Button variant="outline" disabled={op.sending} onClick={() => setDeleting(false)}>
            保留参考图
          </Button>
          <Button
            className="button-danger"
            disabled={blocked}
            onClick={() => op.send(`/references/${refId}`, 'DELETE', version)}
          >
            {op.sending ? '正在删除…' : '确认删除参考记录'}
          </Button>
        </SheetFooter>
      </Sheet>
    </section>
  )
}
