import { StepProgress } from '../../components/ui/step-progress'
import './workflow.css'
import { z } from 'zod'
import { FileSpreadsheet, ImagePlus, Images, Upload } from 'lucide-react'
import { PageHeader } from '../../components/ui/page-header'
import { UploadGuidance } from './upload-guidance'
import { useRef, useState } from 'react'
import { wardrobeReturn } from '../wardrobe'
import { useNavigate, Link, useLocation } from 'react-router'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Button } from '../../components/ui/button'
import { api } from '../../lib/http'
import { operationId } from '../../lib/id'
import { getCapabilities } from '../system/api'
import { Sheet } from '../../components/ui/sheet'
import '../../components/ui/file-picker.css'
import { LeaveGuard } from '../../components/ui/leave-guard'
import { FilePreview, fileIdentity, fileSize, selectFiles } from './file-preview'
import { acceptedSchema } from './api'

const uploadOperationSchema = z.object({ signature: z.string(), key: z.string() })
function loadUpload() {
  try {
    return uploadOperationSchema.parse(
      JSON.parse(localStorage.getItem('wardrobe.upload') ?? 'null'),
    )
  } catch {
    return null
  }
}
export function ImportPage() {
  const { state } = useLocation()
  const [pending, setPending] = useState(loadUpload)
  const [discardUpload, setDiscardUpload] = useState(false)
  const [kind, setKind] = useState<'photos' | 'excel'>(() => {
    if (!pending) return state?.importSource === 'excel' ? 'excel' : 'photos'
    try {
      return JSON.parse(pending.signature).kind === 'excel' ? 'excel' : 'photos'
    } catch {
      return 'photos'
    }
  })
  const [files, setFiles] = useState<File[]>([])
  const [validation, setValidation] = useState('')
  const [switchTo, setSwitchTo] = useState<'photos' | 'excel' | null>(null)
  const accepted = useRef(false)
  const navigate = useNavigate()
  const origin = wardrobeReturn(state)
  const reviewState = { fromUpload: true }
  const capability = useQuery({ queryKey: ['capabilities'], queryFn: getCapabilities })
  const recognitionUnknown = capability.isPending || capability.isError || !capability.data
  const recent = localStorage.getItem('wardrobe.recentImport')
  const signature = JSON.stringify({
    kind,
    files: files.map((f) => [f.name, f.size, f.lastModified]),
  })
  const mismatch = !!pending && !!files.length && pending.signature !== signature
  const mutation = useMutation({
    mutationFn: async () => {
      if (kind === 'photos' && recognitionUnknown) {
        throw new Error('请先读取识别配置，再提交照片')
      }
      if (pending && pending.signature !== signature)
        throw new Error('请重新选择上次上传的同一组文件，或先放弃待确认上传')
      const key = pending?.key ?? operationId()
      setPending({ signature, key })
      localStorage.setItem('wardrobe.upload', JSON.stringify({ signature, key }))
      const data = new FormData()
      files.forEach((file) => data.append(kind === 'photos' ? 'files' : 'file', file))
      return api(`/imports/${kind}`, acceptedSchema, {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: data,
      })
    },
    onSuccess: (result) => {
      localStorage.removeItem('wardrobe.upload')
      setPending(null)
      localStorage.setItem('wardrobe.recentImport', result.import_batch_id)
      accepted.current = true
      setFiles([])
      navigate(`/imports/${result.import_batch_id}`, { state: reviewState })
    },
  })
  function choose(list: FileList | null) {
    const result = selectFiles(files, Array.from(list ?? []), kind)
    setValidation(result.errors.join('；'))
    setFiles(result.files)
    mutation.reset()
  }
  function switchKind(value: 'photos' | 'excel') {
    setKind(value)
    setFiles([])
    setValidation('')
    mutation.reset()
    setSwitchTo(null)
  }
  return (
    <div className="subpage import-upload">
      <PageHeader
        title="录入衣服"
        backInHistory={!!origin}
        backTo={origin ?? '/wardrobe'}
        backLabel="返回衣橱"
      />
      <StepProgress label="录入步骤" steps={['选择文件', '检查修改', '确认入库']} current={0} />
      <div className="import-choices" role="group" aria-label="录入方式">
        {(['photos', 'excel'] as const).map((value) => (
          <button
            key={value}
            className="import-choice"
            aria-pressed={kind === value}
            disabled={mutation.isPending || !!pending}
            onClick={() => {
              if (value === kind) return
              if (files.length) setSwitchTo(value)
              else switchKind(value)
            }}
          >
            {value === 'photos' ? (
              <Images size={18} aria-hidden="true" />
            ) : (
              <FileSpreadsheet size={18} aria-hidden="true" />
            )}
            {value === 'photos' ? '上传照片' : '导入 Excel'}
          </button>
        ))}
      </div>
      {pending && !mutation.isPending && (
        <div className="notice">
          <p>
            {files.length
              ? '请核对上次上传的文件和顺序。'
              : '上次上传结果待确认，请按原顺序重选文件再试。'}
          </p>
          <button
            className="text-link"
            disabled={mutation.isPending}
            onClick={() => setDiscardUpload(true)}
          >
            放弃待确认上传
          </button>
        </div>
      )}
      <Sheet title="放弃待确认上传？" open={discardUpload} onOpenChange={setDiscardUpload}>
        <p>上次上传可能已成功，请先查看审核结果，以免重复上传。</p>
        <div className="actions">
          <Button onClick={() => setDiscardUpload(false)}>保留原请求</Button>
          <Button
            variant="outline"
            onClick={() => {
              localStorage.removeItem('wardrobe.upload')
              setPending(null)
              setDiscardUpload(false)
              mutation.reset()
            }}
          >
            确认放弃上传
          </Button>
        </div>
      </Sheet>
      {recent && (
        <Link className="import-resume" to={`/imports/${recent}`} state={reviewState}>
          <span>上次的录入</span>
          <strong>继续上次审核 →</strong>
        </Link>
      )}
      <section className="panel upload-panel">
        {kind === 'excel' && <UploadGuidance kind={kind} capability={capability} />}
        <label className="import-file-picker" data-selected={files.length > 0}>
          {kind === 'photos' ? (
            <ImagePlus size={28} strokeWidth={1.6} aria-hidden="true" />
          ) : (
            <Upload size={26} aria-hidden="true" />
          )}
          <strong>
            {kind === 'photos' ? (files.length ? '继续添加照片' : '添加照片') : '选择 Excel 文件'}
          </strong>
          {!files.length && (
            <span>{kind === 'photos' ? '每张一件，最多 20 张' : '上传填好的 .xlsx 表格'}</span>
          )}
          <input
            key={kind}
            aria-label={kind === 'photos' ? '上传照片' : '上传 Excel'}
            type="file"
            multiple={kind === 'photos'}
            accept={kind === 'photos' ? '.jpg,.jpeg,.png,.webp,.heic,.heif' : '.xlsx'}
            disabled={mutation.isPending}
            onChange={(e) => {
              choose(e.target.files)
              e.target.value = ''
            }}
          />
        </label>
        {files.length > 0 && (
          <>
            <p className="import-file-summary" role="status">
              已选择 {files.length} {kind === 'photos' ? '张照片' : '个文件'} · 合计{' '}
              {fileSize(files.reduce((total, file) => total + file.size, 0))}
            </p>
            <ul className="import-files">
              {files.map((file) => (
                <FilePreview
                  key={fileIdentity(file)}
                  file={file}
                  disabled={mutation.isPending}
                  onRemove={() => {
                    setFiles(files.filter((item) => item !== file))
                    setValidation('')
                    mutation.reset()
                  }}
                />
              ))}
            </ul>
          </>
        )}
        {kind === 'photos' && <UploadGuidance kind={kind} capability={capability} />}
        {mismatch && (
          <p role="alert" className="error">
            文件或顺序与上次不同，请按原顺序选择。
          </p>
        )}
        {(validation || mutation.error) && (
          <p role="alert" className="error">
            {validation || mutation.error?.message}
          </p>
        )}
        {mutation.isError && <p>请用原文件重试。如需换文件，请先放弃原上传。</p>}
        <div className="import-upload-submit">
          <p aria-live="polite">
            {mutation.isPending ? '正在上传，请保持页面打开' : '确认后才入库。'}
          </p>
          <Button
            disabled={
              !files.length ||
              mismatch ||
              mutation.isPending ||
              (kind === 'photos' && recognitionUnknown)
            }
            onClick={() => mutation.mutate()}
          >
            <Upload size={17} aria-hidden="true" />
            {mutation.isPending
              ? '正在上传文件，请稍候…'
              : pending
                ? '重试原上传'
                : kind === 'excel'
                  ? '上传并检查 Excel'
                  : capability.data?.recognition === 'configured' ||
                      capability.data?.recognition === 'fake'
                    ? '上传并识别照片'
                    : '上传并手工审核'}
          </Button>
        </div>
      </section>
      <LeaveGuard
        dirty={files.length > 0}
        allowLeave={() => accepted.current}
        busy={mutation.isPending}
      />
      <Sheet
        title="切换录入方式？"
        open={!!switchTo}
        onOpenChange={(open) => {
          if (!open) setSwitchTo(null)
        }}
      >
        <p>切换后需要重新选择文件，当前所选文件不会上传。</p>
        <div className="actions">
          <Button onClick={() => setSwitchTo(null)}>保留当前选择</Button>
          <Button variant="outline" onClick={() => switchTo && switchKind(switchTo)}>
            确认切换
          </Button>
        </div>
      </Sheet>
    </div>
  )
}
