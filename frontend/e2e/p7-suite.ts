import { defineConfig } from '@playwright/test'
import config from '../playwright.config'

// Each historical entry point includes all earlier stages.
const scenarios = [
  'rotation-isolated.scenario.ts',
  'feedback-isolated.scenario.ts',
  'usage-isolated.scenario.ts',
  'care-isolated.scenario.ts',
  'locations-isolated.scenario.ts',
  'templates-isolated.scenario.ts',
  'travel-isolated.scenario.ts',
  'reference-isolated.scenario.ts',
]

export function p7Suite(phase: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9) {
  const baseURL = `http://localhost:810${phase}`
  if (process.env.P7_ISOLATED_REGRESSION !== '1' || process.env.E2E_BASE_URL !== baseURL)
    throw new Error(`Requires the isolated wardrobe-p7-${phase} Fake stack at ${baseURL}`)

  return defineConfig({
    ...config,
    metadata: { phase },
    testMatch: [
      'manual-outfits-isolated.scenario.ts',
      'manual-outfits-ui.spec.ts',
      'manual-design.spec.ts',
      'collections.spec.ts',
      'outfits.spec.ts',
      ...scenarios.slice(0, phase - 1),
    ],
    outputDir: process.env.P7_BROWSER_RESULTS ?? `../data/acceptance/p7-${phase}/browser-results`,
    globalSetup: './e2e/p7-preflight.ts',
    timeout: 120000,
  })
}
