import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Save, Sparkles, X } from 'lucide-react'
import { useMutation } from '@tanstack/react-query'
import { AnalysisSheet } from './analysis-sheet'
import { waitForSheetCleanup } from '../../components/ui/sheet-history'
import { z } from 'zod'
import { api, ApiError } from '../../lib/http'
import { operationId } from '../../lib/id'
import { Button } from '../../components/ui/button'
import '../../components/ui/file-picker.css'
import { LeaveGuard } from '../../components/ui/leave-guard'
import { referenceSchema, type Reference } from './api'

const storage = 'wardrobe.reference.upload'
const pendingSchema = z.object({ key: z.string(), signature: z.string() })
export function ReferenceUpload({
  onUploaded,
  blocked,
}: {
  onUploaded: (ref: Reference, analyze: boolean) => void
  blocked: boolean
}) {
  const [confirming, setConfirming] = useState(false)
  const accepted = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [previewFailed, setPreviewFailed] = useState(false)
  const [preview, setPreview] = useState('')
  const [pending, setPending] = useState(() => {
    try {
      return pendingSchema.parse(JSON.parse(localStorage.getItem(storage) ?? 'null'))
    } catch {
      return null
    }
  })
  const signature = file ? JSON.stringify([file.name, file.size, file.lastModified]) : ''
  const issue = !file
    ? ''
    : !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name) &&
        !/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type)
      ? '请选择 JPG、PNG、WebP 或 HEIC 图片。'
      : !file.size || file.size > 20 * 1024 * 1024
        ? '请选择非空且不超过 20 MiB 的图片。'
        : pending && pending.signature !== signature
          ? '请重新选择上次上传的原图。'
          : ''
  useEffect(() => {
    if (!file || issue) {
      setPreview('')
      return
    }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file, issue])
  const mutation = useMutation({
    mutationFn: async (analyze: boolean) => {
      if (!file) throw new Error('请选择一张参考图')
      if (issue) throw new Error(issue)
      const op = pending ?? { signature, key: operationId() }
      localStorage.setItem(storage, JSON.stringify(op))
      setPending(op)
      const body = new FormData()
      body.append('file', file)
      const reference = await api('/references', referenceSchema, {
        method: 'POST',
        body,
        headers: { 'Idempotency-Key': op.key },
      })
      return { reference, analyze }
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500 && !pending) {
        localStorage.removeItem(storage)
        setPending(null)
      }
    },
    onSuccess: async ({ reference, analyze }) => {
      localStorage.removeItem(storage)
      setPending(null)
      await waitForSheetCleanup()
      accepted.current = true
      onUploaded(reference, analyze)
    },
  })
  const busy = mutation.isPending || blocked
  return (
    <section className="panel reference-upload">
      {preview && file && !previewFailed && (
        <img
          className="reference-photo"
          src={preview}
          alt="待上传的参考图"
          onError={() => setPreviewFailed(true)}
        />
      )}
      <div className="reference-file-actions">
        <label className="import-file-picker" data-selected={!!file}>
          <ImagePlus size={28} strokeWidth={1.6} aria-hidden="true" />
          <strong>{file ? '更换参考图' : '选择参考图'}</strong>
          {!file && <span>1 张图片，最大 20 MiB</span>}
          <input
            aria-label="选择参考图"
            ref={input}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
            disabled={busy}
            onChange={(e) => {
              const next = e.target.files?.[0]
              if (!next) return
              e.target.value = ''
              setPreviewFailed(false)
              setFile(next)
              mutation.reset()
            }}
          />
        </label>
        {file && (
          <Button
            disabled={busy}
            variant="outline"
            aria-label="移除所选图片"
            onClick={() => {
              setFile(null)
              mutation.reset()
              input.current?.focus()
            }}
          >
            <X size={20} aria-hidden="true" />
          </Button>
        )}
      </div>
      {file && (!preview || previewFailed) && (
        <p role="status">
          {file.name}
          {previewFailed && ' · 上传后预览'}
        </p>
      )}
      {!file && !pending && <p className="muted">选一张喜欢的穿搭照，用衣橱里的衣服找相似搭配。</p>}
      {issue && (
        <p role="alert" className="error">
          {issue}
        </p>
      )}
      {pending && !file && !mutation.isPending && (
        <p role="status">上次上传结果待确认，请重选原图上传。</p>
      )}
      {mutation.error && (
        <p role="alert" className="error">
          {mutation.error.message}
        </p>
      )}
      {file && !issue && (
        <div className="reference-upload-buttons action-grid">
          {!pending && !mutation.isPending && (
            <Button variant="outline" onClick={() => mutation.mutate(false)} disabled={busy}>
              <Save size={17} aria-hidden="true" />
              仅保存图片
            </Button>
          )}
          {mutation.isPending ? (
            <p role="status">正在上传…</p>
          ) : pending ? (
            <Button disabled={busy} onClick={() => mutation.mutate(false)}>
              重发原上传
            </Button>
          ) : (
            <Button disabled={busy} onClick={() => setConfirming(true)}>
              <Sparkles size={17} aria-hidden="true" />
              上传并分析
            </Button>
          )}
        </div>
      )}
      {pending && !mutation.isPending && (
        <Button
          variant="outline"
          disabled={blocked}
          onClick={() => {
            localStorage.removeItem(storage)
            setPending(null)
            mutation.reset()
          }}
        >
          放弃待发上传
        </Button>
      )}
      <AnalysisSheet
        open={confirming}
        onClose={() => setConfirming(false)}
        busy={mutation.isPending}
        disabled={busy}
        onConfirm={() => {
          setConfirming(false)
          mutation.mutate(true)
        }}
      />
      <LeaveGuard dirty={!!file} busy={mutation.isPending} allowLeave={() => accepted.current} />
    </section>
  )
}
