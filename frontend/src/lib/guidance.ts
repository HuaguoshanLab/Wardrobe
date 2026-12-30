import { z } from 'zod'
import type { components } from '../generated/api'

export const guidanceSchema = z.object({
  summary: z.string(),
  attention: z.array(z.string()),
}) satisfies z.ZodType<components['schemas']['Guidance']>
