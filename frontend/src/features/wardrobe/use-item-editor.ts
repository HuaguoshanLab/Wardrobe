import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import type { components } from '../../generated/api'
import { ApiError } from '../../lib/http'
import { useOperation } from '../../lib/use-operation'
import { attributesSchema, garmentSchema, getGarment, type Attributes, type Garment } from './api'
import { wearState } from './garment-summary'
import { today } from './lifecycle-api'

const editSchema = z.object({
  expected_version: z.int(),
  changes: attributesSchema.omit({ availability: true, display_variant: true }).partial(),
  details: z.record(z.string(), z.string().nullable()),
  subtype_name: z.string().optional(),
  wear: z
    .object({
      state: z.enum(['available', 'washing', 'repair', 'unavailable', 'other']),
      after_repair: z.enum(['good', 'worn', 'damaged']).optional(),
    })
    .optional(),
  occurred_on: z.string(),
  reason: z.string(),
})
type Draft = z.infer<typeof editSchema>
export type WearChange = NonNullable<Draft['wear']>
export function currentWear(item: Garment): WearChange['state'] {
  const state = wearState(item)
  if (state === 'retired') return 'unavailable'
  return state === 'unavailable' && item.lifecycle.unavailable_reason === 'other' ? 'other' : state
}
type DetailField =
  | 'condition'
  | 'fit'
  | 'location'
  | 'storage'
  | 'price'
  | 'source'
  | 'acquired_on'
  | 'notes'
  | 'subtype_id'
type Session = {
  base: Garment
  draft: Draft
  locationFirst: boolean
  statusOnly: boolean
  openedOn: string
  preset: boolean
  instant?: boolean
}

function initial(item: Garment): Draft {
  return {
    expected_version: item.version,
    changes: {},
    details: {},
    occurred_on: today(),
    reason: '',
  }
}
function original(item: Garment, key: DetailField) {
  return key === 'subtype_id' ? item.subtype_id : item.lifecycle[key]
}
function mergeField(base: Garment, draft: Draft, key: DetailField, value: string | null) {
  const details = { ...draft.details }
  if (value === original(base, key)) delete details[key]
  else details[key] = value
  return { ...draft, details }
}

export function useItemEditor(id: string, notify: (text: string) => void, onSaved = notify) {
  const client = useQueryClient()
  const focus = useRef<HTMLElement | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [reading, setReading] = useState(false)
  const [issue, setIssue] = useState('')
  const path = `/garments/${id}/edit`
  const op = useOperation(
    `garment-edit.${id}`,
    (data) => {
      const parsed = garmentSchema.safeParse(data)
      if (parsed.success && parsed.data.id === id) {
        // 重试可能返回旧回执，保留已读到的较新版本。
        const item = parsed.data
        client.setQueryData<Garment>(['garment', id], (old) =>
          old && old.version > item.version ? old : item,
        )
      }
      setSession(null)
      setIssue('')
      const updated = client.getQueryData<Garment>(['garment', id])
      if (session?.statusOnly && updated) {
        const wear = currentWear(updated)
        if (wear !== currentWear(session.base)) {
          if (wear === 'washing') return onSaved('已标为待洗')
          if (wear === 'available') return onSaved('已恢复可穿')
          if (wear === 'unavailable' || wear === 'other') return onSaved('已设为暂不可用')
        }
      }
      onSaved('已保存')
    },
    (value) => {
      const parsed = garmentSchema.safeParse(value)
      return parsed.success && parsed.data.id === id
    },
  )
  const draft = session?.draft
  const hasDetails =
    !!draft &&
    (!!draft.wear || Object.keys(draft.details).length > 0 || draft.subtype_name !== undefined)
  const dirty = hasDetails || (!!draft && Object.keys(draft.changes).length > 0)
  // 补记的日期和原因不能单独保存，改回原状态时保留草稿。
  const recordNeedsWear =
    !!session?.statusOnly &&
    !session.draft.wear &&
    (!!session.draft.reason || session.draft.occurred_on !== session.openedOn)
  const rejected = op.error instanceof ApiError && [400, 409, 422].includes(op.error.status)
  const open = (
    item: Garment,
    locationFirst = false,
    trigger?: HTMLElement,
    statusOnly = false,
    complete = false,
  ) => {
    focus.current = trigger ?? null
    setIssue('')
    notify('')
    const restored = op.pending?.path === path ? editSchema.safeParse(op.pending.body) : null
    const original = initial(item)
    setSession({
      base: item,
      openedOn: original.occurred_on,
      draft: restored?.success
        ? restored.data
        : {
            ...original,
            wear: complete && currentWear(item) === 'repair' ? { state: 'available' } : undefined,
          },
      statusOnly,
      preset: complete && !restored?.success,
      locationFirst,
    })
  }
  const change = (fn: (draft: Draft, base: Garment) => Draft) => {
    setIssue('')
    notify('')
    setSession((prev) =>
      prev ? { ...prev, preset: false, instant: false, draft: fn(prev.draft, prev.base) } : null,
    )
  }
  const setAttributes = (values: Partial<Attributes>) =>
    change((draft, base) => {
      const { availability: _, display_variant: __, ...changes } = values
      const next = { ...draft, changes }
      if (changes.category !== draft.changes.category) {
        delete next.subtype_name
        return mergeField(
          base,
          next,
          'subtype_id',
          Object.hasOwn(changes, 'category') ? null : base.subtype_id,
        )
      }
      return next
    })
  const setField = (key: DetailField, value: string | null) =>
    change((draft, base) => mergeField(base, draft, key, value))
  const setSubtype = (value: string) =>
    change((draft, base) => {
      const next = { ...draft }
      if (value === 'new') {
        next.subtype_name = ''
        next.details = { ...next.details }
        delete next.details.subtype_id
        return next
      }
      delete next.subtype_name
      return mergeField(base, next, 'subtype_id', value || null)
    })
  // 仅在状态面板中明确点选后写入，恢复草稿和刷新不提交。
  const sendInstant = (patch: { wear: WearChange }) => {
    if (!session?.statusOnly || op.busy || reading) return
    const next = { ...initial(session.base), ...patch }
    setIssue('')
    notify('')
    setSession({ ...session, draft: next, instant: true })
    op.send(path, 'POST', next satisfies components['schemas']['GarmentEdit'])
  }
  const setWear = (state: WearChange['state'], immediate = false) => {
    if (!session || !draft || op.busy || reading) return
    const current = currentWear(session.base)
    if ((draft.wear?.state ?? current) === state) return
    if (immediate && session.statusOnly && !dirty && current !== 'repair' && state !== 'repair') {
      sendInstant({ wear: { state } })
      return
    }
    change((d) => ({
      ...d,
      wear: current === state ? undefined : { state, after_repair: d.wear?.after_repair },
    }))
  }
  const repairTransition =
    !!draft?.wear &&
    !!session &&
    (draft.wear.state === 'repair' || currentWear(session.base) === 'repair')
  const submit = () => {
    if (!draft || !dirty || op.busy || reading) return
    const payload = { ...draft, ...(hasDetails ? {} : { occurred_on: today(), reason: '' }) }
    if (repairTransition && 'condition' in payload.details) {
      payload.details = { ...payload.details }
      delete payload.details.condition
    }
    const body = payload satisfies components['schemas']['GarmentEdit']
    op.send(path, 'POST', body)
  }
  const refresh = async () => {
    setReading(true)
    setIssue('')
    try {
      const base = await client.fetchQuery({
        queryKey: ['garment', id],
        queryFn: () => getGarment(id),
        staleTime: 0,
      })
      op.discard()
      setSession((prev) => {
        if (!prev) return null
        const draft = { ...prev.draft, expected_version: base.version }
        if (base.ownership === 'retired') {
          // 并发退出衣橱后，完整编辑器也不能再写入这些状态。
          delete draft.wear
          draft.details = { ...draft.details }
          for (const key of ['condition', 'fit', 'storage', 'location']) delete draft.details[key]
        }
        if (draft.wear) {
          if (currentWear(base) === draft.wear.state) draft.wear = undefined
          else if (currentWear(base) !== 'repair') draft.wear = { state: draft.wear.state }
        }
        return { ...prev, base, draft, instant: false }
      })
      if (session?.base.ownership === 'owned' && base.ownership === 'retired')
        notify(session.statusOnly ? '' : '单品已退出，仅保留仍可编辑的资料。')
      else notify(session ? '已读取最新版本，请核对后保存。' : '已读取最新版本')
    } catch {
      setIssue('读取失败，请重试。')
    } finally {
      setReading(false)
    }
  }
  return {
    session,
    op,
    focus,
    issue,
    reading,
    dirty,
    recordNeedsWear,
    needsConfirmation: (dirty || recordNeedsWear) && !session?.preset,
    hasDetails,
    rejected,
    open,
    reset: () => {
      setSession(null)
      setIssue('')
      if (rejected) op.discard()
    },
    busy: reading || op.busy,
    setField,
    repairTransition,
    openStatus: (item: Garment, trigger: HTMLElement, complete = false) =>
      open(item, false, trigger, true, complete),
    setWear,
    setRepairResult: (after_repair: WearChange['after_repair']) =>
      change((d) => (d.wear ? { ...d, wear: { ...d.wear, after_repair } } : d)),
    setAttributes,
    setSubtype,
    submit,
    refresh,
    setRecord: (values: Partial<Pick<Draft, 'occurred_on' | 'reason' | 'subtype_name'>>) =>
      change((d) => ({ ...d, ...values })),
  }
}
export type ItemEditor = ReturnType<typeof useItemEditor>
