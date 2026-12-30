import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useQuery } from '@tanstack/react-query'
import { Sheet, SheetFooter } from '../../components/ui/sheet'
import { Button } from '../../components/ui/button'
import { getTaxonomy } from '../wardrobe'
import { consecutive, draftSchema, inputSchema, today, type TravelInput } from './api'
import { TravelCity, type CityLookup } from './city'
import { SlidersHorizontal, CalendarDays, Save, Sparkles, NotebookPen } from 'lucide-react'
import { RequiredPicker } from './picker'

const initial = (): TravelInput => ({
  name: '',
  city: {
    name: '',
    adm1: '',
    adm2: '',
    source: 'manual',
    id: null,
    latitude: null,
    longitude: null,
  },
  days: consecutive(today(), 3).map((date) => ({ date, occasion: 'daily', weather: null })),
  required_garment_ids: [],
  target_count: 10,
  allow_repeat: true,
  notes: '',
})
function defaultTitle(draft: TravelInput) {
  return draft.city.name.trim()
    ? `${draft.city.name.trim().slice(0, 48)} · ${draft.days.length} 天`
    : ''
}

export function TravelEditor({
  id,
  value,
  busy,
  onSave,
  version,
  generating,
  focusRepeat = false,
}: {
  id: string
  value?: TravelInput
  busy: boolean
  version?: number
  generating: boolean
  focusRepeat?: boolean
  onSave: (data: TravelInput, generate: boolean, version?: number) => Promise<void>
}) {
  const editorVersion = useRef(version)
  const original = value && value.name === defaultTitle(value) ? { ...value, name: '' } : value
  const cityRef = useRef<CityLookup>(null)
  const [resetKey, setResetKey] = useState(0)
  const [resetting, setResetting] = useState(false)
  const resetTrigger = useRef<HTMLButtonElement | null>(null)
  const errorTarget = useRef<HTMLParagraphElement | null>(null)
  const preferences = useRef<HTMLDetailsElement>(null)
  // Keep hidden days while editing so changing the length back restores the user's input.
  const priorDays = useRef<TravelInput['days']>([])
  const key = `wardrobe.travel.draft:${id}`
  const form = useForm<TravelInput>({
    defaultValues: () => {
      try {
        return Promise.resolve(draftSchema.parse(JSON.parse(localStorage.getItem(key) ?? 'null')))
      } catch {
        return Promise.resolve(original ?? initial())
      }
    },
  })
  const data = form.watch()
  const ready = !!data.city && !!data.days
  useEffect(() => {
    if (!ready || !focusRepeat || !preferences.current) return
    preferences.current.open = true
    const checkbox = preferences.current.querySelector<HTMLInputElement>('[name="allow_repeat"]')
    checkbox?.focus({ preventScroll: true })
    checkbox?.scrollIntoView({ block: 'center' })
  }, [ready, focusRepeat])
  const taxonomy = useQuery({ queryKey: ['taxonomies'], queryFn: getTaxonomy })
  useEffect(() => {
    const subscription = form.watch((value, { name }) => {
      if (name && value.city) localStorage.setItem(key, JSON.stringify(value))
    })
    return () => subscription.unsubscribe()
  }, [form, key])
  if (!ready) return <p>正在恢复草稿…</p>
  const error = form.formState.errors.root
  const message = error && (
    <p className="error" tabIndex={-1} ref={errorTarget} role="alert">
      {error.message}
    </p>
  )
  const submitting = busy || form.formState.isSubmitting
  const occasions = taxonomy.data?.fields.occasion_codes ?? { daily: '日常' }
  const common = data.days.every((day) => day.occasion === data.days[0].occasion)
    ? data.days[0].occasion
    : ''
  const weatherCount = data.days.filter((day) => day.weather).length
  const suggestedName = defaultTitle(data)
  const resize = (start: string, length: number) => {
    const dates = consecutive(start, length)
    if (!dates.length) return
    priorDays.current = [...data.days, ...priorDays.current.slice(data.days.length)]
    form.setValue(
      'days',
      dates.map((date, i) => ({
        ...(priorDays.current[i] ?? { occasion: common || 'daily', weather: null }),
        date,
      })),
      { shouldDirty: true },
    )
  }
  const save = (generate: boolean) =>
    form.handleSubmit(async (values) => {
      const city = await cityRef.current?.resolve()
      const checked = inputSchema.safeParse({
        ...values,
        city,
        name: values.name.trim() || suggestedName,
      })
      if (!checked.success) {
        form.setError(
          'root',
          !city
            ? { type: 'destination', message: '请选择目的地，或填写省份和城市。' }
            : { type: 'details', message: '请核对名称、携带件数和手填天气。' },
        )
        requestAnimationFrame(() => errorTarget.current?.focus())
        return
      }
      await onSave(checked.data, generate, editorVersion.current)
    })
  return (
    <form
      className="travel-fields trip-editor"
      onSubmit={(event) => event.preventDefault()}
      onInvalidCapture={(event) => {
        const details = (event.target as HTMLElement).closest('details')
        if (details) details.open = true
      }}
    >
      <fieldset disabled={submitting} className="travel-fields panel trip-basics">
        {error?.type === 'destination' && message}
        <TravelCity
          key={resetKey}
          ref={cityRef}
          value={data.city}
          onChange={(city) => {
            form.setValue('city', city, { shouldDirty: true })
            if (city.adm1 && city.name.trim() && error?.type === 'destination')
              form.clearErrors('root')
          }}
        />
        <div className="travel-two">
          <label>
            出发日期
            <input
              type="date"
              required
              value={data.days[0]?.date ?? ''}
              onChange={(e) => resize(e.target.value, data.days.length)}
            />
          </label>
          <label>
            行程天数
            <select
              value={data.days.length}
              onChange={(e) => resize(data.days[0].date, Number(e.target.value))}
            >
              {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                <option key={n} value={n}>
                  {n} 天
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="trip-occasion">
          全程场合
          <select
            value={common}
            onChange={(event) => {
              const code = event.target.value
              data.days.forEach((_, i) =>
                form.setValue(`days.${i}.occasion`, code, { shouldDirty: true }),
              )
            }}
          >
            {!common && (
              <option value="" disabled>
                每天不同
              </option>
            )}
            {Object.entries(occasions).map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
      <fieldset className="panel trip-options" disabled={submitting}>
        <details
          className="trip-days-edit"
          open={form.formState.defaultValues?.days?.some((day) => day?.weather) || undefined}
        >
          <summary>
            <CalendarDays size={18} aria-hidden="true" />
            逐日安排
            <span>
              {weatherCount
                ? `${weatherCount} 天手填天气`
                : data.city.source === 'manual' && data.city.adm1
                  ? '天气未填'
                  : '场合与天气'}
            </span>
          </summary>
          <p className="muted">
            {data.city.source === 'qweather'
              ? '按日期获取预报，手填天气优先。'
              : '选择预报城市可自动获取天气，手填优先。'}
          </p>
          {data.days.map((day, i) => (
            <div className="travel-day-input" key={i}>
              <h3>
                第 {i + 1} 天 · {day.date}
              </h3>
              <label>
                主要场合
                <select {...form.register(`days.${i}.occasion`)}>
                  {Object.entries(occasions).map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="travel-check">
                <input
                  type="checkbox"
                  checked={!!day.weather}
                  onChange={(e) =>
                    form.setValue(
                      `days.${i}.weather`,
                      e.target.checked ? { temperature_c: Number.NaN, condition: '' } : null,
                      { shouldDirty: true },
                    )
                  }
                />
                手动填写这一天的天气
              </label>
              {day.weather && (
                <div className="travel-two">
                  <label>
                    温度（℃）
                    <input
                      type="number"
                      placeholder="请输入温度"
                      min={-90}
                      max={60}
                      step="any"
                      required
                      {...form.register(`days.${i}.weather.temperature_c`, { valueAsNumber: true })}
                    />
                  </label>
                  <label>
                    天气现象
                    <input
                      required
                      maxLength={80}
                      {...form.register(`days.${i}.weather.condition`)}
                    />
                  </label>
                </div>
              )}
            </div>
          ))}
          {taxonomy.error && (
            <Button type="button" onClick={() => void taxonomy.refetch()}>
              重试场合列表
            </Button>
          )}
        </details>
        <RequiredPicker
          ids={data.required_garment_ids}
          onChange={(ids) => form.setValue('required_garment_ids', ids, { shouldDirty: true })}
        />
        <details ref={preferences}>
          <summary>
            <SlidersHorizontal size={18} aria-hidden="true" />
            行李偏好
            <span>
              {data.target_count || '—'} 件 · {data.allow_repeat ? '可重复穿' : '不重复穿'}
            </span>
          </summary>
          <div className="travel-fields">
            <label>
              期望携带件数
              <input
                type="number"
                min={1}
                max={50}
                required
                {...form.register('target_count', { valueAsNumber: true })}
              />
            </label>
            <p>实际件数可能超出目标。</p>
            <label className="travel-check">
              <input type="checkbox" {...form.register('allow_repeat')} />
              允许上装、下装和裙装重复穿
            </label>
            <p>鞋、包、外套和配饰可跨天复用。</p>
          </div>
        </details>
        <details>
          <summary>
            <NotebookPen size={18} aria-hidden="true" />
            行程名称与备注<span>{data.notes.trim() ? '已填写' : data.name || '选填'}</span>
          </summary>
          <div className="travel-fields">
            <label>
              行程名称
              <input
                {...form.register('name', { maxLength: 60 })}
                maxLength={60}
                placeholder={suggestedName || '留空自动命名'}
              />
            </label>
            <label>
              补充要求
              <textarea
                rows={3}
                maxLength={1000}
                placeholder="如：每天要走很多路，带双舒服的鞋"
                {...form.register('notes')}
              />
            </label>
          </div>
        </details>
      </fieldset>
      <div className="trip-draft">
        <small>草稿自动保存在本机</small>
        <button
          type="button"
          disabled={submitting}
          ref={resetTrigger}
          onClick={() => setResetting(true)}
        >
          {value ? '重置草稿' : '清空草稿'}
        </button>
      </div>
      {error?.type !== 'destination' && message}
      <div className="travel-editor-footer action-grid">
        <Button
          type="button"
          variant="outline"
          disabled={submitting}
          onClick={(e) => {
            if (e.currentTarget.form?.reportValidity()) void save(false)()
          }}
        >
          <Save size={17} aria-hidden="true" />
          {submitting && !generating ? '处理中…' : '保存行程'}
        </Button>
        <Button
          type="button"
          disabled={submitting}
          onClick={(e) => {
            if (e.currentTarget.form?.reportValidity()) void save(true)()
          }}
        >
          <Sparkles size={17} aria-hidden="true" />
          {generating ? '生成中…' : '保存并生成搭配'}
        </Button>
      </div>
      <Sheet
        title={value ? '重置行程草稿？' : '清空行程草稿？'}
        open={resetting}
        onOpenChange={setResetting}
        finalFocus={resetTrigger}
      >
        <p>{value ? '放弃未保存的修改，恢复已保存条件？' : '清空本次填写内容？'}</p>
        <SheetFooter>
          <Button type="button" variant="outline" onClick={() => setResetting(false)}>
            继续编辑
          </Button>
          <Button
            type="button"
            className="button-danger"
            onClick={() => {
              setResetKey((k) => k + 1)
              priorDays.current = []
              form.reset(original ?? initial())
              localStorage.removeItem(key)
              setResetting(false)
            }}
          >
            确认重置草稿
          </Button>
        </SheetFooter>
      </Sheet>
    </form>
  )
}
