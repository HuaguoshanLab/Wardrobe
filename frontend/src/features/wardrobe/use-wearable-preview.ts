import { useQuery } from '@tanstack/react-query'
import { getGarments } from './api'

export function useWearablePreview(enabled: boolean) {
  return useQuery({
    queryKey: ['garments', 'wearable-preview'],
    queryFn: async () => {
      // Include unassigned items. The all-locations filter also excludes the demo wardrobe.
      const { items } = await getGarments(
        new URLSearchParams({ availability: 'available', location_mode: 'all', limit: '4' }),
      )
      return items
        .filter(
          (item) =>
            !item.is_demo && item.ownership === 'owned' && item.availability === 'available',
        )
        .slice(0, 4)
    },
    enabled,
    retry: false,
  })
}
