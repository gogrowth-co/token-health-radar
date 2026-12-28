"use client"
import { useRef } from "react"
import { useHorizonUnder } from "@/components/scene/useHorizonUnder"
import ScanScene from "@/components/scene/ScanScene"
import { reportLook, toneClass, type ScoreTone } from "@/lib/scoreBand"
import { scoreBand } from "@/utils/scoreDisplay"

type Props = {
  symbol: string
  name: string
  heroUrl?: string
  logoUrl?: string
  overallScore?: number | null
  currentPrice?: number | null
  marketCap?: number | null
  emptyText?: string // what stands where the score would be: "Stablecoin: no score", "Not enough data"
  partial?: boolean
  limited?: boolean // 3.x: a finding sets the maximum of this score
  v3?: boolean // a report of scoring 3.x
}

export default function TokenHeaderHero({ symbol, name, logoUrl, overallScore, currentPrice, marketCap, emptyText = "Score not available", partial = false, limited = false, v3 = false }: Props) {
  const scored = typeof overallScore === "number"
  // the same bands and words as the category cards of this page; a finding that limits the score turns the light red
  const band = scoreBand(overallScore)
  const legacyTone: ScoreTone = limited ? "critical" : ({ good: "healthy", medium: "risk", bad: "critical", none: "none" } as const)[band]
  const scoredNow = typeof overallScore === "number"
  const legacyWord = limited ? "High Risk" : ({ good: "Excellent", medium: "Moderate", bad: "High Risk", none: emptyText } as const)[band]
  // no score: say why, never a verdict
  // a 3.x report reads the same verdict as the scan page (Healthy, Moderate risk, Elevated risk, High risk)
  const v3Look = v3 && scoredNow ? reportLook(overallScore, limited) : null
  const word = !scoredNow ? emptyText : v3Look?.word ?? legacyWord
  const tone: ScoreTone = !scoredNow ? "none" : v3Look?.tone ?? legacyTone

  // the horizon sits 32 px under the verdict, measured: it never runs through the words
  const sectionRef = useRef<HTMLElement & HTMLDivElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  const horizon = useHorizonUnder(sectionRef, textRef, 32)

  return (
    <header ref={sectionRef} className={`on-scene ${toneClass(tone)} relative isolate overflow-hidden rounded-xl border`} aria-label={`${symbol} hero header`}>
      {/* the scene, not the token's cover picture: the cover has its own score drawn in and would show the number twice */}
      <ScanScene seed={symbol} horizon={horizon} tone={tone} />
      {/* scrim for legibility, lit from below in the colour of the verdict */}

      <div className="relative grid gap-8 p-6 md:grid-cols-2 md:items-end md:px-8 md:pb-24 md:pt-12">
        <div ref={textRef} className="min-w-0">
          <p className="on-scene-muted text-sm">{name} overall score</p>
          {scored ? (
            <>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="display-number">{overallScore}</span>
              <span className="display-unit">/100</span>
            </div>
            <div className="mt-4 flex items-center gap-2 text-xl font-medium">
              <span className="h-2 w-2 rounded-full bg-tone shadow-[0_0_12px_hsl(var(--tone))]" />
              <span className="tone-ink">{word}{scored && partial ? " · Partial score" : ""}</span>
            </div>
            </>
          ) : (
            <p className="mt-2 text-3xl font-medium">{word}</p>
          )}
        </div>

        <div className="glass rounded-xl p-6 max-md:mt-8">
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
