/** 仅允许返回已知的站内页面。 */
function field(state: unknown, key: string) {
  if (!state || typeof state !== 'object' || !(key in state)) return null
  const value = (state as Record<string, unknown>)[key]
  return typeof value === 'string' ? value : null
}

export function wardrobeReturn(
  state: unknown,
  key: 'wardrobeReturn' | 'selectionReturn' = 'wardrobeReturn',
) {
  const value = field(state, key)
  return value && /^\/wardrobe(?:\?|$)/.test(value) ? value : null
}

// 从单品页打开的编辑器只返回当前单品。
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
  const search = field(state, 'wardrobeSearch')
  return { to: search ? `/wardrobe?${search}` : '/wardrobe', label: '返回衣橱' }
}
