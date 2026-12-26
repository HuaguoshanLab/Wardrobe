import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import type { components } from '../../generated/api'
import { ApiError } from '../../lib/http'
import { useOperation } from '../../lib/use-operation'
import {
  attributesSchema,
  garmentDetailSchema,
  getGarment,
  type Attributes,
  type GarmentDetail,
} from './api'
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
  decision: z
    .object({
      expected_version: z.int(),
      state: z.enum(['keep', 'observe', 'pending', 'undecided']),
      note: z.string(),
    })
    .optional(),
  occurred_on: z.string(),
  reason: z.string(),
})
type Draft = z.infer<typeof editSchema>
export type WearChange = NonNullable<Draft['wear']>
export function currentWear(item: GarmentDetail): WearChange['state'] {
  const state = wearState(item)
  if (state === 'retired') return 'unavailable'
  return state === 'unavailable' && item.lifecycle.unavailable_reason === 'other' ? 'other' : state
}
type Decision = NonNullable<Draft['decision']>
export function needsReason(state: Decision['state']) {
  return state === 'keep' || state === 'pending'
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
  base: GarmentDetail
  draft: Draft
  locationFirst: boolean
  statusOnly: boolean
  openedOn: string
  preset: boolean
  instant?: boolean
}

export function manualChoice(item: GarmentDetail, wear?: WearChange): Decision {
  const entry = item.manual_decision
  // Without an explicit new intent the server moves existing reasons into repair,
  // then back to observation on completion.
  if (entry && wear?.state === 'repair')
    return { expected_version: entry.version, state: 'undecided', note: '' }
  if (wear && currentWear(item) === 'repair' && entry?.state === 'repair')
    return { expected_version: entry.version, state: 'observe', note: entry.note }
  const active =
    entry && (entry.state === 'observe' || entry.state === 'pending' || entry.state === 'keep')
  return {
    expected_version: entry?.version ?? 0,
    state: active ? (entry.state as Decision['state']) : 'undecided',
    note: active ? entry.note : '',
  }
}
function initial(item: GarmentDetail): Draft {
  return {
    expected_version: item.version,
    changes: {},
    details: {},
    occurred_on: today(),
    reason: '',
  }
}
function original(item: GarmentDetail, key: DetailField) {
  return key === 'subtype_id' ? item.subtype_id : item.lifecycle[key]
}
function mergeField(base: GarmentDetail, draft: Draft, key: DetailField, value: string | null) {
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
      const parsed = garmentDetailSchema.safeParse(data)
      if (parsed.success && parsed.data.id === id) {
        // A retry can return an old receipt. Prefer the fresh detail fetched by useOperation.
        const item = parsed.data
        client.setQueryData<GarmentDetail>(['garment', id], (old) =>
          old &&
          (old.version > item.version ||
            (old.version === item.version &&
              (old.manual_decision?.version ?? 0) > (item.manual_decision?.version ?? 0)))
            ? old
            : item,
        )
      }
      setSession(null)
      setIssue('')
      const updated = client.getQueryData<GarmentDetail>(['garment', id])
      if (session?.statusOnly && updated) {
        const wear = currentWear(updated)
        if (wear !== currentWear(session.base)) {
          if (wear === 'washing') return onSaved('已加入洗衣清单')
          if (wear === 'available') return onSaved('已恢复可穿')
          if (wear === 'unavailable' || wear === 'other') return onSaved('已设为暂不可用')
        }
        const intent = updated.manual_decision?.state
        if (intent !== session.base.manual_decision?.state) {
          if (intent === 'observe') return onSaved('已设为继续观察')
          if (intent === 'undecided') return onSaved('已撤销整理意向')
        }
      }
      onSaved('已保存')
    },
    (value) => {
      const parsed = garmentDetailSchema.safeParse(value)
      return parsed.success && parsed.data.id === id
    },
  )
  const draft = session?.draft
  const hasDetails =
    !!draft &&
    (!!draft.wear || Object.keys(draft.details).length > 0 || draft.subtype_name !== undefined)
  const editingItem = hasDetails || (!!draft && Object.keys(draft.changes).length > 0)
  const dirty = editingItem || !!draft?.decision
  // A date or note cannot be saved alone. Keep it if the user reselects the original state.
  const recordNeedsWear =
    !!session?.statusOnly &&
    !session.draft.wear &&
    (!!session.draft.reason || session.draft.occurred_on !== session.openedOn)
  const rejected = op.error instanceof ApiError && [400, 409, 422].includes(op.error.status)
  const open = (
    item: GarmentDetail,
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
  const change = (fn: (draft: Draft, base: GarmentDetail) => Draft) => {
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
  // Only explicit taps in the status sheet may send a single change immediately.
  // Never submit through a refetch, restoring a draft or typing in a note.
  const sendInstant = (patch: { wear: WearChange } | { decision: Decision }) => {
    if (!session?.statusOnly || op.busy || reading) return
    const next = { ...initial(session.base), ...patch }
    setIssue('')
    notify('')
    setSession({ ...session, draft: next, instant: true })
    op.send(path, 'POST', next satisfies components['schemas']['GarmentEdit'])
  }
  const setChoice = (
    patch: Pick<Decision, 'state'> | Pick<Decision, 'note'>,
    immediate = false,
  ) => {
    if (!session || !draft || op.busy || reading) return
    const before = manualChoice(session.base, draft.wear)
    const selected = draft.decision ?? before
    const decision = { ...selected, ...patch }
    if ('state' in patch) {
      if (patch.state === selected.state) return
      // A reason belongs to its intent. Reselecting the saved intent restores its own note.
      decision.note = patch.state === before.state ? before.note : ''
      if (
        immediate &&
        session.statusOnly &&
        !editingItem &&
        !recordNeedsWear &&
        patch.state !== before.state &&
        !needsReason(patch.state)
      ) {
        sendInstant({ decision })
        return
      }
    }
    change((d) => ({
      ...d,
      decision:
        decision.state === before.state && decision.note === before.note ? undefined : decision,
    }))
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
          // A concurrent exit makes these controls unavailable, including in the full editor.
          delete draft.wear
          delete draft.decision
          draft.details = { ...draft.details }
          for (const key of ['condition', 'fit', 'storage', 'location']) delete draft.details[key]
        }
        if (draft.wear) {
          if (currentWear(base) === draft.wear.state) draft.wear = undefined
          else if (currentWear(base) !== 'repair') draft.wear = { state: draft.wear.state }
        }
        if (draft.decision) {
          // A reason belongs to the selected decision. Rebase the pair together.
          const current = manualChoice(base, draft.wear)
          draft.decision =
            draft.decision.state === current.state && draft.decision.note === current.note
              ? undefined
              : { ...draft.decision, expected_version: current.expected_version }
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
    setChoice,
    repairTransition,
    openStatus: (item: GarmentDetail, trigger: HTMLElement, complete = false) =>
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
