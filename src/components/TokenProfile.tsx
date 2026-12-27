import { Globe, Github, Twitter, Copy } from "lucide-react";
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
import { scoreBand, scoreTone, toneClass } from "@/lib/scoreBand";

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
  description?: string;
  network?: string;
  chainId?: string;
  agentToken?: { category: string; agent_framework: string; coingecko_id: string } | null;
}

const AGENT_LABEL: Record<string, string> = {
  "ai-agent": "AI Agent",
  "ai-infrastructure": "AI Infrastructure",
  "ai-framework": "AI Framework",
  "ai-launchpad": "AI Launchpad",
};

/**
 * The scan result hero. The health score is the one number this screen exists for, so it is the largest
 * thing on it; the token sits in a full-bleed scene lit in the colour of its verdict, and the market
 * facts float on glass below it.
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
  description,
  network = "ETH",
  chainId = "0x1",
  agentToken = null,
}: TokenProfileProps) {
  const tone = scoreTone(overallScore);
  const scored = typeof overallScore === "number";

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
    <section className={`on-scene ${toneClass(tone)} relative isolate overflow-hidden [--horizon:62%] lg:[--horizon:84%]`} aria-label={`${name} scan result`}>
      <ScanScene rings={false} />

      <div className="container relative max-w-6xl px-4 pb-12 pt-8 md:pb-16 md:pt-12">
        <div className="grid gap-8 lg:grid-cols-2 lg:items-end lg:gap-16">
          {/* the verdict */}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="glass inline-flex h-8 items-center gap-2 rounded-full px-4 text-sm font-medium">
                <span className="h-2 w-2 rounded-full bg-tone shadow-[0_0_12px_hsl(var(--tone))]" />
                {scored ? scoreBand(overallScore) : "Not scored"}
              </span>
              {agentToken && (
                <>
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
                </>
              )}
            </div>

            <p className="on-scene-muted mt-8 text-sm">
              {name} {scored ? (partial ? "partial score" : "health score") : "health score"}
            </p>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="display-number">{scored ? Math.round(overallScore as number) : "\u2014"}</span>
              {scored && <span className="display-unit">/100</span>}
            </div>

            {description && (
              <p className="on-scene-muted mt-8 line-clamp-3 max-w-xl text-base leading-relaxed" title={description}>
                {description}
              </p>
            )}
          </div>

          {/* the token in the scene, its facts on glass */}
          <div className="min-w-0">
            <div className="relative mx-auto flex h-40 items-center justify-center md:h-48">
              <div className="scene-rings" style={{ left: "50%", top: "50%" }} aria-hidden="true" />
              <OptimizedTokenLogo
                logo={logo}
                name={name}
                className="relative h-20 w-20 rounded-full shadow-[0_0_0_1px_hsl(0_0%_100%/0.3),0_0_48px_hsl(var(--tone)/0.6)]"
                size={80}
              />
            </div>

            <div className="glass rounded-xl p-6">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="truncate text-xl font-semibold">{name}</h2>
                  <span className="data on-scene-muted text-sm">${symbol.toUpperCase()}</span>
                </div>
                <div className="text-right">
                  <div className="data text-xl font-medium">${formatPrice(price)}</div>
                  <div className="data text-sm" style={{ color: priceChange >= 0 ? "hsl(142 71% 62%)" : "hsl(0 92% 78%)" }}>
                    {priceChange >= 0 ? "+" : ""}
                    {priceChange.toFixed(2)}%
                  </div>
                </div>
              </div>

              <div className="mt-6 grid grid-cols-2 gap-4 border-t border-white/15 pt-4">
                <div className="min-w-0">
                  <div className="on-scene-muted text-xs">Market Cap</div>
                  <div className="data mt-1 text-base font-medium">{formatMarketCap(marketCap)}</div>
                </div>
                <div className="min-w-0 border-l border-white/15 pl-4">
                  <div className="on-scene-muted text-xs">Contract · {network.toUpperCase()}</div>
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          onClick={copyAddress}
                          className="data -my-2 inline-flex min-h-[44px] items-center gap-2 text-base font-medium"
                        >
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

            <div className="mt-4 flex flex-wrap items-center gap-2">
              {socials.map(({ label, href, Icon }) => (
                <a
                  key={label}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="glass-chip !px-0 w-11"
                  aria-label={label}
                >
                  <Icon className="h-5 w-5" />
                </a>
              ))}
              <ShareScanResult tokenAddress={address} chainId={chainId} tokenName={name} tokenSymbol={symbol} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
