import type { Revision } from './api'

type Piece = Revision['items'][number]

const slots = new Map<string, [string, number]>([
  ['top', ['上装', 1]],
  ['outerwear', ['外套', 2]],
  ['dress', ['连衣裙', 2]],
  ['bottom', ['下装', 3]],
  ['shoes', ['鞋', 4]],
  ['bag', ['包', 5]],
  ['hat', ['帽子', 5]],
  ['scarf', ['围巾', 5]],
  ['belt', ['腰带', 5]],
  ['jewelry', ['首饰', 5]],
  ['other_accessory', ['其他配饰', 5]],
])

export function slotLabel(slot: string) {
  return slots.get(slot)?.[0] ?? slot
}

export function pieceName(item: Piece) {
  return String(item.attributes.name || slotLabel(item.slot))
}

function position(item: Piece) {
  return item.source === 'suggestion' ? 6 : (slots.get(item.slot)?.[1] ?? 5)
}

// Use the same reading, focus and visual order without changing the saved revision.
export function displayPieces(items: Piece[]) {
  return [...items].sort((a, b) => position(a) - position(b))
}
