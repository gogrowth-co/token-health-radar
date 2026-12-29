import LoadError from "@/components/LoadError";
import { isConnectionError } from "@/lib/fetchWithLimit";
import { PRO_SCANS_PER_MONTH } from "@/lib/plans";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import TokenProfile from "@/components/TokenProfile";
import CategoryTabs from "@/components/CategoryTabs";
import HolderWarningBanner from "@/components/HolderWarningBanner";
import ScoreFindings from "@/components/ScoreFindings";
import ScanLimitIndicator from "@/components/ScanLimitIndicator";
import UpgradeModal from "@/components/UpgradeModal";
import RefreshScanButton from "@/components/RefreshScanButton";
import GenerateReportButton from "@/components/GenerateReportButton";
import DownloadReportButton from "@/components/DownloadReportButton";
import TestSocialLinksButton from "@/components/TestSocialLinksButton";
import CopilotPanel from "@/components/copilot/CopilotPanel";
import { isMcpEnabled } from "@/lib/config/mcp-config";
import { toast } from "sonner";
import { Loader2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { checkUserHasProAccess } from "@/integrations/supabase/client";
import { useIsMobile } from "@/hooks/use-mobile";
import { useUserRole } from "@/hooks/useUserRole";
import { normalizeChainId } from "@/utils/tokenCacheUtils";
import { normalizeAddress } from "@/utils/addressUtils";
import { getChainConfigByMoralisId } from "../../supabase/functions/_shared/chainConfig";
import { asV3, isLabelled, isV3Version, limitSummary, type V3Score } from "../../supabase/functions/_shared/scoreText";

enum ScanCategory {
  Security = "security",
  Tokenomics = "tokenomics", 
  Liquidity = "liquidity",
  Community = "community",
  Development = "development"
}

const NO_ANSWER = "no_answer";

export default function ScanResult() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, isAuthenticated } = useAuth();
  const isMobile = useIsMobile();
  const { isAdmin } = useUserRole();
  const [scanData, setScanData] = useState<any>(null);
  // Which token the shown scanData belongs to ("chain:address").
  const [scanDataKey, setScanDataKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ScanCategory>(ScanCategory.Security);
  const [scanLimitData, setScanLimitData] = useState<any>(null);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [attempt, setAttempt] = useState(0);
  
  // Get parameters from URL - support both formats and chain with normalization
  const tokenFromParam = searchParams.get("token") || "";
  const addressFromParam = searchParams.get("address") || "";
  const rawTokenAddress = tokenFromParam || addressFromParam; // Use token param first, fallback to address
  const tokenAddress = normalizeAddress(rawTokenAddress); // CRITICAL: Normalize to lowercase
  // Cache tables store every address lowercased (enforce_lowercase_address trigger),
  // including case-sensitive Solana mints, so DB lookups must use the lowercase key.
  const dbAddress = tokenAddress.toLowerCase();
  const chainId = normalizeChainId(searchParams.get("chain") || "0x1"); // Normalize chain ID
  const coinGeckoId = searchParams.get("id") || "";
  const isLimited = searchParams.get("limited") === "true";

  console.log("ScanResult: URL params:", {
    token: tokenFromParam,
    address: addressFromParam,
    rawTokenAddress,
    normalizedTokenAddress: tokenAddress,
    rawChain: searchParams.get("chain"),
    normalizedChainId: chainId,
    coinGeckoId,
    isLimited
  });

  // Check user's scan access status. Waits for the result to load so a bad
  // link or failed lookup never spends a Pro scan.
  const currentKey = `${chainId}:${tokenAddress}`;
  const hasScanData = !!scanData && scanDataKey === currentKey;
  // The stored 3.x result; null for scans of 2.x, which render exactly as before.
  const scoring: V3Score | null = asV3(scanData?.scoring);
  // A stablecoin or wrapped token has a label and no scores: there is no full result to spend a Pro scan on.
  const labelled = !!scoring && isLabelled(scoring);
  useEffect(() => {
    const checkScanAccess = async () => {
      if (isAuthenticated && hasScanData) {
        try {
          // Opening a full result spends a Pro scan (once per token).
          const accessData = await checkUserHasProAccess(
            tokenAddress && chainId && !isLimited && !labelled ? { tokenAddress, chainId } : undefined
          );
          setScanLimitData(accessData);
        } catch (error) {
          console.error("Error checking scan access:", error);
        }
      }
    };

    checkScanAccess();
  }, [isAuthenticated, hasScanData, tokenAddress, chainId, isLimited, labelled]);

  useEffect(() => {
    const loadScanData = async () => {
      const dataKey = `${chainId}:${tokenAddress}`;
      let shown = false; // a recent copy is on the page already: a failed refresh must not replace it
      try {
        setLoading(true);
        setError(null);

        console.log("ScanResult: Loading data for token:", tokenAddress, "Chain:", chainId, "CoinGecko ID:", coinGeckoId);

        if (!tokenAddress) {
          console.error("ScanResult: No token address found in URL params");
          setError("No token address provided");
          return;
        }

        // Stale-while-revalidate: Check for cached scan data first
        const cacheKey = `scan_data_${tokenAddress.toLowerCase()}_${chainId}`;
        const cachedDataStr = localStorage.getItem(cacheKey);

        if (cachedDataStr) {
          try {
            const cachedEntry = JSON.parse(cachedDataStr);
            const cacheAge = Date.now() - cachedEntry.timestamp;
            const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

            // written by a page version that did not know 3.x: it would show the old words until the fresh data lands
            const oldShape = isV3Version(cachedEntry.data?.scoringVersion) && !asV3(cachedEntry.data?.scoring);

            if (cacheAge < CACHE_TTL && !oldShape) {
              console.log(`[CACHE] Using cached scan data (age: ${Math.round(cacheAge / 1000)}s)`);
              setScanDataKey(dataKey);
              setScanData(cachedEntry.data);
              shown = true;
              setLoading(false); // Show cached data immediately!
              // Continue to fetch fresh data in background below
            } else {
              console.log(`[CACHE] Cached data expired (age: ${Math.round(cacheAge / 1000)}s)`);
            }
          } catch (cacheError) {
            console.warn("[CACHE] Failed to parse cached data:", cacheError);
          }
        }

        console.log("ScanResult: User authenticated:", isAuthenticated, "User ID:", user?.id);

        // Load scan data from database with chain support (fresh data)
        try {
          // First try to get token data - this is the primary table with chain support
          const { data: tokenData, error: tokenError } = await supabase
            .from('token_data_cache')
            .select('*')
            .eq('token_address', dbAddress)
            .eq('chain_id', chainId)
            .maybeSingle();

          if (tokenError) {
            console.error("[DB] token_data_cache query failed:", tokenError);
            throw isConnectionError(tokenError) ? new Error(NO_ANSWER) : new Error(`Failed to load token data: ${tokenError.message}`);
          }

          if (!tokenData) {
            console.warn("[DB] No token data found for address:", tokenAddress, "chain:", chainId);
            
            // Try fallback to localStorage
            const selectedTokenData = localStorage.getItem("selectedToken");
            if (selectedTokenData) {
              try {
                const selectedToken = JSON.parse(selectedTokenData);
                if (selectedToken.address === tokenAddress || selectedToken.id === coinGeckoId) {
                  console.log("ScanResult: Using fallback data from localStorage");
                  // Fallback summary only: not a real result, so no key (no scan spent).
                  setScanDataKey(null);
                  setScanData({
                    success: true,
                    token_address: tokenAddress,
                    chain_id: chainId,
                    overall_score: null,
                    token_info: {
                      name: selectedToken.name,
                      symbol: selectedToken.symbol,
                      logo_url: selectedToken.logo,
                      current_price_usd: selectedToken.price_usd || 0,
                      price_change_24h: selectedToken.price_change_24h || 0,
                      market_cap_usd: selectedToken.market_cap_usd || 0,
                      coingecko_id: selectedToken.id,
                      description: `${selectedToken.name} (${selectedToken.symbol})`,
                      website_url: "",
                      twitter_handle: "",
                      github_url: ""
                    },
                    security: { score: null, token_address: tokenAddress, chain_id: chainId },
                    tokenomics: { score: null, token_address: tokenAddress, chain_id: chainId },
                    liquidity: { score: null, token_address: tokenAddress, chain_id: chainId },
                    development: { score: null, token_address: tokenAddress, chain_id: chainId },
                    community: { score: null, token_address: tokenAddress, chain_id: chainId }
                  });
                  setLoading(false);
                  return;
                }
              } catch (e) {
                console.error("Error parsing selectedToken from localStorage:", e);
              }
            }
            
            setError("Token not found. Please try scanning the token again.");
            setLoading(false);
            return;
          }

          console.log("[DB] Token data found:", tokenData);

          // Now load all cache data with chain support
          const cacheQueries = [
            { name: 'security', query: supabase.from('token_security_cache').select('*').eq('token_address', dbAddress).eq('chain_id', chainId).maybeSingle() },
            { name: 'tokenomics', query: supabase.from('token_tokenomics_cache').select('*').eq('token_address', dbAddress).eq('chain_id', chainId).maybeSingle() },
            { name: 'liquidity', query: supabase.from('token_liquidity_cache').select('*').eq('token_address', dbAddress).eq('chain_id', chainId).maybeSingle() },
            { name: 'development', query: supabase.from('token_development_cache').select('*').eq('token_address', dbAddress).eq('chain_id', chainId).maybeSingle() },
            { name: 'community', query: supabase.from('token_community_cache').select('*').eq('token_address', dbAddress).eq('chain_id', chainId).maybeSingle() },
            { name: 'descOverride', query: supabase.from('token_description_overrides').select('description').eq('token_address', dbAddress).maybeSingle() },
            // Latest versioned scan (scoring v2+): the source of truth for scores. Caches still supply detail fields.
            { name: 'versionedScan', query: supabase.from('token_scans').select('score_total, scoring_version, dimension_scores, scanned_at, completeness_pct, top10_pct:field_data->chain->top10_pct->value, top10_status:field_data->chain->top10_pct->>status, top10_known_pct:field_data->chain->top10_excl_noncirculating_pct->value' as string).eq('token_address', dbAddress).eq('chain_id', chainId).not('scoring_version', 'is', null).order('scanned_at', { ascending: false }).limit(1).maybeSingle() },
            { name: 'agentToken', query: supabase.from('agent_tokens').select('category, agent_framework, coingecko_id').eq('token_address', tokenAddress).order('is_featured', { ascending: false }).limit(1).maybeSingle() }
          ];

          const cacheResults = await Promise.allSettled(cacheQueries.map(q => q.query));
          
          // A score that did not arrive must never read as "not scored", and an old score must never stand in for the latest scan.
          const lost = cacheResults.some((r, i) => !['descOverride', 'agentToken'].includes(cacheQueries[i].name) && (r.status === 'rejected' || (r.value as { error?: unknown }).error));
          if (lost) throw new Error(NO_ANSWER);

          // Process cache results with proper error handling
          const cacheData: any = {};
          let hasValidScores = false;
          
          cacheResults.forEach((result, index) => {
            const cacheName = cacheQueries[index].name;
            
            if (result.status === 'rejected') {
              console.error(`[DB] ${cacheName} cache query failed:`, result.reason);
              cacheData[cacheName] = { score: null, token_address: tokenAddress, chain_id: chainId };
            } else {
              const { data, error } = result.value;
              if (error) {
                console.error(`[DB] ${cacheName} cache error:`, error);
                cacheData[cacheName] = { score: null, token_address: tokenAddress, chain_id: chainId };
              } else {
                cacheData[cacheName] = data || { score: null, token_address: tokenAddress, chain_id: chainId };
                if (data && 'score' in data && (data as any).score > 0) {
                  hasValidScores = true;
                }
              }
            }
          });

          // Scores come from the latest versioned scan when there is one, so the page shows exactly what the
          // scanner stored in one atomic write (overall, per-dimension, "not scored"), not a recomputation.
          const scan = cacheData.versionedScan?.dimension_scores ? cacheData.versionedScan : null;
          const DIMS = ['security', 'tokenomics', 'liquidity', 'development', 'community'] as const;
          if (scan) {
            for (const d of DIMS) {
              const dim = scan.dimension_scores?.dimensions?.[d];
              const stored = typeof dim?.score === 'number' ? dim.score : null;
              cacheData[d] = { ...(cacheData[d] ?? { token_address: tokenAddress, chain_id: chainId }), score: stored };
            }
          }

          // Fallback for tokens without a versioned scan: same rule as scanner scoring v2 (_shared/scanner/scoring.ts):
          // a null dimension is "not scored" and is left out; a real 0 counts.
          // No overall unless security is scored and at least 3 of 5 dimensions are.
          const scoreOf = (row: { score?: unknown } | null | undefined): number | null => (typeof row?.score === 'number' ? row.score : null);
          const scores = [
            scoreOf(cacheData.security),
            scoreOf(cacheData.tokenomics),
            scoreOf(cacheData.liquidity),
            scoreOf(cacheData.development),
            scoreOf(cacheData.community)
          ].filter((score): score is number => score !== null);

          const overallScore = scan
            ? (typeof scan.dimension_scores?.overall === 'number' ? scan.dimension_scores.overall : null)
            : scoreOf(cacheData.security) !== null && scores.length >= 3
            ? Math.round(scores.reduce((acc, curr) => acc + curr, 0) / scores.length)
            : null;

          console.log("ScanResult: Calculated overall score:", overallScore, "from scores:", scores);

          const freshScanData = {
            success: true,
            token_address: tokenAddress,
            chain_id: chainId,
            overall_score: overallScore,
            partial: !!scan?.dimension_scores?.partial?.length,
            token_info: tokenData,
            lastUpdated: scan?.scanned_at ?? tokenData.created_at,
            scoringVersion: scan?.scoring_version ?? null,
            scoring: asV3(scan?.dimension_scores),
            // a disputed or implausible reading is not shown as a fact
            top10Pct: scan?.top10_status === 'ok' ? scan.top10_pct ?? null : null,
            top10KnownPct: scan?.top10_status === 'ok' ? scan.top10_known_pct ?? null : null,
            security: cacheData.security,
            tokenomics: cacheData.tokenomics,
            liquidity: cacheData.liquidity,
            development: cacheData.development,
            community: cacheData.community,
            descriptionOverride: cacheData.descOverride?.description || null,
            // Only a real agent_tokens row earns the AI badge; the fallback placeholder
            // above ({ score: null, ... }) has no category and must not render as "AI".
            agentToken: cacheData.agentToken?.category ? cacheData.agentToken : null,
          };

          setScanDataKey(dataKey);
          setScanData(freshScanData);

          // Cache the fresh data to localStorage for instant future loads
          try {
            const cacheKey = `scan_data_${tokenAddress.toLowerCase()}_${chainId}`;
            localStorage.setItem(cacheKey, JSON.stringify({
              data: freshScanData,
              timestamp: Date.now()
            }));
            console.log("[CACHE] Saved fresh scan data to localStorage");
          } catch (cacheError) {
            console.warn("[CACHE] Failed to save to localStorage:", cacheError);
          }

        } catch (dbError) {
          console.error("ScanResult: Database query error:", dbError);
          if (!shown) setError(dbError instanceof Error ? dbError.message : "Failed to load scan data from database");
        }

        setLoading(false);
      } catch (error) {
        console.error("ScanResult: Error loading scan data:", error);
        setError(error instanceof Error ? error.message : "Failed to load scan results");
        setLoading(false);
      }
    };

    loadScanData();
  }, [tokenAddress, chainId, coinGeckoId, attempt]); // Removed user and isAuthenticated to prevent unnecessary reloads

  const handleCategoryChange = (category: ScanCategory) => {
    setActiveTab(category);
  };

  const handleCategoryClick = (categoryName: string, byKeyboard: boolean) => {
    const category = categoryName as ScanCategory;
    setActiveTab(category);
    const detail = document.getElementById("category-detail");
    detail?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    // keyboard and screen reader users land on the panel they opened (not on the tab: its focus would pop the tooltip open)
    // a tap moves no focus: iPhone Safari would draw the keyboard outline around the whole panel
    if (byKeyboard) window.setTimeout(() => (detail?.querySelector('[role="tabpanel"][data-state="active"]') as HTMLElement | null)?.focus({ preventScroll: true }), 0);
  };

  // The signup bar waits until the verdict has left the screen: the first thing a visitor gets is the result, not an ask.
  const heroRef = useRef<HTMLDivElement>(null);
  const [pastHero, setPastHero] = useState(false);
  useEffect(() => {
    const el = heroRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setPastHero(!entry.isIntersecting && entry.boundingClientRect.bottom < 0), { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, [loading, scanData]);

  // Determine isPro based on user status and scan limits
  const isPro = () => {
    if (!isAuthenticated) return false; // Anonymous users never get Pro view
    if (isLimited) return false; // Explicitly limited
    if (!scanLimitData) return false; // Locked until the scan check answers
    return scanLimitData.hasPro; // Use the actual check result
  };

  if (loading) {
    return (
      <div className="flex flex-col min-h-screen">
        <Navbar />
        <main className="flex-1 container px-4 py-8 flex items-center justify-center">
          <div className="flex flex-col items-center gap-4">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
            <p className={isMobile ? "text-sm" : "text-base"}>Loading scan results...</p>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (error === NO_ANSWER) {
    return (
      <div className="flex flex-col min-h-screen">
        <Navbar />
        <main className="flex-1 container px-4 py-8 flex items-center justify-center">
          <LoadError as="h1" what="this scan result" note="It says nothing about the token." onRetry={() => setAttempt((n) => n + 1)}>
            <Button variant="outline" onClick={() => navigate("/")}>Back to search</Button>
          </LoadError>
        </main>
        <Footer />
      </div>
    );
  }

  if (error || !scanData) {
    return (
      <div className="flex flex-col min-h-screen">
        <Navbar />
        <main className="flex-1 container px-4 py-8 flex items-center justify-center">
          <div className={`w-full ${isMobile ? 'max-w-sm' : 'max-w-md'} text-center space-y-6`}>
            <div className="flex flex-col items-center">
              <div className={`${isMobile ? 'w-16 h-16' : 'w-20 h-20'} rounded-full bg-danger/10  flex items-center justify-center mb-4`}>
                <AlertCircle className={`${isMobile ? 'h-8 w-8' : 'h-10 w-10'} text-danger`} />
              </div>
              <h1 className={`${isMobile ? 'text-xl' : 'text-2xl'} font-bold`}>Failed to load scan results</h1>
              <p className={`text-muted-foreground mt-2 ${isMobile ? 'text-sm' : 'text-base'}`}>
                {error || "Token scan data not available."}
              </p>
              
              <div className={`flex ${isMobile ? 'flex-col w-full' : 'flex-row'} gap-4 mt-6`}>
                <Button variant="outline" onClick={() => navigate("/")} className={isMobile ? 'w-full' : ''}>
                  Back to Search
                </Button>
                <Button onClick={() => window.location.reload()} className={isMobile ? 'w-full' : ''}>
                  Retry
                </Button>
              </div>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  const tokenInfo = scanData.token_info;

  // Display logic: use DB values, fallback to empty string/0 if not found
  const properName = tokenInfo?.name || "";
  const properSymbol = tokenInfo?.symbol || "";
  const properLogo = tokenInfo?.logo_url || "/placeholder.svg";
  const properWebsite = tokenInfo?.website_url || "";
  const properTwitter = tokenInfo?.twitter_handle
    ? `https://twitter.com/${tokenInfo.twitter_handle}`
    : "";
  const properGithub = tokenInfo?.github_url || "";
  const properPrice = typeof tokenInfo?.current_price_usd === "number"
    ? tokenInfo.current_price_usd : 0;
  const properPriceChange = typeof tokenInfo?.price_change_24h === "number"
    ? tokenInfo.price_change_24h : 0;
  const properMarketCap = typeof tokenInfo?.market_cap_usd === "number"
    ? tokenInfo.market_cap_usd.toString() : "0";
  
  // Use database description, but ensure it's formal/informative (client-side guard)
  const properDescription = (tokenInfo?.description || "").toString();

  // Heuristic: detect marketing/tagline style or generic descriptions
  const isTaglineStyle = (text: string): boolean => {
    if (!text) return true;
    if (text.length < 50) return true; // Very short descriptions are likely taglines

    const lower = text.toLowerCase();

    // Generic patterns to detect
    const genericPatterns = [
      /is a (token|cryptocurrency|digital asset|crypto token)/i,
      /^[^.]+\s+(token|coin)\s+on\s+\w+\.?$/i,
      /is a digital (currency|asset|token)/i,
      /cryptocurrency\s+token\.?$/i,
      /^[A-Z0-9]+\s+is\s+the\s+native\s+token/i,
      /is\s+an?\s+(ERC-20|BEP-20|token)\s+on\s+/i,
    ];

    const isGenericPattern = genericPatterns.some(pattern => pattern.test(text));
    if (isGenericPattern) return true;

    const marketingPhrases = [
      'for everyone','warp speed','supercharge','unlock the future',
      'next-gen solution','seamless experience', 'game-changing',
      'cutting-edge', 'breakthrough', 'revolutionary'
    ];

    // Only consider it a tagline if it's very short AND has marketing phrases
    const sentenceCount = (text.match(/[.!?]/g) || []).length;
    const hasMarketingPhrase = marketingPhrases.some(p => lower.includes(p));
    const wordCount = text.split(/\s+/).length;

    return (text.length < 80 && (sentenceCount <= 1 || hasMarketingPhrase)) || wordCount < 15;
  };

  const formatCompactUSD = (n: number) => {
    if (!Number.isFinite(n)) return '';
    if (n >= 1e9) return `$${(n/1e9).toFixed(2)}B`;
    if (n >= 1e6) return `$${(n/1e6).toFixed(2)}M`;
    if (n >= 1e3) return `$${(n/1e3).toFixed(2)}k`;
    return `$${n.toFixed(4)}`;
  };

  // Get chain configuration for proper network display
  const chainConfig = getChainConfigByMoralisId(chainId);
  const isSolanaChain = String(chainId).toLowerCase() === "solana";
  const chainName = isSolanaChain ? "Solana" : (chainConfig?.name || "Ethereum");

  const displayDescription = (() => {
    const truncate = (s: string, max = 180) => (s.length <= max ? s : s.slice(0, max - 1).trimEnd() + '\u2026');
    // If we have a database override, use it
    const descOverride = scanData?.descriptionOverride || "";
    if (descOverride) {
      const finalText = truncate(descOverride, 180);
      console.log('ScanResult: Using DB description override:', finalText);
      return finalText;
    }
    // If we have an API description that's meaningful, use it
    if (properDescription && properDescription.length > 50 && !isTaglineStyle(properDescription)) {
      const finalText = truncate(properDescription, 180);
      console.log('ScanResult: Using API description:', finalText);
      return finalText;
    }
    // Fallback to generated description
    const sec: any = scanData.security || {};
    const bits: string[] = [];
    if (sec.contract_verified === true) bits.push('Verified contract');
    if (sec.honeypot_detected === false) bits.push('No honeypot');
    if (sec.freeze_authority === false) bits.push('No freeze');
    if (sec.ownership_renounced === true) bits.push('Renounced');
    const mc = parseFloat(properMarketCap.replace(/[^0-9.]/g, "")) || 0;
    const market: string[] = [];
    if (properPrice && properPrice > 0) market.push(formatCompactUSD(properPrice));
    if (mc > 0) market.push(`MC ${formatCompactUSD(mc)}`);
    const details = [bits.join(' \u00b7 '), market.join(' \u00b7 ')].filter(Boolean).join(' | ');
    const base = `${properName} (${properSymbol}) on ${chainName}`;
    const composed = details ? `${base}: ${details}` : base;
    const finalText = truncate(composed, 180);
    console.log('ScanResult: Using generated description:', finalText);
    return finalText;
  })();

  const networkName = isSolanaChain ? "SOL" : (chainConfig?.tag ?? chainName);
  // Use the calculated overall score from the scan data
  const overallScore: number | null = typeof scanData.overall_score === 'number' ? scanData.overall_score : null;

  console.log("ScanResult: Displaying scores:", {
    overall: overallScore,
    security: scanData.security?.score,
    tokenomics: scanData.tokenomics?.score,
    liquidity: scanData.liquidity?.score,
    community: scanData.community?.score,
    development: scanData.development?.score
  });

  return (
    <div className="flex flex-col min-h-screen">
      <Navbar />

      <div ref={heroRef}>
        <TokenProfile
          name={properName}
          symbol={properSymbol}
          logo={properLogo}
          address={tokenAddress}
          website={properWebsite}
          twitter={properTwitter}
          github={properGithub}
          price={properPrice}
          priceChange={properPriceChange}
          marketCap={properMarketCap}
          overallScore={overallScore}
          partial={!!scanData.partial}
          scoring={scoring}
          network={networkName}
          chainId={chainId}
          agentToken={scanData?.agentToken}
          categories={[
            /* in the order of their weight in a 3.x score: Tokenomics and Liquidity 30% each, Security 25%, the other two 7.5% */
            { key: "tokenomics", label: "Tokenomics", score: typeof scanData.tokenomics?.score === 'number' ? scanData.tokenomics.score : null },
            { key: "liquidity", label: "Liquidity", score: typeof scanData.liquidity?.score === 'number' ? scanData.liquidity.score : null },
            { key: "security", label: "Security", score: typeof scanData.security?.score === 'number' ? scanData.security.score : null },
            { key: "community", label: "Community", score: typeof scanData.community?.score === 'number' ? scanData.community.score : null },
            { key: "development", label: "Development", score: typeof scanData.development?.score === 'number' ? scanData.development.score : null },
          ]}
          onCategoryClick={handleCategoryClick}
          meta={scanData?.lastUpdated
            ? `Generated on ${new Date(scanData.lastUpdated).toLocaleDateString('en-US', { year: 'numeric', month: 'numeric', day: 'numeric' })}${scanData.scoringVersion ? ` · Scoring v${scanData.scoringVersion}` : ''}`
            : undefined}
          action={
            <DownloadReportButton
              tokenAddress={tokenAddress}
              chainId={chainId}
              plan={scanLimitData?.plan}
              isAuthenticated={isAuthenticated}
              onUpgrade={() => (isAuthenticated ? setShowUpgradeModal(true) : navigate('/auth'))}
              className="glass-chip h-auto border-white/15 hover:bg-white/10 hover:text-white"
            />
          }
        />
      </div>

      <main className="flex-1 container px-4 py-8 pb-24 md:px-6">
        <div className={`${isMobile ? 'max-w-full' : 'max-w-6xl'} mx-auto space-y-8`}>
          {/* Show scan limit indicator for authenticated users */}
          {isAuthenticated && scanLimitData && (
            <ScanLimitIndicator
              scansUsed={scanLimitData.scansUsed || 0}
              scanLimit={scanLimitData.scanLimit || 3}
              plan={scanLimitData.plan || 'free'}
              className="mb-4"
            />
          )}

          {/* Admin Controls - Generate Report & Refresh Scan */}
          {isAdmin && (
            <div className="mb-4 p-4 bg-primary/10 border border-primary/30  rounded-lg">
              <h3 className="text-sm font-semibold text-primary mb-2">
                🛠️ Admin Controls
              </h3>
              <div className="flex flex-col sm:flex-row gap-3">
                <RefreshScanButton 
                  tokenAddress={tokenAddress}
                  chainId={chainId}
                  className="flex-1"
                />
                <GenerateReportButton 
                  tokenAddress={tokenAddress}
                  chainId={chainId}
                  className="flex-1"
                />
                <TestSocialLinksButton />
              </div>
            </div>
          )}


          {displayDescription && (
            <p className="max-w-3xl text-base leading-relaxed text-muted-foreground">{displayDescription}</p>
          )}

          {/* a labelled token's label and note are in the hero; the box stays whenever a danger was found on it */}
          {scoring && (!labelled || !!limitSummary(scoring)) && <ScoreFindings scoring={scoring} />}

          {/* 3.x says who holds the supply in its own findings and in Tokenomics: one message, not two */}
          {!scoring && <HolderWarningBanner top10Pct={scanData.top10Pct ?? null} top10ExcludingKnownPct={scanData.top10KnownPct ?? null} />}

          {!labelled && <>
          <div id="category-detail" className="scroll-mt-24">
            <CategoryTabs
              activeTab={activeTab}
              securityData={scanData.security}
              liquidityData={scanData.liquidity}
              tokenomicsData={scanData.tokenomics}
              tokenDataCache={scanData.token_info}
              communityData={scanData.community}
              developmentData={scanData.development}
              isPro={isPro()}
              onCategoryChange={handleCategoryChange}
              scoring={scoring}
              scannedAt={scanData.lastUpdated ?? null}
            />
          </div>
          </>}

          {/* CoinGecko MCP Copilot Panel */}
          {isMcpEnabled() && (
            <CopilotPanel 
              token={{
                chain: chainId,
                address: tokenAddress,
                coingeckoId: tokenInfo?.coingecko_id || coinGeckoId,
                symbol: properSymbol
              }}
            />
          )}
        </div>
      </main>

      {/* Sticky CTA at bottom for non-pro users, once the verdict has scrolled away; one row on every size
          (nothing to unlock for a token with a label and no scores) */}
      {!isPro() && !labelled && pastHero && (
        <div className="glass fixed bottom-0 left-0 right-0 z-50 border-x-0 border-b-0 px-4 py-2">
          <div className="container mx-auto flex max-w-6xl items-center justify-between gap-4 px-0">
            <p className="min-w-0 text-xs font-medium sm:text-sm">
              {!isAuthenticated
                ? "Want the full picture? Create a free account to unlock detailed risk insights."
                : `Upgrade to Pro for ${PRO_SCANS_PER_MONTH} detailed scans a month and advanced features.`
              }
            </p>
            <Button
              onClick={() => {
                if (!isAuthenticated) {
                  navigate('/auth');
                } else {
                  setShowUpgradeModal(true);
                }
              }}
              className="flex-shrink-0"
            >
              {!isAuthenticated ? 'Create Free Account' : 'Upgrade to Pro'}
            </Button>
          </div>
        </div>
      )}

      {/* Upgrade Modal */}
      <UpgradeModal
        open={showUpgradeModal}
        onOpenChange={setShowUpgradeModal}
        scansUsed={scanLimitData?.scansUsed || 0}
        scanLimit={scanLimitData?.scanLimit || 3}
        plan={scanLimitData?.plan || 'free'}
        isAnonymous={!isAuthenticated}
      />

      <Footer />
      {/* room for the fixed signup bar, so the last lines of the footer can scroll clear of it */}
      {!isPro() && !labelled && pastHero && <div className="h-20" aria-hidden="true" />}
    </div>
  );
}
