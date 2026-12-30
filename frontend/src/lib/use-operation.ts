import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { api } from './http'
import { operationId } from './id'

const operationSchema = z.object({
  path: z.string(),
  method: z.enum(['POST', 'PATCH', 'DELETE']),
  body: z.json().optional(),
  version: z.number().optional(),
  key: z.string(),
})
type Operation = z.infer<typeof operationSchema>
export function useOperation(
  namespace: string,
  onSuccess?: (
    value: z.infer<ReturnType<typeof z.json>>,
    path: string,
    method: Operation['method'],
  ) => void,
  accepts?: (value: unknown) => boolean,
) {
  const storageKey = `wardrobe.${namespace}.pending`
  const client = useQueryClient()
  const [pending, setPending] = useState<Operation | null>(() => {
    try {
      const operation = operationSchema.parse(
        JSON.parse(localStorage.getItem(storageKey) ?? 'null'),
      )
      // 下线的整理请求不能阻塞单品编辑，也不能以新操作的名义重发。
      if (operation.path.startsWith('/organization/')) return null
      const { body, path } = operation
      if (
        path.startsWith('/garments/') &&
        body &&
        typeof body === 'object' &&
        !Array.isArray(body)
      ) {
        if (path.endsWith('/edit') && body.decision != null) return null
        if (
          path.endsWith('/lifecycle') &&
          (body.action === 'decision' || body.impact_token != null)
        )
          return null
      }
      return operation
    } catch {
      return null
    }
  })
  const [notice, setNotice] = useState('')
  const mutation = useMutation({
    mutationFn: async (op: Operation) => {
      setNotice('')
      localStorage.setItem(storageKey, JSON.stringify(op))
      setPending(op)
      const value = await api(op.path, z.json(), {
        method: op.method,
        headers: {
          'Idempotency-Key': op.key,
          ...(op.version ? { 'If-Match': String(op.version) } : {}),
        },
        body: op.body === undefined ? undefined : JSON.stringify(op.body),
      })
      if (accepts && !accepts(value)) throw new Error('无法确认保存结果，请重试同一操作。')
      localStorage.removeItem(storageKey)
      setPending(null)
      setNotice('操作已保存。')
      await client.invalidateQueries()
      onSuccess?.(value, op.path, op.method)
      return value
    },
  })
  return {
    pending,
    notice,
    error: mutation.error,
    busy: mutation.isPending || !!pending,
    sending: mutation.isPending,
    send: (
      path: string,
      method: Operation['method'],
      body?: Operation['body'],
      version?: number,
    ) => {
      if (pending || mutation.isPending) return
      mutation.mutate({ path, method, body, version, key: operationId() })
    },
    resend: () => pending && !mutation.isPending && mutation.mutate(pending),
    discard: () => {
      localStorage.removeItem(storageKey)
      setPending(null)
      mutation.reset()
      void client.invalidateQueries()
    },
  }
}
export type OperationController = ReturnType<typeof useOperation>
