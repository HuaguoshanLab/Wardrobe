import { Plus, Shirt } from 'lucide-react'
import { ReviewOverview } from './review-overview'
import './workflow.css'
import './review-design.css'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/ui/button'
import { Sheet } from '../../components/ui/sheet'
import { PageHeader } from '../../components/ui/page-header'
import { api } from '../../lib/http'
import { operationId } from '../../lib/id'
import { getBatch, batchPollInterval, acceptedSchema, rowSchema, type ImportRow } from './api'
import { getTaxonomy } from '../wardrobe'
import { RowEditor } from './row-editor'
import { ReviewRow } from './review-row'
import { useConfirmation } from './confirmation'

type Filter = 'pending' | 'invalid' | 'confirmed' | 'all'
export function ReviewPage() {
  const { id } = useParams()
  return <ReviewBatch key={id} id={id!} />
}
function ReviewBatch({ id }: { id: string }) {
  const fromUpload = useLocation().state?.fromUpload === true
  const client = useQueryClient()
  const taxonomy = useQuery({ queryKey: ['taxonomies'], queryFn: getTaxonomy })
  const [selected, setSelected] = useState<string[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [preview, setPreview] = useState<ImportRow | null>(null)
  const [filter, setFilter] = useState<Filter>('pending')
  const [actionTarget, setActionTarget] = useState<{ row: ImportRow; step: string } | null>(null)
  const query = useQuery({
    queryKey: ['import', id],
    queryFn: () => getBatch(id),
    refetchInterval: (query) => batchPollInterval(query.state.data),
  })
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['import', id] })
    void client.invalidateQueries({ queryKey: ['garments'] })
  }
  const confirm = useConfirmation(
    id,
    query.data?.rows ?? [],
    () => {
      setSelected([])
      refresh()
    },
    taxonomy.data?.fields ?? {},
  )
  const outcome = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!confirm.result?.rows.some((row) => row.status === 'version_conflict')) return
    outcome.current?.focus({ preventScroll: true })
    outcome.current?.scrollIntoView({ block: 'start' })
  }, [confirm.result])
  const action = useMutation({
    mutationFn: async ({ row, step }: { row: ImportRow; step: string }) => {
      if (step === 'skip')
        return api(`/imports/${id}/rows/${row.id}`, rowSchema, {
          method: 'PATCH',
          body: JSON.stringify({ expected_version: row.version, changes: {}, skip: true }),
        })
      const storageKey = `wardrobe.retry.${row.id}.${step}`
      const key = localStorage.getItem(storageKey) ?? operationId()
      localStorage.setItem(storageKey, key)
      const result = await api(`/imports/${id}/rows/${row.id}/retry`, acceptedSchema, {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({ step }),
      })
      localStorage.removeItem(storageKey)
      return result
    },
    onSuccess: () => {
      setActionTarget(null)
      refresh()
    },
  })
  const complete =
    !!query.data?.rows.length &&
    !batchPollInterval(query.data) &&
    query.data.rows.every((row) => row.row_status === 'confirmed' || row.row_status === 'skipped')
  useEffect(() => {
    if (
      complete &&
      query.isSuccess &&
      !confirm.blocked &&
      localStorage.getItem('wardrobe.recentImport') === id
    ) {
      localStorage.removeItem('wardrobe.recentImport')
    }
  }, [complete, query.isSuccess, confirm.blocked, id])
  if (!query.data)
    return (
      <section>
        <PageHeader
          title="审核衣服"
          backTo="/imports"
          backInHistory={fromUpload}
          backLabel="返回录入入口"
        />
        <div className="panel">
          <p role={query.isError ? 'alert' : 'status'}>
            {query.error?.message ?? '正在读取本批衣服…'}
          </p>
          {query.isError && <Button onClick={() => void query.refetch()}>重新读取</Button>}
        </div>
      </section>
    )
  const batch = query.data
  const multiple = batch.rows.length > 1
  const counts = {
    ready: batch.rows.filter((row) => row.row_status === 'ready').length,
    invalid: batch.rows.filter((row) => row.row_status === 'invalid').length,
    confirmed: batch.rows.filter((row) => row.row_status === 'confirmed').length,
    skipped: batch.rows.filter((row) => row.row_status === 'skipped').length,
  }
  const processing = !!batchPollInterval(batch)
  const activeFilter = complete
    ? filter === 'confirmed' && counts.confirmed
      ? 'confirmed'
      : 'all'
    : (filter === 'invalid' && !counts.invalid) || (filter === 'confirmed' && !counts.confirmed)
      ? 'pending'
      : filter
  const visible = batch.rows.filter(
    (row) =>
      activeFilter === 'all' ||
      (activeFilter === 'pending' && ['ready', 'invalid'].includes(row.row_status)) ||
      row.row_status === activeFilter,
  )
  const selectedRows = batch.rows.filter(
    (row) => selected.includes(row.id) && row.row_status === 'ready',
  )
  const readyVisible = visible.filter((row) => row.row_status === 'ready')
  const hasSelection = selected.length > 0
  const confirmationRows = hasSelection ? selectedRows : readyVisible
  const allSelected =
    readyVisible.length > 0 && readyVisible.every((row) => selected.includes(row.id))
  const clearSelection = allSelected || readyVisible.length < 2
  const active = batch.rows.find((row) => row.id === editing)
  const next =
    active &&
    batch.rows
      .slice(batch.rows.indexOf(active) + 1)
      .find((row) => !['confirmed', 'skipped'].includes(row.row_status))
  const busy = confirm.blocked || action.isPending
  return (
    <section className="import-review">
      <PageHeader
        title="审核衣服"
        backTo="/imports"
        backInHistory={fromUpload}
        backLabel="返回录入入口"
      />
      <ReviewOverview batch={batch} processing={processing} complete={complete} />
      {batch.job_error && (
        <p role="alert" className="error">
          {batch.job_error}。已有单品仍可核对；源文件问题请修正后重新上传。
        </p>
      )}
      {query.isError && (
        <div className="notice">
          <p role="alert">进度读取失败，当前为上次结果。</p>
          <Button onClick={() => void query.refetch()}>重试读取</Button>
        </div>
      )}
      {complete && (
        <div className="panel import-complete">
          <h2>本批已处理完毕</h2>
          <p>
            已入库 {counts.confirmed} 件{counts.skipped > 0 && '，已移除 ' + counts.skipped + ' 件'}
            。
          </p>
          <div className="actions">
            <Link className="button button-primary" to="/wardrobe" state={{ showNewest: true }}>
              <Shirt size={17} aria-hidden="true" />
              查看衣橱
            </Link>
            <Link className="button button-outline" to="/imports">
              <Plus size={17} aria-hidden="true" />
              继续录入
            </Link>
          </div>
        </div>
      )}
      {confirm.feedback}
      {confirm.result &&
        (!complete ||
          confirm.result.rows.some((r) => ['version_conflict', 'invalid'].includes(r.status))) && (
          <div className="notice import-confirm-result" role="status" tabIndex={-1} ref={outcome}>
            <p>
              本次确认：
              {
                confirm.result.rows.filter((row) =>
                  ['confirmed', 'already_confirmed'].includes(row.status),
                ).length
              }{' '}
              件已入库。
            </p>
            {confirm.recheck.length > 0 && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => confirm.open(confirm.recheck)}
              >
                重新核对 {confirm.recheck.length} 件
              </Button>
            )}
            {confirm.result.rows
              .filter((row) => ['invalid', 'version_conflict'].includes(row.status))
              .map((row) => (
                <p key={row.row_id}>
                  第 {batch.rows.find((item) => item.id === row.row_id)?.row_number} 行：
                  {row.status === 'version_conflict'
                    ? '内容已更新，请重新核对'
                    : row.errors.join('；')}
                </p>
              ))}
          </div>
        )}
      {multiple && (!complete || (counts.confirmed > 0 && counts.skipped > 0)) && (
        <div className="import-filters" role="group" aria-label="审核状态筛选">
          {(
            [
              ['pending', '待审核', counts.ready + counts.invalid],
              ['invalid', '需处理', counts.invalid],
              ['confirmed', '已入库', counts.confirmed],
              ['all', '全部', batch.rows.length],
            ] as const
          )
            .filter(([value, , count]) => count > 0 || value === 'all')
            .map(([value, label, count]) => (
              <button
                key={value}
                aria-label={label}
                aria-pressed={activeFilter === value}
                onClick={() => setFilter(value)}
              >
                {label} <span aria-hidden="true">{count}</span>
              </button>
            ))}
        </div>
      )}
      {!visible.length ? (
        <div className="panel">
          <p>
            {processing
              ? '正在准备审核内容…'
              : filter === 'pending'
                ? '没有待审核单品。'
                : '此分类暂无单品。'}
          </p>
          {!!batch.rows.length && (
            <Button variant="outline" onClick={() => setFilter('all')}>
              查看全部
            </Button>
          )}
          {!batch.rows.length && !processing && (
            <Link className="text-link" to="/imports" state={{ importSource: batch.source }}>
              修正文件后重新上传
            </Link>
          )}
        </div>
      ) : (
        <div className="review-table-wrap">
          <table className="review-table">
            <thead>
              <tr>
                <th>{multiple ? '选择 / 行号' : '行号'}</th>
                <th>图片</th>
                <th>单品</th>
                <th>审核状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <ReviewRow
                  key={row.id}
                  row={row}
                  source={batch.source}
                  fields={taxonomy.data?.fields ?? {}}
                  selected={selectedRows.some((item) => item.id === row.id)}
                  busy={busy}
                  onSelect={
                    multiple
                      ? (checked) =>
                          setSelected(
                            checked
                              ? [...selected, row.id]
                              : selected.filter((value) => value !== row.id),
                          )
                      : undefined
                  }
                  onPreview={() => setPreview(row)}
                  onEdit={() => setEditing(row.id)}
                  onConfirm={() => confirm.open([row])}
                  onAction={(step) => {
                    action.reset()
                    setActionTarget({ row, step })
                  }}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {multiple && !complete && (readyVisible.length > 0 || hasSelection) && (
        <div className="import-confirm-bar">
          <div className="import-selection-status">
            <span aria-live="polite">
              {selectedRows.length
                ? `已选 ${selectedRows.length} 件`
                : hasSelection
                  ? '所选单品已变化'
                  : readyVisible.length + ' 件可入库'}
            </span>
            {!clearSelection && hasSelection && (
              <button
                type="button"
                className="text-link"
                disabled={busy}
                onClick={() => setSelected([])}
              >
                取消选择
              </button>
            )}
          </div>
          {(readyVisible.length > 1 || hasSelection) && (
            <Button
              variant="outline"
              disabled={busy}
              aria-pressed={clearSelection}
              onClick={() => setSelected(clearSelection ? [] : readyVisible.map((row) => row.id))}
            >
              {clearSelection ? '取消选择' : '选择本页待确认'}
            </Button>
          )}
          <Button
            disabled={busy || !confirmationRows.length}
            onClick={() => confirm.open(confirmationRows)}
          >
            {hasSelection ? '确认选中' : '批量核对'}（{confirmationRows.length}）
          </Button>
        </div>
      )}
      {!complete && (
        <details className="import-help">
          <summary>审核与识别说明</summary>
          <p>图片和品类必填。Excel 原值优先，AI 预填需核对。识别或去背景失败仍可手动入库。</p>
        </details>
      )}
      {active && (
        <RowEditor
          key={active.id}
          batchId={id}
          row={active}
          onNext={next ? () => setEditing(next.id) : undefined}
          onClose={() => setEditing(null)}
        />
      )}
      <Sheet
        title={preview?.draft.name || '单品图片'}
        open={!!preview}
        onOpenChange={(open) => {
          if (!open) setPreview(null)
        }}
      >
        {preview?.image_url && (
          <img
            className="import-preview-large"
            src={preview.image_url}
            alt={preview.draft.name || preview.filename}
          />
        )}
      </Sheet>
      {confirm.panels}
      <Sheet
        title={actionTarget?.step === 'skip' ? '移除此行？' : '重试处理？'}
        open={!!actionTarget}
        onOpenChange={(open) => {
          if (!open && !action.isPending) setActionTarget(null)
        }}
      >
        <p>
          第 {actionTarget?.row.row_number} 行 ·{' '}
          {actionTarget?.row.draft.name || actionTarget?.row.filename}
        </p>
        <p>
          {actionTarget?.step === 'skip'
            ? '这件将移出审核，不会入库。已入库单品不受影响。'
            : actionTarget?.step === 'analysis'
              ? '重新识别可能再次计费，手动修改会保留。'
              : '仅重试这个处理步骤，已完成的其他步骤保留。'}
        </p>
        {action.error && (
          <p role="alert" className="error">
            {action.error.message}
          </p>
        )}
        <div className="actions">
          <Button
            variant="outline"
            disabled={action.isPending}
            onClick={() => setActionTarget(null)}
          >
            暂不操作
          </Button>
          <Button
            disabled={action.isPending}
            onClick={() => actionTarget && action.mutate(actionTarget)}
          >
            {action.isPending
              ? '正在提交…'
              : actionTarget?.step === 'skip'
                ? '确认移除'
                : '确认重试'}
          </Button>
        </div>
      </Sheet>
    </section>
  )
}
