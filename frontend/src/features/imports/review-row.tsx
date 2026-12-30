import { Link } from 'react-router'
import { Button } from '../../components/ui/button'
import { statusLabel, type ImportRow } from './api'

export function needsSourceFix(
  row: Pick<ImportRow, 'image_asset_id' | 'conversion_status' | 'processing_errors'>,
) {
  return (
    !!row.processing_errors.structure || (!row.image_asset_id && row.conversion_status === 'failed')
  )
}
export function ReviewRow({
  row,
  source,
  fields,
  selected,
  busy,
  onSelect,
  onEdit,
  onPreview,
  onConfirm,
  onAction,
}: {
  row: ImportRow
  source: string
  fields: Record<string, Record<string, string>>
  selected: boolean
  busy: boolean
  onSelect?: (checked: boolean) => void
  onPreview: () => void
  onEdit: () => void
  onConfirm: () => void
  onAction: (step: string) => void
}) {
  const finalized = ['confirmed', 'skipped'].includes(row.row_status)
  const sourceFix = !finalized && needsSourceFix(row)
  const sourceIssue = row.processing_errors.structure
  const detailErrors = Object.entries(row.processing_errors).filter(([key, value]) => {
    if (finalized) return true
    if (sourceFix) return key !== 'structure'
    return !row.validation_errors.includes(String(value))
  })
  return (
    <tr data-selected={selected || undefined}>
      <td>
        {onSelect ? (
          <label>
            <input
              type="checkbox"
              aria-label={`选择第 ${row.row_number} 行`}
              checked={selected}
              disabled={row.row_status !== 'ready' || busy}
              onChange={(event) => onSelect(event.target.checked)}
            />
            第 {row.row_number} 行
          </label>
        ) : (
          <small>第 {row.row_number} 行</small>
        )}
      </td>
      <td>
        {row.image_url ? (
          <button
            className="import-image-button"
            type="button"
            onClick={onPreview}
            aria-label={`查看第 ${row.row_number} 行大图`}
          >
            <img className="row-image" src={row.image_url} alt={row.draft.name || row.filename} />
          </button>
        ) : (
          <span className="import-no-image">暂无可用图片</span>
        )}
      </td>
      <td>
        <strong>{row.draft.name || row.filename}</strong>
        <p>{fields.category?.[row.draft.category ?? ''] ?? row.draft.category ?? '品类未填写'}</p>
        {row.draft.subtype_name && <p>子类：{row.draft.subtype_name}</p>}
        <small>
          {[
            row.draft.seasons.map((value) => fields.seasons?.[value] ?? value).join(' / '),
            row.draft.availability === 'available' ? '可穿' : '暂不可用',
          ]
            .filter(Boolean)
            .join(' · ')}
        </small>
        {!finalized && row.analysis_source && (
          <p>
            <span className="badge">{row.analysis_source === 'fake' ? '模拟预填' : 'AI 预填'}</span>
          </p>
        )}
        {!finalized && row.analysis_notes.length > 0 && (
          <div className="import-uncertainty">
            {[...new Set(row.analysis_notes)].map((note) => (
              <p key={note}>{note}</p>
            ))}
          </div>
        )}
      </td>
      <td>
        <span className={`import-state import-state-${row.row_status}`}>
          {statusLabel[row.row_status]}
        </span>
        {sourceFix ? (
          <div className="import-source-fix">
            <p>{typeof sourceIssue === 'string' ? sourceIssue : '请更换无法读取的图片'}</p>
            <Link className="text-link" to="/imports" state={{ importSource: source }}>
              修正文件后重新上传
            </Link>
          </div>
        ) : (
          !finalized &&
          row.validation_errors.map((error, index) => (
            <p className="error" key={index}>
              {error}
            </p>
          ))
        )}
        {!finalized &&
          row.row_status === 'ready' &&
          ['failed', 'interrupted'].includes(row.analysis_status) && (
            <p className="muted">识别未完成，可核对属性后手工入库。</p>
          )}
        {!finalized &&
          row.row_status === 'ready' &&
          ['failed', 'interrupted'].includes(row.cutout_status) && (
            <p className="muted">去背景未完成，可使用原图。</p>
          )}
        {(detailErrors.length > 0 ||
          (finalized && row.analysis_notes.length > 0) ||
          [row.conversion_status, row.analysis_status, row.cutout_status].some(
            (s) => !['succeeded', 'not_requested'].includes(s),
          )) && (
          <details className="import-row-details">
            <summary>处理详情</summary>
            <p className="step-status">
              转换：{statusLabel[row.conversion_status] ?? row.conversion_status}
              <br />
              识别：{statusLabel[row.analysis_status] ?? row.analysis_status}
              <br />
              去背景：{statusLabel[row.cutout_status] ?? row.cutout_status}
            </p>
            {finalized && row.analysis_notes.map((note, index) => <p key={index}>{note}</p>)}
            {detailErrors.map(([step, error]) => (
              <p className="error" key={step}>
                {String(error)}
              </p>
            ))}
          </details>
        )}
      </td>
      <td>
        <div className="row-actions">
          {!finalized && (
            <>
              {!sourceFix && (
                <Button variant="outline" disabled={busy} onClick={onEdit}>
                  修改属性
                </Button>
              )}
              {row.row_status === 'ready' && (
                <Button disabled={busy} onClick={onConfirm}>
                  核对入库
                </Button>
              )}
              <details className="import-more">
                <summary>更多操作</summary>
                {!sourceFix &&
                  (['conversion', 'analysis', 'cutout'] as const)
                    .filter((step) =>
                      ['failed', 'interrupted', 'cancelled'].includes(row[`${step}_status`]),
                    )
                    .map((step) => (
                      <Button
                        key={step}
                        variant="outline"
                        disabled={busy}
                        onClick={() => onAction(step)}
                      >
                        重试
                        {step === 'conversion' ? '转换' : step === 'analysis' ? '识别' : '去背景'}
                      </Button>
                    ))}
                <Button variant="outline" disabled={busy} onClick={() => onAction('skip')}>
                  移除此行
                </Button>
              </details>
            </>
          )}
          {row.confirmed_garment_id && (
            <Link className="text-link" to={`/wardrobe/${row.confirmed_garment_id}`}>
              查看单品
            </Link>
          )}
        </div>
      </td>
    </tr>
  )
}
