import { execFileSync } from 'node:child_process'
import { request, type FullConfig } from '@playwright/test'

export default async function preflight(config: FullConfig) {
  const phase = config.metadata.phase
  const project = `wardrobe-p7-${phase}`
  const networkName = `${project}_default`
  const baseURL = `http://localhost:810${phase}`
  if (
    !Number.isInteger(phase) ||
    phase < 1 ||
    phase > 9 ||
    config.projects.some((p) => p.use.baseURL !== baseURL)
  )
    throw new Error('Unexpected P7 regression target')
  for (const name of ['api', 'worker', 'controller', 'db', 'web']) {
    const [container] = JSON.parse(
      execFileSync('docker', ['inspect', `${project}-${name}-1`], { encoding: 'utf8' }),
    )
    if (
      container.Config.Labels['com.docker.compose.project'] !== project ||
      container.Config.Labels['com.docker.compose.service'] !== name
    )
      throw new Error('Unexpected Compose project or service')
    if (name === 'web') {
      const [binding] = container.NetworkSettings.Ports['80/tcp'] ?? []
      if (binding?.HostIp !== '127.0.0.1' || binding.HostPort !== `810${phase}`)
        throw new Error('Browser target must match the isolated Compose web port')
    }
    if (
      name !== 'web' &&
      JSON.stringify(Object.keys(container.NetworkSettings.Networks)) !==
        JSON.stringify([networkName])
    )
      throw new Error('Backend must only use the isolated internal network')
    for (const mount of container.Mounts)
      if (mount.Type === 'volume' && !mount.Name.startsWith(`${project}_`))
        throw new Error('Refusing a shared volume')
    if (['api', 'worker', 'controller'].includes(name)) {
      const env: string[] = container.Config.Env
      if (
        !env.includes('WARDROBE_PROVIDER_MODE=fake') ||
        !env.includes('WARDROBE_RECOGNITION_MODE=fake')
      )
        throw new Error('Both providers must be Fake')
      if (
        env.some((value) =>
          /^WARDROBE_(QWEN_API_KEY|QWEATHER_API_KEY|QWEATHER_TOKEN)=.+/.test(value),
        )
      )
        throw new Error('Real credentials are forbidden')
    }
  }
  const [network] = JSON.parse(
    execFileSync('docker', ['network', 'inspect', networkName], {
      encoding: 'utf8',
    }),
  )
  if (!network.Internal) throw new Error('Regression network must block external services')
  const context = await request.newContext({ baseURL })
  try {
    const response = await context.get('/api/v1/capabilities')
    if (!response.ok()) throw new Error('Isolated capabilities endpoint is unavailable')
    const { data } = await response.json()
    if (
      data.provider_mode !== 'fake' ||
      data.recognition !== 'fake' ||
      data.weather !== 'unconfigured'
    )
      throw new Error('HTTP target is not the isolated Fake configuration')
  } finally {
    await context.dispose()
  }
}
