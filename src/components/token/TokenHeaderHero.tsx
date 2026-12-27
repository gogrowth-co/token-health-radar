"use client"
import ScanScene from "@/components/scene/ScanScene"
import { scoreBand, scoreTone, toneClass } from "@/lib/scoreBand"

type Props = {
  symbol: string
  name: string
  heroUrl?: string
  logoUrl?: string
  overallScore?: number | null
  currentPrice?: number | null
  marketCap?: number | null
}

export default function TokenHeaderHero({ symbol, name, logoUrl, overallScore, currentPrice, marketCap }: Props) {
  const scored = typeof overallScore === "number"
  const tone = scoreTone(overallScore)

  return (
    <header className={`on-scene ${toneClass(tone)} relative isolate overflow-hidden rounded-xl border [--horizon:70%]`} aria-label={`${symbol} hero header`}>
      {/* the scene, not the token's cover picture: the cover has its own score drawn in and would show the number twice */}
      <ScanScene rings={false} />
      {/* scrim for legibility, lit from below in the colour of the verdict */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2" style={{ background: "radial-gradient(80% 100% at 50% 100%, hsl(var(--tone) / 0.28), transparent)" }} />

      <div className="relative grid gap-8 p-6 md:grid-cols-2 md:items-end md:p-8">
        <div className="min-w-0">
          <span className="glass inline-flex h-8 items-center gap-2 rounded-full px-4 text-sm font-medium">
            <span className="h-2 w-2 rounded-full bg-tone shadow-[0_0_12px_hsl(var(--tone))]" />
            {scored ? scoreBand(overallScore) : "Score not available"}
          </span>
          <p className="on-scene-muted mt-8 text-sm">{name} overall score</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="display-number">{scored ? overallScore : "\u2014"}</span>
            {scored && <span className="display-unit">/100</span>}
          </div>
        </div>

        <div className="glass rounded-xl p-6">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/90">
              {logoUrl
                ? <img
                    src={logoUrl}
                    alt={`${symbol} logo`}
                    className="h-full w-full object-cover"
                    loading="eager"
                    decoding="async"
                    width={48}
                    height={48}
                  />
                : <span className="text-sm font-semibold text-black">{symbol.slice(0,4).toUpperCase()}</span>}
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-xl font-semibold leading-tight">{name}</h2>
              <span className="data on-scene-muted text-sm">({symbol})</span>
            </div>
          </div>
          {(!!currentPrice || !!marketCap) && (
            <div className="mt-6 grid grid-cols-2 gap-4 border-t border-white/15 pt-4">
              {!!currentPrice && (
                <div className="min-w-0">
                  <div className="on-scene-muted text-xs">Price</div>
                  <div className="data mt-1 text-base font-medium">${currentPrice.toFixed(4)}</div>
                </div>
              )}
              {!!marketCap && (
                <div className="min-w-0">
                  <div className="on-scene-muted text-xs">Market cap</div>
                  <div className="data mt-1 text-base font-medium">${marketCap >= 1e9 ? `${(marketCap/1e9).toFixed(1)}B` : marketCap >= 1e6 ? `${(marketCap/1e6).toFixed(0)}M` : `${(marketCap/1e3).toFixed(0)}K`}</div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
