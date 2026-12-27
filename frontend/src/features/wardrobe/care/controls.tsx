import { LocationInput } from '../locations/input'
import { Button } from '../../../components/ui/button'
import { actions, type CareAction } from './api'
import type { CareDraft } from './state'

const groups: { label: string; values: CareAction[] }[] = [
  { label: '标签操作', values: ['tags_add', 'tags_remove'] },
  { label: '收纳位置', values: ['location_set', 'location_clear'] },
]

export function CareControls({
  draft,
  onChange,
  tags,
  busy,
  loading = false,
}: {
  draft: CareDraft
  onChange: (d: CareDraft) => void
  tags: { id: string; name: string }[]
  busy: boolean
  loading?: boolean
}) {
  const choices = groups.find((group) => group.values.includes(draft.action))
  return (
    <fieldset disabled={busy} className="care-controls">
      {choices ? (
        <div className="quick-choices" role="group" aria-label={choices.label}>
          {choices.values.map((action) => (
            <button
              type="button"
              key={action}
              aria-pressed={action === draft.action}
              onClick={() => onChange({ ...draft, action })}
            >
              {actions[action]}
            </button>
          ))}
        </div>
      ) : null}
      {draft.action.startsWith('tags_') && (
        <>
          {loading && <p role="status">正在读取标签…</p>}
          <div className="care-tags" role="group" aria-label="选择标签">
            {tags.map((t) => (
              <label key={t.id}>
                <input
                  type="checkbox"
                  checked={draft.tag_ids.includes(t.id)}
                  disabled={!draft.tag_ids.includes(t.id) && draft.tag_ids.length >= 30}
                  onChange={() =>
                    onChange({
                      ...draft,
                      tag_ids: draft.tag_ids.includes(t.id)
                        ? draft.tag_ids.filter((id) => id !== t.id)
                        : [...draft.tag_ids, t.id],
                    })
                  }
                />
                {t.name}
              </label>
            ))}
          </div>
          {!loading && draft.tag_ids.some((id) => !tags.some((t) => t.id === id)) && (
            <div role="alert">
              <p>所选标签已删除或尚未读取，请重新核对。</p>
              <Button variant="outline" onClick={() => onChange({ ...draft, tag_ids: [] })}>
                清除标签选择
              </Button>
            </div>
          )}
        </>
      )}
      {draft.action === 'location_set' && (
        <LocationInput
          label="新收纳位置"
          value={draft.location}
          disabled={busy}
          onChange={(value) => onChange({ ...draft, location: value })}
        />
      )}
      {draft.action === 'location_clear' && <p className="notice">将清空所选单品的位置。</p>}
    </fieldset>
  )
}
