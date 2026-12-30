import './conditions.css'
import { TemplateControl } from './templates/control'
import { FeedbackSuggestion } from './feedback-suggestion'
import {
  ClipboardCheck,
  BriefcaseBusiness,
  ChevronDown,
  CloudSun,
  Coffee,
  Dumbbell,
  Gem,
  Heart,
  House,
  PartyPopper,
  Plane,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useForm } from 'react-hook-form'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { Button } from '../../components/ui/button'
import { api } from '../../lib/http'
import { getTaxonomy } from '../wardrobe'
import { Choices } from './choices'
import { RotationChoice } from './rotation-choice'
import { previewConditions, requirementsSchema, type City, type Requirements } from './api'
import { WeatherPanel } from './weather'
import { WeatherSummary, cachedCurrent } from './weather-summary'
import { ManualWeatherFields, manualSummary, type WeatherField } from './manual-weather'

const occasionIcons = {
  daily: Coffee,
  work: BriefcaseBusiness,
  formal: Gem,
  sport: Dumbbell,
  travel: Plane,
  date: Heart,
  party: PartyPopper,
  home: House,
}

const empty: Requirements = {
  rotation_mode: 'normal',
  occasion_codes: [],
  style_codes: null,
  season_codes: [],
  custom_tag_ids: [],
  notes: null,
  weather_override: null,
}
export const draftSchema = z.object({
  requirements: requirementsSchema,
  manual: z.boolean(),
  temperature: z.string(),
  condition: z.string(),
})
function loadDraft(key: string, submitted?: Requirements) {
  try {
    return draftSchema.parse(JSON.parse(localStorage.getItem(key) ?? 'null'))
  } catch {
    return {
      requirements: submitted ?? empty,
      manual: !!submitted?.weather_override,
      temperature: submitted?.weather_override
        ? String(submitted.weather_override.temperature_c)
        : '',
      condition: submitted?.weather_override?.condition ?? '',
    }
  }
}

export function ConditionsPanel({
  storageKey,
  onGenerate,
  busy = false,
  generateBlocked = false,
  manualWeatherRequired = false,
  submitted,
  city = null,
  templateSlot,
  templateContext = '城市、天气、日期、季节与单品锁定',
}: {
  storageKey: string
  templateSlot?: HTMLElement | null
  templateContext?: string
  onGenerate?: (requirements: Requirements) => void
  busy?: boolean
  generateBlocked?: boolean
  manualWeatherRequired?: boolean
  submitted?: Requirements
  city?: City | null
}) {
  const client = useQueryClient()
  const missingTagButton = useRef<HTMLButtonElement>(null)
  const optionsRef = useRef<HTMLDetailsElement>(null)
  const weatherRef = useRef<HTMLDetailsElement>(null)
  const temperatureRef = useRef<HTMLInputElement>(null)
  const conditionRef = useRef<HTMLInputElement>(null)
  const [initial] = useState(() => loadDraft(storageKey, submitted))
  const form = useForm<Requirements>({ defaultValues: initial.requirements })
  const [manual, setManual] = useState(initial.manual)
  const [temperature, setTemperature] = useState(initial.temperature)
  const [condition, setCondition] = useState(initial.condition)
  const [validation, setValidation] = useState('')
  const [weatherError, setWeatherError] = useState<WeatherField | null>(null)
  const taxonomy = useQuery({ queryKey: ['taxonomy'], queryFn: getTaxonomy })
  const tags = useQuery({
    queryKey: ['tags'],
    queryFn: () =>
      api('/tags', z.array(z.object({ id: z.uuid(), name: z.string(), version: z.int() }))),
  })
  const values = form.watch()
  useEffect(() => {
    localStorage.setItem(
      storageKey,
      JSON.stringify({ requirements: values, manual, temperature, condition }),
    )
  }, [storageKey, values, manual, temperature, condition])
  const preview = useMutation({
    mutationFn: previewConditions,
    onError: () => {
      void tags.refetch()
    },
  })
  const missingTags = tags.isSuccess
    ? values.custom_tag_ids.filter((id) => !tags.data.some((tag) => tag.id === id))
    : []
  const extras = [
    values.style_codes === null ? '' : values.style_codes.length ? '自选风格' : '风格不限',
    values.season_codes.length ? `${values.season_codes.length} 个季节` : '',
    values.custom_tag_ids.length ? `${values.custom_tag_ids.length} 个标签` : '',
  ].filter(Boolean)
  function changeSource(nextManual: boolean) {
    setManual(nextManual)
    setWeatherError(null)
    preview.reset()
  }
  function changeWeather(field: WeatherField, value: string) {
    if (field === 'temperature') setTemperature(value)
    else setCondition(value)
    if (weatherError === field) setWeatherError(null)
    preview.reset()
  }
  const manualReading = { temperature_c: temperature.trim() ? Number(temperature) : NaN, condition }
  function save(data: Requirements, generate = false) {
    if (generate && generateBlocked) return
    setWeatherError(null)
    if (missingTags.length) {
      setValidation('请先移除已删除标签。')
      if (optionsRef.current) optionsRef.current.open = true
      missingTagButton.current?.focus()
      return
    }
    setValidation('')
    const enteringManual = generate && !manual && manualWeatherRequired
    if (enteringManual) changeSource(true)
    const candidate = {
      ...data,
      weather_override: manual || enteringManual ? manualReading : null,
    }
    const parsed = requirementsSchema.safeParse(candidate)
    const issue = parsed.error?.issues[0]
    if (issue && issue.path[0] !== 'weather_override') {
      if (issue.path[0] === 'notes') form.setFocus('notes')
      setValidation(issue.path[0] === 'notes' ? '补充要求不能超过 1000 字。' : '请检查搭配条件。')
      return
    }
    if (enteringManual || !parsed.success) {
      if (weatherRef.current) weatherRef.current.open = true
      const field = issue?.path[1] === 'condition' ? 'condition' : 'temperature'
      const target = field === 'condition' ? conditionRef : temperatureRef
      if (enteringManual) {
        // 首次展开先引导填写，保留已有草稿，必须再次点击才生成。
        requestAnimationFrame(() => target.current?.focus())
      } else {
        setWeatherError(field)
        target.current?.focus()
      }
      return
    }
    localStorage.setItem(
      storageKey,
      JSON.stringify({ requirements: parsed.data, manual, temperature, condition }),
    )
    if (generate && onGenerate) onGenerate(parsed.data)
    else preview.mutate(parsed.data)
  }
  const templates = (
    <TemplateControl
      values={values}
      disabled={busy || preview.isPending || !taxonomy.isSuccess || !tags.isSuccess}
      taxonomy={taxonomy.data?.fields ?? {}}
      tags={tags.data ?? []}
      context={templateContext}
      onApply={(next) => {
        form.reset(next)
        preview.reset()
        setValidation('')
        setWeatherError(null)
        const ready = manual
          ? requirementsSchema.shape.weather_override.safeParse(manualReading).success
          : cachedCurrent(client, city)
        if (!ready && weatherRef.current) weatherRef.current.open = true
        return !!ready
      }}
    />
  )
  return (
    <section className="panel profile-panel conditions-panel">
      {templateSlot ? createPortal(templates, templateSlot) : templates}
      <form
        noValidate
        className="attribute-form"
        onChange={() => preview.reset()}
        onSubmit={form.handleSubmit((data) => save(data))}
      >
        <fieldset className="plain-fieldset" disabled={preview.isPending || busy}>
          <details
            ref={weatherRef}
            className="condition-weather"
            open={
              (initial.manual &&
                (!submitted?.weather_override ||
                  initial.temperature !== String(submitted.weather_override.temperature_c) ||
                  initial.condition !== submitted.weather_override.condition)) ||
              undefined
            }
          >
            <summary>
              <CloudSun size={19} aria-hidden="true" />
              天气与城市
              {manual ? (
                <span>{manualSummary(temperature, condition)}</span>
              ) : (
                <WeatherSummary city={city} />
              )}
              <ChevronDown size={16} className="condition-chevron" aria-hidden="true" />
            </summary>
            <WeatherPanel
              city={city}
              draftKey={storageKey}
              manual={manual}
              onSourceChange={changeSource}
            />
            {manual && (
              <ManualWeatherFields
                temperature={temperature}
                condition={condition}
                temperatureRef={temperatureRef}
                conditionRef={conditionRef}
                error={weatherError}
                onChange={changeWeather}
              />
            )}
          </details>
          <Choices
            label="场合"
            icons={occasionIcons}
            hint="可多选"
            options={taxonomy.data?.fields.occasion_codes ?? {}}
            value={values.occasion_codes}
            onChange={(v) => form.setValue('occasion_codes', v)}
          />
          <FeedbackSuggestion
            notes={values.notes ?? ''}
            onApply={(notes) => {
              form.setValue('notes', notes)
              preview.reset()
            }}
          />
          <RotationChoice
            value={values.rotation_mode}
            onChange={(mode) => form.setValue('rotation_mode', mode)}
          />
          <label className="condition-notes">
            补充要求
            <textarea
              aria-label="本次补充要求"
              rows={1}
              maxLength={1000}
              {...form.register('notes')}
              placeholder="选填，如轻便、适合步行"
            />
          </label>
          <details
            ref={optionsRef}
            className="condition-options"
            open={initial.requirements.custom_tag_ids.length > 0 || undefined}
          >
            <summary>
              <SlidersHorizontal size={17} aria-hidden="true" />
              更多条件
              <span>
                {extras.join(' · ') || (tags.data?.length ? '风格、季节与标签' : '风格与季节')}
              </span>
              <ChevronDown size={16} className="condition-chevron" aria-hidden="true" />
            </summary>
            <label>
              风格来源
              <select
                value={values.style_codes === null ? 'preferences' : 'override'}
                onChange={(e) =>
                  form.setValue('style_codes', e.target.value === 'preferences' ? null : [])
                }
              >
                <option value="preferences">使用最新长期偏好</option>
                <option value="override">本次单独指定</option>
              </select>
            </label>
            {values.style_codes !== null && (
              <Choices
                label="本次风格（不选表示本次不限制）"
                options={taxonomy.data?.fields.style_codes ?? {}}
                value={values.style_codes}
                onChange={(v) => form.setValue('style_codes', v)}
              />
            )}
            <Choices
              label="季节"
              options={taxonomy.data?.fields.seasons ?? {}}
              value={values.season_codes}
              onChange={(v) => form.setValue('season_codes', v)}
            />
            {!!tags.data?.length && (
              <Choices
                label="自定义标签"
                options={Object.fromEntries(tags.data?.map((tag) => [tag.id, tag.name]) ?? [])}
                value={values.custom_tag_ids}
                onChange={(v) => form.setValue('custom_tag_ids', v)}
              />
            )}
            {missingTags.length > 0 && (
              <div className="notice">
                <p>请移除 {missingTags.length} 个已失效标签后保存。</p>
                <Button
                  type="button"
                  ref={missingTagButton}
                  variant="outline"
                  onClick={() => {
                    form.setValue(
                      'custom_tag_ids',
                      values.custom_tag_ids.filter((id) => !missingTags.includes(id)),
                    )
                    preview.reset()
                    setValidation('')
                  }}
                >
                  移除已删除标签
                </Button>
              </div>
            )}
          </details>
          <div className="condition-actions action-grid">
            {onGenerate && (
              <Button
                type="button"
                disabled={generateBlocked}
                aria-describedby={generateBlocked ? 'anchor-blocked-hint' : undefined}
                onClick={form.handleSubmit((data) => save(data, true))}
              >
                <Sparkles size={18} aria-hidden="true" />
                {busy ? '正在处理搭配…' : '生成搭配'}
              </Button>
            )}
            <Button type="submit" variant="outline" className="condition-check">
              <ClipboardCheck size={17} aria-hidden="true" />
              {preview.isPending ? '正在核对…' : '核对条件'}
            </Button>
          </div>
          {generateBlocked && (
            <p id="anchor-blocked-hint" className="form-hint">
              指定单品不可用，可先填写其他条件。
              <a className="text-link" href="#anchor-notice">
                查看单品状态
              </a>
            </p>
          )}
        </fieldset>
      </form>
      {(validation || preview.error || taxonomy.error || tags.error) && (
        <p role="alert" className="error">
          {validation || (preview.error ?? taxonomy.error ?? tags.error)?.message}
          {(taxonomy.error || tags.error) && (
            <Button
              variant="outline"
              onClick={() => {
                if (taxonomy.error) void taxonomy.refetch()
                if (tags.error) void tags.refetch()
              }}
            >
              重试读取选项
            </Button>
          )}
        </p>
      )}
      {preview.data && (
        <div role="status" className="notice">
          <strong>条件已核对，未生成搭配</strong>
          <p>
            生效风格：
            {preview.data.effective_preferences.style_codes
              .map((v) => taxonomy.data?.fields.style_codes?.[v] ?? v)
              .join('、') || '不指定'}{' '}
          </p>
          {preview.data.requirements.weather_override && (
            <p>
              手动天气：{preview.data.requirements.weather_override.temperature_c}℃ ·{' '}
              {preview.data.requirements.weather_override.condition}
            </p>
          )}
          <p>生成时会重新检查天气和穿衣偏好。</p>
        </div>
      )}
    </section>
  )
}
