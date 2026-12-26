import './conditions.css'
import { TemplateControl } from './templates/control'
import { FeedbackSuggestion } from './feedback-suggestion'
import { ChevronDown, CloudSun, SlidersHorizontal, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { useMutation, useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { Button } from '../../components/ui/button'
import { api } from '../../lib/http'
import { getTaxonomy } from '../wardrobe'
import { Choices } from './choices'
import { RotationChoice } from './rotation-choice'
import { previewConditions, requirementsSchema, type Requirements } from './api'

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
  weather,
  weatherSummary,
  templateContext = '城市、天气、日期、季节与单品锁定',
}: {
  storageKey: string
  templateContext?: string
  onGenerate?: (requirements: Requirements) => void
  busy?: boolean
  generateBlocked?: boolean
  manualWeatherRequired?: boolean
  submitted?: Requirements
  weatherSummary?: ReactNode
  weather?: ReactNode
}) {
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
  const [weatherError, setWeatherError] = useState('')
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
  function save(data: Requirements, generate = false) {
    if (generate && generateBlocked) return
    setWeatherError('')
    if (missingTags.length) {
      setValidation('请先移除已删除标签。')
      if (optionsRef.current) optionsRef.current.open = true
      missingTagButton.current?.focus()
      return
    }
    setValidation('')
    if (generate && !manual && manualWeatherRequired) {
      setManual(true)
      if (weatherRef.current) weatherRef.current.open = true
      setWeatherError('请先填温度和天气，再生成搭配。')
      requestAnimationFrame(() => temperatureRef.current?.focus())
      return
    }
    const candidate = {
      ...data,
      weather_override: manual
        ? { temperature_c: temperature.trim() ? Number(temperature) : NaN, condition }
        : null,
    }
    const parsed = requirementsSchema.safeParse(candidate)
    if (!parsed.success) {
      setWeatherError('请输入 -90 至 60℃ 的温度和天气现象，0℃ 有效。')
      if (weatherRef.current) weatherRef.current.open = true
      const target = parsed.error.issues[0].path.includes('condition')
        ? conditionRef
        : temperatureRef
      target.current?.focus()
      return
    }
    localStorage.setItem(
      storageKey,
      JSON.stringify({ requirements: parsed.data, manual, temperature, condition }),
    )
    if (generate && onGenerate) onGenerate(parsed.data)
    else preview.mutate(parsed.data)
  }
  return (
    <section className="panel profile-panel conditions-panel">
      <div className="conditions-heading">
        <h2>今天想怎么穿？</h2>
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
            setWeatherError('')
            if (weatherRef.current) weatherRef.current.open = true
          }}
        />
      </div>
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
            onChange={() => setWeatherError('')}
          >
            <summary>
              <CloudSun size={18} aria-hidden="true" />
              天气与城市
              {manual ? (
                <span>
                  手动 · {temperature || '—'}℃ · {condition || '待填写'}
                </span>
              ) : (
                (weatherSummary ?? <span>自动获取 · 可修改</span>)
              )}
              <ChevronDown size={16} className="condition-chevron" aria-hidden="true" />
            </summary>
            {weather}
            <label>
              天气来源
              <select
                value={manual ? 'manual' : 'qweather'}
                onChange={(e) => setManual(e.target.value === 'manual')}
              >
                <option value="qweather">使用有效的和风天气</option>
                <option value="manual">手动填写 / 覆盖</option>
              </select>
            </label>
            {weatherError && (
              <p id="condition-weather-error" role="alert" className="error">
                {weatherError}
              </p>
            )}
            {manual && (
              <div className="manual-weather-fields">
                <label>
                  手动温度（℃）
                  <input
                    ref={temperatureRef}
                    aria-describedby={weatherError ? 'condition-weather-error' : undefined}
                    type="number"
                    step="any"
                    min="-90"
                    max="60"
                    required
                    value={temperature}
                    onChange={(e) => setTemperature(e.target.value)}
                  />
                </label>
                <label>
                  天气现象
                  <input
                    ref={conditionRef}
                    aria-describedby={weatherError ? 'condition-weather-error' : undefined}
                    required
                    maxLength={80}
                    value={condition}
                    onChange={(e) => setCondition(e.target.value)}
                    placeholder="例如：阴天、小雨"
                  />
                </label>
              </div>
            )}
          </details>
          <Choices
            label="场合"
            options={taxonomy.data?.fields.occasion_codes ?? {}}
            value={values.occasion_codes}
            onChange={(v) => form.setValue('occasion_codes', v)}
          />
          <FeedbackSuggestion
            notes={values.notes ?? ''}
            onApply={(notes) => form.setValue('notes', notes)}
          />
          <RotationChoice
            value={values.rotation_mode}
            onChange={(mode) => form.setValue('rotation_mode', mode)}
          />
          <label className="condition-notes">
            本次补充要求
            <textarea
              rows={2}
              maxLength={1000}
              {...form.register('notes')}
              placeholder="例如，今天想穿得轻便些"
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
              <span>{extras.join(' · ') || '风格、季节与标签'}</span>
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
            <Choices
              label="自定义标签"
              options={Object.fromEntries(tags.data?.map((tag) => [tag.id, tag.name]) ?? [])}
              value={values.custom_tag_ids}
              onChange={(v) => form.setValue('custom_tag_ids', v)}
            />
            {missingTags.length > 0 && (
              <div className="notice">
                <p>草稿中有 {missingTags.length} 个标签已删除，请移除后保存。其他条件会保留。</p>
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
          <div className="condition-actions">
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
              {preview.isPending ? '正在核对…' : '核对条件'}
            </Button>
          </div>
          {generateBlocked && (
            <p id="anchor-blocked-hint" className="form-hint">
              指定单品尚不能参与搭配，其他条件可以继续填写。
              <a className="text-link" href="#anchor-notice">
                查看单品状态
              </a>
            </p>
          )}
          <p className="form-hint condition-hint">最多生成 3 套 · 草稿自动保存在本浏览器</p>
        </fieldset>
      </form>
      {(validation || preview.error || taxonomy.error || tags.error) && (
        <p role="alert" className="error">
          {validation || (preview.error ?? taxonomy.error ?? tags.error)?.message}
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
