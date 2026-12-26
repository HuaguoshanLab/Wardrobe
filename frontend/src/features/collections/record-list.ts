import { recordDay, type Favorite, type History, type Wear } from './api'
import type { Revision } from '../outfits'

type Row = {
  revision: Revision
  favorite?: Favorite
  wear?: Wear
  history?: History
}

// Explicitly saved references can outlive their history entry. Do not filter them
// against just the currently loaded page of history, or merge them back into it.
export function recordGroups({
  date,
  onlyFavorites,
  history,
  favorites,
  wears,
}: {
  date?: string
  onlyFavorites: boolean
  history: History[]
  favorites: Favorite[]
  wears: Wear[]
}) {
  const saved = new Map(favorites.map((f) => [f.revision_id, f]))
  const groups = new Map<string, Row[]>()
  function add(day: string, row: Row) {
    const entries = groups.get(day)
    if (entries) entries.push(row)
    else groups.set(day, [row])
  }
  if (date) {
    for (const wear of wears) {
      if (wear.worn_on !== date) continue
      const favorite = saved.get(wear.revision_id)
      if (!onlyFavorites || favorite) add(date, { wear, favorite, revision: wear.revision })
    }
  } else if (onlyFavorites) {
    // Use the same timeline as the unfiltered archive, even if favorites were added later.
    const outfits = [...saved.values()].sort(
      (a, b) => Date.parse(b.revision.created_at) - Date.parse(a.revision.created_at),
    )
    for (const favorite of outfits) {
      const { revision } = favorite
      add(recordDay(revision.created_at), { revision, favorite })
    }
  } else {
    for (const entry of history) {
      const { revision } = entry
      add(recordDay(revision.created_at), {
        revision,
        history: entry,
        favorite: saved.get(revision.id),
      })
    }
  }
  return groups
}
