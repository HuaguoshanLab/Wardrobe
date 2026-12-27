import { useEffect, useRef, useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { useBlocker, useLocation, useNavigate, useParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/ui/button'
import { Sheet } from '../../components/ui/sheet'
import { waitForSheetCleanup } from '../../components/ui/sheet-history'
import { PageHeader } from '../../components/ui/page-header'
import { api, ApiError } from '../../lib/http'
import { deleteGarment, garmentSchema, getGarment, type Attributes } from './api'
import { ItemEditorForm, ItemEditorFeedback } from './item-editor'
import { useItemEditor } from './use-item-editor'
import { GarmentImage } from './image'
import { garmentReturn, wardrobeReturn } from './return-context'
import { forgetDeletedSelection } from './care/state'
import { garmentSummary } from './garment-summary'
import { DetailActions, DetailManagement } from './detail-actions'
import { DetailFacts, DetailIdentity, useDetailInfo } from './detail-info'
import { DetailPhoto } from './detail-photo'
import { ChangeFeedback, DetailChangeSheet, useDetailChange } from './detail-quick'
import './wardrobe-controls.css'
import './detail.css'

export function GarmentPage() {
  const { id = '' } = useParams()
  return <GarmentDetail key={id} id={id} />
}

function GarmentDetail({ id }: { id: string }) {
  const state = useLocation().state
  const { to: returnTo, label: backLabel } = garmentReturn(state)
  const backInHistory =
    typeof state?.wardrobeSearch === 'string' || !!wardrobeReturn(state, 'selectionReturn')
  const navigate = useNavigate()
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['garment', id],
    queryFn: () => getGarment(id),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const missing = query.error instanceof ApiError && query.error.status === 404
  const item = missing ? undefined : query.data
  const info = useDetailInfo(item)
  const [discard, setDiscard] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [notice, setNotice] = useState('')
  const change = useDetailChange(id, setNotice)
  const editor = useItemEditor(id, setNotice)
  const editing = editor.session?.statusOnly ? null : editor.session
  const editorRef = useRef<HTMLDivElement>(null)
  const errorRef = useRef<HTMLDivElement>(null)
  const dirty = editor.needsConfirmation || change.dirty
  const mutation = useMutation({
    mutationFn: ({ value, version }: { value: Partial<Attributes>; version: number }) =>
      api(`/garments/${id}`, garmentSchema, {
        method: 'PATCH',
        body: JSON.stringify({ expected_version: version, changes: value }),
      }),
    onSuccess: (updated) => {
      client.setQueryData(['garment', id], updated)
      void client.invalidateQueries({ queryKey: ['garments'] })
      setNotice('已保存')
    },
  })
  const remove = useMutation({
    mutationFn: () => deleteGarment(item!),
    onSuccess: () => {
      setDeleting(false)
      forgetDeletedSelection(id)
      client.removeQueries({ queryKey: ['garment', id] })
      editor.reset()
      void client.invalidateQueries({ queryKey: ['garments'] })
    },
  })
  const saving =
    editor.op.sending ||
    editor.reading ||
    mutation.isPending ||
    change.op.sending ||
    change.reading ||
    remove.isPending
  const blocker = useBlocker(dirty || saving)
  useEffect(() => {
    // 刷新会关闭本地面板，但浏览器可能还留有同地址的历史项。
    void waitForSheetCleanup()
  }, [])
  useEffect(() => {
    if (!notice || editor.session) return
    const timeout = setTimeout(() => setNotice(''), 3500)
    return () => clearTimeout(timeout)
  }, [notice, editor.session])
  useEffect(() => {
    if (!dirty && !saving) return
    const handler = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty, saving])
  useEffect(() => {
    if (!remove.isSuccess) return
    let active = true
    void waitForSheetCleanup().then(() => {
      if (!active) return
      if (backInHistory) void navigate(-1)
      else void navigate(returnTo, { replace: true })
    })
    return () => {
      active = false
    }
  }, [remove.isSuccess, backInHistory, navigate, returnTo])
  useEffect(() => {
    if (mutation.error) errorRef.current?.focus()
  }, [mutation.error])
  const stopEditing = () => {
    if (editor.session) editor.reset()
    change.reset()
    setDiscard(false)
    mutation.reset()
    setNotice('')
  }
  const close = () => {
    if (!saving) {
      if (dirty) setDiscard(true)
      else stopEditing()
    }
  }
  if (!item)
    return (
      <>
        <PageHeader
          title="单品详情"
          backTo={returnTo}
          backLabel={backLabel}
          backInHistory={backInHistory}
        />
        {query.error ? (
          <p role="alert">
            {query.error.message}
            <Button variant="outline" onClick={() => void query.refetch()}>
              重新读取单品
            </Button>
          </p>
        ) : (
          <p role="status">正在读取单品…</p>
        )}
      </>
    )
  const { name } = garmentSummary(item, info.taxonomy.data?.fields)
  const actionProps = {
    item,
    returnState: state,
    disabled: saving || change.op.busy || editor.busy,
    change,
  }
  const saveError = mutation.error && (
    <div role="alert" className="error detail-save-error" tabIndex={-1} ref={errorRef}>
      <p>{mutation.error.message}。你的修改仍保留。</p>
      <Button
        variant="outline"
        disabled={query.isFetching}
        onClick={async () => {
          const result = await query.refetch()
          if (result.data && !result.isError) {
            mutation.reset()
            setNotice('已读取最新版本，请检查保留的修改后重新保存。')
          }
        }}
      >
        保留修改并读取最新版本
      </Button>
      {query.error && <p>{query.error.message}</p>}
    </div>
  )
  const message = notice && (
    <p role="status" className={editor.session ? 'detail-notice' : 'detail-saved'}>
      {notice}
    </p>
  )
  return (
    <section className="garment-detail-page">
      <PageHeader
        title="单品详情"
        backTo={returnTo}
        backLabel={backLabel}
        backInHistory={backInHistory}
      >
        <Sheet
          title="编辑单品"
          open={!!editing}
          finalFocus={editor.focus.current ? editor.focus : undefined}
          onOpenChange={(open) => {
            if (!open) return close()
            editor.open(item)
            mutation.reset()
          }}
          trigger={
            <button
              className="detail-edit"
              aria-label="编辑单品信息"
              disabled={saving || change.op.busy}
            >
              <Pencil size={16} aria-hidden="true" />
              编辑
            </button>
          }
        >
          {editing && (
            <div ref={editorRef} className="detail-editor">
              {message}
              <ItemEditorForm editor={editor} onCancel={close}>
                <Sheet
                  title="删除单品"
                  open={deleting}
                  onOpenChange={(value) => {
                    if (!remove.isPending) {
                      setDeleting(value)
                      remove.reset()
                    }
                  }}
                  trigger={
                    <button
                      className="detail-delete"
                      disabled={saving || dirty || editor.busy}
                      aria-label="删除这件单品"
                    >
                      <Trash2 size={16} aria-hidden="true" />
                      删除单品
                    </button>
                  }
                >
                  <div className="delete-preview">
                    <GarmentImage src={item.image_url} alt={name} />
                    <h3>{name}</h3>
                  </div>
                  <p>删除后不再用于新搭配，历史穿搭及其图片仍会保留。</p>
                  {item.is_demo && <p>删除后不会再显示这件示例。</p>}
                  {remove.error && (
                    <p role="alert" className="error">
                      {remove.error.message}
                      <Button variant="outline" onClick={() => void query.refetch()}>
                        重新读取单品
                      </Button>
                    </p>
                  )}
                  <div className="actions">
                    <Button
                      variant="outline"
                      disabled={remove.isPending}
                      onClick={() => setDeleting(false)}
                    >
                      保留单品
                    </Button>
                    <Button
                      className="button-danger"
                      disabled={remove.isPending}
                      onClick={() => remove.mutate()}
                    >
                      {remove.isPending ? '正在删除…' : '确认删除单品'}
                    </Button>
                  </div>
                </Sheet>
              </ItemEditorForm>
            </div>
          )}
        </Sheet>
      </PageHeader>
      {!editor.session && message}
      {!editor.session && <ItemEditorFeedback editor={editor} />}
      {!change.draft && <ChangeFeedback change={change} />}
      <div className="garment-detail">
        <DetailPhoto
          key={item.display_variant}
          item={item}
          name={name}
          busy={actionProps.disabled}
          onSave={(variant) => {
            setNotice('')
            mutation.mutate({ value: { display_variant: variant }, version: item.version })
          }}
          onClose={() => mutation.reset()}
          error={!editing && saveError}
        />
        <div className="detail-information">
          <DetailIdentity
            item={item}
            info={info}
            disabled={actionProps.disabled}
            onStatus={(el) => editor.openStatus(item, el)}
          />
          <DetailActions {...actionProps} onComplete={(el) => editor.openStatus(item, el, true)} />
          <DetailFacts item={item} info={info} />
          <DetailManagement {...actionProps} onLocation={(el) => editor.open(item, true, el)} />
        </div>
      </div>
      <DetailChangeSheet
        item={item}
        change={change}
        editor={editor}
        message={message}
        onClose={close}
      />
      <Sheet
        title={saving ? '正在保存' : '放弃未保存的修改？'}
        finalFocus={editing ? () => editorRef.current?.querySelector('input') ?? false : undefined}
        open={discard || blocker.state === 'blocked'}
        onOpenChange={(value) => {
          if (!value) {
            setDiscard(false)
            if (blocker.state === 'blocked') blocker.reset()
          }
        }}
        trigger={<button type="button" hidden />}
      >
        <p>
          {saving
            ? '请等待保存完成后再离开。'
            : editor.op.pending && !editor.rejected
              ? '保存结果尚未确认，关闭后仍可重试。'
              : '离开后，本次修改不会保存。'}
        </p>
        <div className="actions">
          <Button
            onClick={() => {
              setDiscard(false)
              if (blocker.state === 'blocked') blocker.reset()
            }}
          >
            继续编辑
          </Button>
          <Button
            variant="outline"
            disabled={saving}
            onClick={() => {
              stopEditing()
              if (blocker.state === 'blocked') blocker.proceed()
            }}
          >
            放弃修改
          </Button>
        </div>
      </Sheet>
    </section>
  )
}
