import { GuidanceLine, MoreDetails } from '../../components/ui/guidance'
import type { Revision } from './api'

export function OutfitSummary({ revision }: { revision: Revision }) {
  if (revision.guidance) return <GuidanceLine value={revision.guidance} />
  // Legacy responses have no guidance. Use only the recorded snapshot.
  if (
    revision.source === 'manual' ||
    'reference_clues' in revision.request_snapshot ||
    !revision.unmet_requirements.length ||
    !revision.items.some((item) => item.source === 'wardrobe' && !item.attributes.warmth)
  )
    return null
  return (
    <GuidanceLine value={{ summary: '', attention: ['部分单品保暖程度未知，出门前留意气温。'] }} />
  )
}

export function OutfitNotes({ revision }: { revision: Revision }) {
  return (
    <MoreDetails key={revision.id} title="查看搭配依据" notes={revision.unmet_requirements}>
      {revision.reason.trim() && <p>{revision.reason}</p>}
    </MoreDetails>
  )
}
