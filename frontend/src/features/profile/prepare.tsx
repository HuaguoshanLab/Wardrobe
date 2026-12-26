import { PageHeader } from '../../components/ui/page-header'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams, useSearchParams, useLocation } from 'react-router'
import { AnchorNotice, useAnchor } from './anchor'
import { useOutfits, OutfitStatus } from '../outfits'
import { useWearablePreview } from '../wardrobe'
import { useLocalDay } from './use-local-day'
import { citySchema, getLocation } from './api'
import { ConditionsPanel } from './conditions'
import { WeatherSummary } from './weather-summary'
import { WeatherPanel } from './weather'
import './profile.css'

export function ConditionsPage() {
  const { sessionId } = useParams()
  const outfits = useOutfits(sessionId, true)
  const [params, setParams] = useSearchParams()
  const navigation = useLocation()
  const requestedAnchor = params.get('anchor')
  const seedAnchor = !outfits.session?.selected_revision_id
    ? (outfits.session?.locked_garment_ids[0] ?? null)
    : null
  const anchor = useAnchor(requestedAnchor ?? seedAnchor)
  const usageReturn =
    typeof navigation.state?.usageReturn === 'string' &&
    /^\/wardrobe\/usage(?:\?|$)/.test(navigation.state.usageReturn)
      ? (navigation.state.usageReturn as string)
      : null
  const garmentId = navigation.state?.garmentReturnId
  const garmentReturn =
    typeof garmentId === 'string' && /^[a-f0-9-]{36}$/i.test(garmentId)
      ? `/wardrobe/${garmentId}`
      : null
  const location = useQuery({ queryKey: ['location'], queryFn: getLocation })
  const city = location.data?.city ?? null
  const date = useLocalDay()
  const noAutomaticCity = location.isSuccess && !city?.id
  // The server can resolve an empty wardrobe without a weather reading.
  const wearable = useWearablePreview(noAutomaticCity && !anchor.id)
  const key = `wardrobe.conditions.${date}.${city ? JSON.stringify(city) : 'none'}`
  const snapshot = outfits.session?.revisions.find(
    (revision) => revision.id === outfits.session?.selected_revision_id,
  )?.weather_snapshot
  const snapshotCity = citySchema.nullable().safeParse(snapshot?.city)
  const restoreSubmitted =
    snapshot?.valid_for === date &&
    snapshotCity.success &&
    JSON.stringify(snapshotCity.data) === JSON.stringify(city)
  return (
    <div className="conditions-page subpage">
      <PageHeader
        title="搭配条件"
        backInHistory={!!garmentReturn}
        backState={garmentReturn ? navigation.state?.garmentState : undefined}
        backTo={garmentReturn ?? usageReturn ?? (sessionId ? `/outfits/${sessionId}` : '/')}
        backLabel={garmentReturn ? '返回单品详情' : usageReturn ? '返回穿着统计' : '返回穿搭'}
      />
      <AnchorNotice
        anchor={anchor}
        busy={outfits.busy}
        returnTo={usageReturn ?? '/wardrobe/usage'}
        onRemove={() => {
          if (requestedAnchor !== null) {
            const next = new URLSearchParams(params)
            next.delete('anchor')
            setParams(next, { replace: true, state: navigation.state })
          } else void outfits.patch({ locked_garment_ids: [] })
        }}
      />
      {location.isError && (
        <p className="error" role="alert">
          {location.error.message}
        </p>
      )}
      {location.isPending || outfits.loading ? (
        <p role="status">正在载入默认城市…</p>
      ) : (
        <>
          <div className="today-setup">
            <ConditionsPanel
              key={`${key}.${outfits.session?.id ?? 'none'}`}
              storageKey={`${key}.${outfits.session?.id ?? 'none'}`}
              templateContext={`城市（${city?.name ?? '未设置'}）、日期（${date}）、天气、季节及 ${requestedAnchor ? 1 : (outfits.session?.locked_garment_ids.length ?? 0)} 件单品锁定`}
              onGenerate={(requirements) => {
                if (!anchor.blocked) outfits.generate(requirements, requestedAnchor ?? undefined)
              }}
              busy={outfits.busy}
              generateBlocked={anchor.blocked}
              manualWeatherRequired={
                noAutomaticCity && (!!anchor.id || wearable.data?.length !== 0)
              }
              submitted={
                outfits.session
                  ? {
                      ...outfits.session.requirements,
                      weather_override: restoreSubmitted
                        ? outfits.session.requirements.weather_override
                        : null,
                    }
                  : undefined
              }
              weather={
                <WeatherPanel
                  key={key}
                  city={city}
                  draftKey={`${key}.${outfits.session?.id ?? 'none'}`}
                />
              }
              weatherSummary={<WeatherSummary city={city} />}
            />
          </div>
          <OutfitStatus controller={outfits} compact />
          {requestedAnchor === null && (
            <details className="prepare-session">
              <summary>其他操作</summary>
              <p className="muted">开启独立搭配，清除本次选择和锁定；历史结果仍然保留。</p>
              <div className="actions">
                <button
                  className="button button-outline"
                  disabled={outfits.busy}
                  onClick={outfits.newSession}
                >
                  开始新的搭配
                </button>
                {outfits.session && (
                  <Link className="text-link" to={`/outfits/${outfits.session.id}`}>
                    返回当前搭配
                  </Link>
                )}
              </div>
            </details>
          )}
        </>
      )}
    </div>
  )
}
