import { z } from 'zod'
import type { Garment } from '../../wardrobe'
import { today } from '../api'

export const pickedSchema = z.object({
  id: z.uuid(),
  version: z.int(),
  name: z.string(),
  image_url: z.string(),
  availability: z.enum(['available', 'unavailable']),
  issue: z.string(),
})
export type Picked = z.infer<typeof pickedSchema>
export const pick = (g: Garment): Picked => ({
  id: g.id,
  version: g.version,
  name: g.name || '未命名单品',
  image_url: g.image_url,
  availability: g.availability,
  issue: g.is_demo || g.ownership !== 'owned' ? '已退出或不是正式单品，请移除' : '',
})
export const draftSchema = z.object({
  items: z.array(pickedSchema).max(20),
  mode: z.enum(['save', 'wear']),
  date: z.string(),
  notes: z.string(),
  acknowledged: z.boolean(),
})
export type Draft = z.infer<typeof draftSchema>
export const emptyDraft = (): Draft => ({
  items: [],
  mode: 'save',
  date: today(),
  notes: '',
  acknowledged: false,
})
