/** Only known in-app management routes can become a detail's return destination. */
function field(state: unknown, key: string) {
  if (!state || typeof state !== 'object' || !(key in state)) return null
  const value = (state as Record<string, unknown>)[key]
  return typeof value === 'string' ? value : null
}

export function seasonalReturn(state: unknown) {
  const value = field(state, 'seasonalReturn')
  return value && /^\/wardrobe\/seasonal\/[0-9a-f-]{36}(?:[?#].*)?$/i.test(value) ? value : null
}

export function careReturn(state: unknown) {
  const value = field(state, 'careReturn')
  return value && /^\/wardrobe\/care(?:[?#].*)?$/.test(value) ? value : null
}

export function wardrobeReturn(
  state: unknown,
  key: 'wardrobeReturn' | 'selectionReturn' = 'wardrobeReturn',
) {
  const value = field(state, key)
  return value && /^\/wardrobe(?:\?|$)/.test(value) ? value : null
}

// A detail may itself have been opened from a filtered list, inventory or statistics.
export function detailOrigin(state: unknown, id: string) {
  if (field(state, 'garmentReturnId') !== id) return null
  return {
    to: `/wardrobe/${id}`,
    state: (state as { garmentState?: unknown }).garmentState,
    label: '返回单品详情',
  }
}

export function garmentReturn(state: unknown) {
  const selection = wardrobeReturn(state, 'selectionReturn')
  if (selection) return { to: selection, label: '返回衣橱' }
  const care = careReturn(state)
  if (care) return { to: care, label: '返回洗衣清单' }
  const seasonal = seasonalReturn(state)
  if (seasonal) return { to: seasonal, label: '返回本轮整理' }
  for (const [key, prefix, label] of [
    ['usageReturn', '/wardrobe/usage', '返回穿着统计'],
    ['inventoryReturn', '/wardrobe/inventory', '返回盘点'],
    ['organizationReturn', '/wardrobe/organization', '返回整理清单'],
  ]) {
    const value = field(state, key)
    if (value?.startsWith(prefix)) return { to: value, label }
  }
  const search = field(state, 'wardrobeSearch')
  return { to: search ? `/wardrobe?${search}` : '/wardrobe', label: '返回衣橱' }
}
