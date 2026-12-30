import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, Plus, Undo2, X } from 'lucide-react'
import { z } from 'zod'
import { getTaxonomy } from '../wardrobe'
import { Button } from '../../components/ui/button'
import { colors } from '../../components/ui/color-swatches'
import { Sheet, SheetFooter } from '../../components/ui/sheet'
import { LeaveGuard } from '../../components/ui/leave-guard'
import { clueSchema, type Clue, type Reference } from './api'

const layers = { unknown: '未指定', inner: '内层', outer: '外层', single: '单层' }
const draftSchema = z.object({ version: z.int(), clues: z.array(clueSchema).max(12) })
export function readDraft(id: string) {
  try {
    return draftSchema.parse(
      JSON.parse(localStorage.getItem(`wardrobe.reference.draft:${id}`) ?? 'null'),
    )
  } catch {
    return null
  }
}
export function ReferenceEditor({
  value,
  busy,
  onSave,
  onDirty,
  onClose,
}: {
  value: Reference
  busy: boolean
  onDirty: (dirty: boolean) => void
  onSave: (clues: Clue[], version: number) => void
  onClose?: () => void
}) {
  const key = `wardrobe.reference.draft:${value.id}`
  const [draft, setDraft] = useState(
    () => readDraft(value.id) ?? { version: value.version, clues: value.clues },
  )
  const [opened, setOpened] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [removed, setRemoved] = useState<{ index: number; clue: Clue } | null>(null)
  const [unsaved, setUnsaved] = useState(false)
  const rows = useRef<HTMLDivElement>(null)
  const conflict = draft.version !== value.version
  const dirty = conflict || JSON.stringify(draft.clues) !== JSON.stringify(value.clues)
  useEffect(() => onDirty(dirty), [dirty, onDirty])
  const taxonomy = useQuery({ queryKey: ['taxonomies'], queryFn: getTaxonomy })
  const fields = taxonomy.data?.fields
  function edit(clues: Clue[], version = draft.version) {
    const next = { version, clues }
    setDraft(next)
    try {
      if (version === value.version && JSON.stringify(clues) === JSON.stringify(value.clues))
        localStorage.removeItem(key)
      else localStorage.setItem(key, JSON.stringify(next))
      setUnsaved(false)
    } catch {
      setUnsaved(true)
    }
  }
  function change(index: number, fields: Partial<Clue>) {
    edit(draft.clues.map((c, i) => (i === index ? { ...c, ...fields } : c)))
  }
  function toggle(index: number | null) {
    setOpened(index)
    setAdding(false)
    if (index !== null)
      requestAnimationFrame(() => {
        const button = rows.current?.children[index]?.querySelector('button')
        button?.focus({ preventScroll: true })
        button?.scrollIntoView?.({ block: 'nearest' })
      })
  }
  const showCategories = adding || !draft.clues.length
  return (
    <section className="reference-editor" aria-label="核对单品">
      <div className="ref-heading">
        <h2>核对单品</h2>
        {draft.clues.length > 0 && <small>{draft.clues.length} 件</small>}
      </div>
      {dirty && !conflict && !unsaved && <small role="status">修改已暂存，返回后可继续。</small>}
      {unsaved && <p role="alert">草稿未能保存，请先确认再离开。</p>}
      {taxonomy.isPending && <p role="status">正在读取单品选项…</p>}
      {taxonomy.error && (
        <p role="alert">
          无法读取单品选项。<Button onClick={() => void taxonomy.refetch()}>重新读取</Button>
        </p>
      )}
      {conflict && (
        <div className="notice" role="alert">
          <p>这张图的线索已更新。核对下方草稿后再确认。</p>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => edit(draft.clues, value.version)}
          >
            保留线索并采用最新版本
          </Button>
        </div>
      )}
      {fields && (
        <div ref={rows} className="ref-rows">
          {draft.clues.map((clue, index) => {
            const summary = [
              ...clue.color_codes.map((c) => fields.color_codes[c] ?? c),
              ...clue.style_codes.map((c) => fields.style_codes[c] ?? c),
              ...(clue.layer === 'unknown' ? [] : [layers[clue.layer]]),
            ].join(' · ')
            return (
              <div key={index} className="ref-line">
                <button
                  className="ref-clue-summary"
                  aria-expanded={opened === index}
                  disabled={busy}
                  onClick={() => toggle(opened === index ? null : index)}
                >
                  <span className="ref-clue-title">
                    <strong>{fields.category[clue.category] ?? clue.category}</strong>
                    <span className="ref-swatches">
                      {clue.color_codes.map(
                        (code) =>
                          colors[code] && (
                            <i key={code} aria-hidden="true" style={{ background: colors[code] }} />
                          ),
                      )}
                    </span>
                  </span>
                  <span className="ref-tags">{summary || '补充颜色或风格'}</span>
                  <ChevronDown size={17} aria-hidden="true" />
                </button>
                {opened === index && (
                  <fieldset
                    disabled={busy}
                    className="reference-clue"
                    aria-label={`参考单品 ${index + 1}`}
                  >
                    <div className="ref-pair">
                      <label>
                        品类
                        <select
                          value={clue.category}
                          onChange={(e) =>
                            change(index, {
                              category: clueSchema.shape.category.parse(e.target.value),
                            })
                          }
                        >
                          {Object.entries(fields.category).map(([code, name]) => (
                            <option value={code} key={code}>
                              {name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        层次
                        <select
                          value={clue.layer}
                          onChange={(e) =>
                            change(index, { layer: clueSchema.shape.layer.parse(e.target.value) })
                          }
                        >
                          {Object.entries(layers).map(([code, name]) => (
                            <option value={code} key={code}>
                              {name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    {(['color_codes', 'style_codes'] as const).map((field) => {
                      const max = field === 'color_codes' ? 5 : 3
                      return (
                        <fieldset key={field} className="wardrobe-choice-group">
                          <legend>
                            {field === 'color_codes' ? '颜色' : '风格'} · {clue[field].length}/{max}
                          </legend>
                          <div className="wardrobe-chips">
                            {Object.entries(fields[field]).map(([code, name]) => {
                              const active = clue[field].includes(code)
                              return (
                                <button
                                  type="button"
                                  key={code}
                                  aria-pressed={active}
                                  disabled={!active && clue[field].length >= max}
                                  onClick={() =>
                                    change(index, {
                                      [field]: active
                                        ? clue[field].filter((v) => v !== code)
                                        : [...clue[field], code],
                                    })
                                  }
                                >
                                  {field === 'color_codes' && colors[code] && (
                                    <i
                                      className="reference-swatch"
                                      aria-hidden="true"
                                      style={{ background: colors[code] }}
                                    />
                                  )}
                                  {name}
                                </button>
                              )
                            })}
                          </div>
                        </fieldset>
                      )
                    })}
                    <div className="ref-heading">
                      <button
                        type="button"
                        className="ref-text danger"
                        aria-label={`移除参考单品 ${index + 1}`}
                        onClick={() => {
                          setRemoved({ index, clue })
                          edit(draft.clues.filter((_, i) => i !== index))
                          toggle(null)
                        }}
                      >
                        <X size={16} aria-hidden="true" />
                        移除这件
                      </button>
                      <Button
                        variant="outline"
                        onClick={() => {
                          toggle(null)
                          rows.current?.children[index]?.querySelector('button')?.focus()
                        }}
                      >
                        完成
                      </Button>
                    </div>
                  </fieldset>
                )}
              </div>
            )
          })}
        </div>
      )}
      {removed && (
        <div role="status" className="ref-heading">
          已移除{fields?.category[removed.clue.category] ?? '单品'}
          <button
            className="ref-text"
            disabled={busy}
            onClick={() => {
              const next = [...draft.clues]
              next.splice(removed.index, 0, removed.clue)
              edit(next)
              setRemoved(null)
              toggle(null)
            }}
          >
            <Undo2 size={16} aria-hidden="true" />
            撤销移除
          </button>
        </div>
      )}
      {fields && draft.clues.length < 12 && (
        <>
          {draft.clues.length > 0 && (
            <button
              type="button"
              className="ref-text"
              disabled={busy}
              aria-expanded={adding}
              onClick={() => {
                setOpened(null)
                setAdding(!adding)
              }}
            >
              <Plus size={17} aria-hidden="true" />
              {adding ? '收起品类' : '添加参考单品'}
            </button>
          )}
          {showCategories && (
            <fieldset disabled={busy} className="ref-categories">
              <legend>选择要参考的单品</legend>
              {Object.entries(fields.category).map(([code, name]) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => {
                    setRemoved(null)
                    edit([
                      ...draft.clues,
                      {
                        category: clueSchema.shape.category.parse(code),
                        color_codes: [],
                        style_codes: [],
                        layer: 'unknown',
                      },
                    ])
                    toggle(draft.clues.length)
                  }}
                >
                  {name}
                </button>
              ))}
            </fieldset>
          )}
        </>
      )}
      <div className="ref-actions action-grid">
        {onClose && !dirty && (
          <Button disabled={busy} variant="outline" onClick={onClose}>
            返回搭配
          </Button>
        )}
        {dirty && (
          <Button disabled={busy} variant="outline" onClick={() => setRestoring(true)}>
            还原修改
          </Button>
        )}
        {(!value.confirmed || dirty) && (!!draft.clues.length || value.clues.length > 0) && (
          <Button
            disabled={busy || !fields || conflict}
            onClick={() => onSave(draft.clues, draft.version)}
          >
            {draft.clues.length ? '确认这些单品' : '确认清空单品'}
          </Button>
        )}
      </div>
      <Sheet title="还原单品？" open={restoring} onOpenChange={setRestoring}>
        <p>放弃本次修改，恢复到{value.confirmed ? '上次确认的内容' : '图片分析结果'}。</p>
        <SheetFooter>
          <Button variant="outline" onClick={() => setRestoring(false)}>
            继续编辑
          </Button>
          <Button
            className="button-danger"
            disabled={busy}
            onClick={() => {
              edit(value.clues, value.version)
              setRemoved(null)
              toggle(null)
              setRestoring(false)
            }}
          >
            确认还原
          </Button>
        </SheetFooter>
      </Sheet>
      <LeaveGuard dirty={unsaved} />
    </section>
  )
}
