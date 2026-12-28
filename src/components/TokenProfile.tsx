import { Globe, Github, Twitter, Copy, ChevronRight } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { toast } from "sonner";
import * as React from "react";
import OptimizedTokenLogo from "@/components/OptimizedTokenLogo";
import ShareScanResult from "@/components/ShareScanResult";
import ScanScene from "@/components/scene/ScanScene";
import { angleLook, overallLook, toneClass } from "@/lib/scoreBand";
import type { V3Score } from "../../supabase/functions/_shared/scoreText";

export interface ProfileCategory {
  key: string; // security, tokenomics, ...
  label: string;
  score: number | null; // null = not scored
}

interface TokenProfileProps {
  name: string;
  symbol: string;
  logo: string;
  address: string;
  website: string;
  twitter: string;
  github: string;
  price: number;
  priceChange: number;
  marketCap: string;
  overallScore?: number | null; // null = not scored
  partial?: boolean; // a security check without an agreed answer earned no points
  network?: string;
  chainId?: string;
  agentToken?: { category: string; agent_framework: string; coingecko_id: string } | null;
  /** the five angles, shown inside the hero: they are the product */
  categories?: ProfileCategory[];
  /** `byKeyboard`: opened with Enter or Space, or by a screen reader */
  onCategoryClick?: (key: string, byKeyboard: boolean) => void;
  /** the stored 3.x result; null for scans of 2.x, which keep their old words */
  scoring?: V3Score | null;
  /** one line under the verdict: when it was scanned, with which scoring */
  meta?: string;
  /** one more action for the chip row (the PDF button) */
  action?: React.ReactNode;
}

const AGENT_LABEL: Record<string, string> = {
  "ai-agent": "AI Agent",
  "ai-infrastructure": "AI Infrastructure",
  "ai-framework": "AI Framework",
  "ai-launchpad": "AI Launchpad",
};

/**
 * The scan result hero. The health score is the one number this screen exists for: it is the largest thing on it, in the
 * colour of its verdict, with the word beside it. The token sits in a full-bleed night scene lit in that colour; the five
 * angles and the market facts float on glass.
 */
export default function TokenProfile({
  name,
  symbol,
  logo,
  address,
  website,
  twitter,
  github,
  price,
  priceChange,
  marketCap,
  overallScore = null,
  partial = false,
  network = "ETH",
  chainId = "0x1",
  agentToken = null,
  categories = [],
  onCategoryClick,
  scoring = null,
  meta,
  action,
}: TokenProfileProps) {
  // what the number means, in the words of its scoring version: verdict, label, "not enough data", and what holds it down
  const look = overallLook(overallScore, scoring);
  const tone = look.tone;
  const scored = look.kind === "scored";
  const showAngles = look.kind !== "labelled" && categories.length > 0;
  const hasPrice = typeof price === "number" && price > 0;
  // 3.x says itself when a score is partial (the same words in the API and the report); older scans carry no flag, so there a
  // score built on fewer than five angles is partial
  const isPartial = partial || (!scoring && scored && categories.some((c) => c.score === null));

  // The horizon is placed by what is on the screen, never by a fixed number: on a phone just under the verdict (and the
  // finding, when there is one), on desktop under the whole left column, so the lit line never runs through a sentence.
  const sectionRef = React.useRef<HTMLElement>(null);
  const verdictRef = React.useRef<HTMLDivElement>(null);
  const actionsRef = React.useRef<HTMLDivElement>(null);
  const [horizon, setHorizon] = React.useState<string | undefined>(undefined);
  React.useLayoutEffect(() => {
    const section = sectionRef.current, verdict = verdictRef.current, actions = actionsRef.current;
    if (!section || !verdict || !actions) return;
    const place = () => {
      const top = section.getBoundingClientRect().top;
      const desktop = window.matchMedia("(min-width: 768px)").matches;
      const under = desktop ? actions.getBoundingClientRect().bottom + 32 : verdict.getBoundingClientRect().bottom + 44;
      setHorizon(`${Math.round(under - top)}px`);
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(section); ro.observe(verdict); ro.observe(actions);
    return () => ro.disconnect();
  }, [look.kind, look.detail, look.finding, partial, meta, name]);

  const shortenAddress = (addr: string) => `${addr.slice(0, 6)}...${addr.slice(-4) || ""}`;
  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(address);
      toast("Address copied to clipboard");
    } catch (err) {
      // ignore
    }
  };

  const formatMarketCap = (cap: string) => {
    const v = parseFloat(cap?.toString().replace(/[^0-9.]/g, "")) || 0;
    if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
    if (v >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
    if (v >= 1e3) return `$${(v / 1e3).toFixed(2)}K`;
    return `$${v.toFixed(2)}`;
  };

  // Format price for display (handles very small prices)
  const formatPrice = (p: number) => {
    if (p >= 1) {
      return p.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    } else if (p >= 0.01) {
      return p.toFixed(4);
    } else if (p >= 0.0001) {
      return p.toFixed(6);
    } else if (p > 0) {
      return p.toFixed(8);
    }
    return "0.00";
  };

  const socials = [
    website && { label: "Website", href: website.startsWith("http") ? website : `https://${website}`, Icon: Globe },
    twitter && { label: "X/Twitter", href: twitter.startsWith("http") ? twitter : `https://twitter.com/${twitter.replace("@", "")}`, Icon: Twitter },
    github && { label: "GitHub", href: github.startsWith("http") ? github : `https://github.com/${github.replace(/^@/, "")}`, Icon: Github },
  ].filter(Boolean) as { label: string; href: string; Icon: typeof Globe }[];

  return (
    <section
      ref={sectionRef}
      className={`on-scene ${toneClass(tone)} relative isolate overflow-hidden`}
      aria-label={`${name} scan result`}
    >
      <ScanScene seed={`${chainId}:${address}`} horizon={horizon} tone={tone} />

      {/* the same column as the page below, so the hero and the body share their edges */}
      <div className="container relative px-4 md:px-6">
        <div className="mx-auto grid max-w-6xl gap-x-12 gap-y-6 pb-12 pt-8 md:grid-cols-2 md:grid-rows-[auto_auto] md:pb-40 md:pt-12 lg:gap-x-16">
          {/* the verdict */}
          <div ref={verdictRef} className="min-w-0 md:self-end">
            {agentToken && (
              <div className="mb-6 flex flex-wrap items-center gap-2">
                <span className="glass inline-flex h-8 items-center rounded-full px-4 text-sm font-medium">
                  {AGENT_LABEL[agentToken.category] ?? "AI"}
                </span>
                {agentToken.agent_framework && agentToken.agent_framework !== "unknown" && (
                  <span className="glass inline-flex h-8 items-center rounded-full px-4 text-sm font-medium">
                    {agentToken.agent_framework.charAt(0).toUpperCase() + agentToken.agent_framework.slice(1)} Framework
                  </span>
                )}
                <a href="/ai-agents" className="inline-flex min-h-[44px] items-center text-sm underline-offset-4 hover:underline">
                  View all AI Agents →
                </a>
              </div>
            )}

            <p className="on-scene-muted text-sm">{scored ? `${name} health score` : name}</p>
            {scored ? (
              <>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="display-number">{Math.round(overallScore as number)}</span>
                  <span className="display-unit">/100</span>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2 text-xl font-medium">
                  <span className="h-2 w-2 rounded-full bg-tone shadow-[0_0_12px_hsl(var(--tone))]" />
                  <span className="tone-ink">{look.word}</span>
                  {isPartial && <span className="on-scene-muted text-sm font-normal">· Partial score</span>}
                </div>
                {/* 3.x: the finding that sets the maximum of this score sits with the number it explains */}
                {look.detail && <p className="mt-2 max-w-md text-base font-medium leading-snug [text-shadow:0_0_12px_hsl(222_40%_4%)]">{look.detail}</p>}
              </>
            ) : (
              /* no number is a state of its own (a label, not enough data, not scored), never a dash the size of a score */
              <>
                <p className="mt-2 text-3xl font-medium">{look.word}</p>
                {look.finding && <p className="tone-ink mt-2 max-w-md text-base font-medium leading-snug">{look.finding}</p>}
                {look.detail && <p className="on-scene-muted mt-2 max-w-md text-base leading-snug [text-shadow:0_0_12px_hsl(222_40%_4%)]">{look.detail}</p>}
              </>
            )}
          </div>

          {/* the token, its five angles and its market facts on glass */}
          <div className="glass relative min-w-0 rounded-xl p-6 max-md:mt-16 md:col-start-2 md:row-span-2 md:row-start-1 md:self-center">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <OptimizedTokenLogo
                logo={logo}
                name={name}
                className="relative h-12 w-12 flex-shrink-0 rounded-full shadow-[0_0_0_1px_hsl(0_0%_100%/0.3),0_0_32px_hsl(var(--tone)/0.55)]"
                size={48}
              />
              <div className="min-w-0 flex-1">
                <h1 className="line-clamp-2 break-words text-xl font-semibold leading-tight tracking-normal" title={name}>{name}</h1>
                <span className="data on-scene-muted text-sm">${symbol.toUpperCase()}</span>
              </div>
              <div className="flex flex-shrink-0 items-baseline gap-2 max-[479px]:w-full max-[479px]:pl-16 min-[480px]:block min-[480px]:text-right md:max-lg:flex md:max-lg:w-full md:max-lg:pl-16 md:max-lg:text-left">
                <div className="data text-xl font-medium">{hasPrice ? `$${formatPrice(price)}` : "\u2014"}</div>
                {hasPrice && (
                  <div className="data text-sm" style={{ color: priceChange >= 0 ? "hsl(142 71% 66%)" : "hsl(0 92% 82%)" }}>
                    {priceChange >= 0 ? "+" : ""}
                    {priceChange.toFixed(2)}%
                  </div>
                )}
              </div>
            </div>

            {showAngles && (
              <ul className="mt-4 border-t border-white/15 pt-2">
                {categories.map((c) => {
                  const a = angleLook(c.key, c.score, scoring);
                  const more = [a.finding, ...a.notes].filter(Boolean) as string[];
                  return (
                    <li key={c.key} className={toneClass(a.tone)}>
                      <button
                        type="button"
                        onClick={(e) => onCategoryClick?.(c.key, e.detail === 0)}
                        className="group w-full py-2 text-left text-sm"
                        aria-label={[`${c.label}: ${c.score === null ? a.word : `${c.score} out of 100, ${a.word}`}`, ...more].join(". ")}
                      >
                        <span className="grid min-h-[28px] grid-cols-[7rem_1fr_2.5rem_1rem] items-center gap-4">
                          <span className="truncate">{c.label}</span>
                          <span className="h-1 overflow-hidden rounded-full bg-white/15">
                            <span className="block h-full rounded-full bg-tone" style={{ width: `${c.score ?? 0}%` }} />
                          </span>
                          <span className="data tone-ink text-right text-base font-medium">
                            {c.score === null ? "\u2014" : c.score}
                          </span>
                          <ChevronRight className="h-4 w-4 opacity-50 transition-opacity group-hover:opacity-100" />
                        </span>
                        {/* the word of the band, and for 3.x what holds the score down or what was missing */}
                        <span className="on-scene-muted block text-xs leading-snug">
                          <span className="tone-ink">{a.word}</span>
                          {more.length > 0 && <> · {more.join(" · ")}</>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className={`grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 border-t border-white/15 pt-4 ${showAngles ? "mt-2" : "mt-4"}`}>
              <div className="min-w-0">
                <div className="on-scene-muted text-xs">Market Cap</div>
                <div className="data mt-1 text-base font-medium">{(parseFloat(marketCap?.toString().replace(/[^0-9.]/g, "")) || 0) > 0 ? formatMarketCap(marketCap) : "\u2014"}</div>
              </div>
              <div className="min-w-0 border-l border-white/15 pl-4">
                <div className="on-scene-muted text-xs">Contract · {network.toUpperCase()}</div>
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button onClick={copyAddress} className="data -my-2 inline-flex min-h-[44px] max-w-full items-center gap-1 text-sm font-medium">
                        {shortenAddress(address)}
                        <Copy className="h-4 w-4 opacity-70" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>Click to copy address</TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
            </div>
          </div>

          {/* the scan date and the actions: under the verdict on desktop, after the card on a phone */}
          <div ref={actionsRef} className="min-w-0 max-md:rounded-xl max-md:bg-[hsl(222_40%_5%/0.6)] max-md:p-4 max-md:backdrop-blur-md md:col-start-1 md:row-start-2 md:self-start">
            {meta && <p className="on-scene-muted text-sm [text-shadow:0_0_12px_hsl(222_40%_4%)]">{meta}</p>}
            {socials.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {socials.map(({ label, href, Icon }) => (
                  <a key={label} href={href} target="_blank" rel="noopener noreferrer" className="glass-chip !px-0 w-11" aria-label={label}>
                    <Icon className="h-5 w-5" />
                  </a>
                ))}
              </div>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <ShareScanResult tokenAddress={address} chainId={chainId} tokenName={name} tokenSymbol={symbol} />
              {action}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
