import LoadError from "@/components/LoadError";
import { useEffect, useState, useMemo, lazy, Suspense } from "react";
import { useParams, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useTokenReport } from "@/hooks/useTokenReport";
import { toast } from "sonner";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";

import SeoHead from "@/components/seo/SeoHead";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Shield,
  DollarSign,
  TrendingUp,
  Users,
  Code,
  ExternalLink,
  ChevronRight,
  CheckCircle,
  XCircle,
  MinusCircle,
  AlertTriangle,
  Info,
  Wallet,
  ArrowRight,
  RefreshCw
} from "lucide-react";
import { Loader2 } from "lucide-react";
import { isScore, notScoredReason, scoreBand, scoreLabel, type MaybeScore } from "@/utils/scoreDisplay";
import { SCOPE_LINE, SECURITY_LINE, WEIGHT_LINES, hasDanger, limitSources } from "../../supabase/functions/_shared/scoreText";
import {
  generateTokenTitle,
  generateTokenDescription,
  generateTokenKeywords,
  getTokenImageUrl,
  generateCanonicalUrl,
  generateFinancialProductSchema,
  generateOrganizationSchema
} from "@/utils/seoUtils";
import { storagePublicUrl, pathHero, pathScore, pathChartPrice } from "@/lib/urls";
import TokenHeaderHero from "@/components/token/TokenHeaderHero";

interface AnalysisSection {
  keyPoints?: string[];
  summary?: string;
}

interface HowToBuyStep {
  step: number;
  title: string;
  description: string;
  icon?: string;
}

interface TokenNotice {
  status: "moved" | "bridged" | "labelled"; // labelled (3.x): a stablecoin or wrapped token, no scores
  label?: string;
  text: string;
  newSymbol?: string | null;
  sourceUrl?: string | null;
}

interface ReportData {
  whatIsToken: string;
  riskOverview: string;
  securityAnalysis: string | AnalysisSection;
  liquidityAnalysis: string | AnalysisSection;
  tokenomicsAnalysis: string | AnalysisSection;
  communityAnalysis: string | AnalysisSection;
  developmentAnalysis: string | AnalysisSection;
  howToBuy: string | HowToBuyStep[];
  faq: Array<{
    question: string;
    answer: string;
  }>;
  metadata: {
    tokenAddress: string;
    chainId: string;
    tokenName: string;
    tokenSymbol: string;
    currentPrice: number;
    marketCap: number;
    overallScore: number | null; // null = not scored, never 0
    partial?: string[] | null; // security checks without an agreed answer: they earned no points
    notice?: TokenNotice | null;
    // 3.x only (tokenPage/report.ts): what holds the score down, in words, and the notes of each category
    limits?: Array<{ code: string; max: number; text: string }>;
    limitLine?: string | null;
    dimensionNotes?: Record<string, { limit: string | null; partial: string[] }>;
    scores: Record<"security" | "tokenomics" | "liquidity" | "community" | "development", number | null>;
    generatedAt: string;
  };
}

interface TokenCacheData {
  name: string;
  symbol: string;
  logo_url?: string;
  description?: string;
  website_url?: string;
  twitter_handle?: string;
  coingecko_id?: string;
  current_price_usd?: number;
  market_cap_usd?: number;
}

export default function TokenReport() {
  const { symbol } = useParams<{ symbol: string }>();
  const { data, isLoading, error, refetch, isError, isRefetching } = useTokenReport(symbol);

  // Signal to Netlify Prerender Extension that the page is ready
  useEffect(() => {
    if (!isLoading) {
      (window as any).prerenderReady = true;
    }
  }, [isLoading]);

  // Real-time updates - subscribe to report changes
  useEffect(() => {
    if (!symbol) return;

    const channel = supabase
      .channel(`token-report-${symbol}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'token_reports',
          filter: `token_symbol=ilike.${symbol}`,
        },
        (payload) => {
          console.log('Report updated via real-time:', payload);
          toast.success('Report updated with latest data!', {
            description: 'The token report has been refreshed with new information.',
          });
          // Trigger refetch to update the UI
          refetch();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [symbol, refetch]);

  const reportData = data?.reportData;
  // a scan of a contract no market lists stores "Token 0x..." / "UNKNOWN" in the cache: the report's own name is the right one then
  const tokenCacheData = useMemo(() => {
    const cache = data?.tokenCacheData;
    const useReport = cache?.symbol === "UNKNOWN" || data?.reportData?.metadata?.notice?.status === "moved";
    return cache && useReport ? { ...cache, name: data?.reportData?.metadata?.tokenName || symbol?.toUpperCase() || cache.name, symbol: symbol || cache.symbol, current_price_usd: undefined, market_cap_usd: undefined } : cache;
  }, [data, symbol]);

  // Create safe metadata with defaults to ensure consistent hook calls
  const safeMetadata = useMemo(() => ({
    tokenAddress: reportData?.metadata?.tokenAddress || "",
    chainId: reportData?.metadata?.chainId || "0x1",
    tokenName: tokenCacheData?.name || reportData?.metadata?.tokenName || symbol?.toUpperCase() || "",
    tokenSymbol: tokenCacheData?.symbol || reportData?.metadata?.tokenSymbol || symbol || "",
    currentPrice: tokenCacheData?.current_price_usd ?? reportData?.metadata?.currentPrice ?? 0,
    marketCap: tokenCacheData?.market_cap_usd ?? reportData?.metadata?.marketCap ?? 0,
    overallScore: reportData?.metadata?.overallScore ?? null,
    partial: reportData?.metadata?.partial ?? null,
    notice: reportData?.metadata?.notice ?? null,
    limits: reportData?.metadata?.limits ?? null, // null = a report of 2.x
    limitLine: reportData?.metadata?.limitLine ?? null,
    dimensionNotes: reportData?.metadata?.dimensionNotes ?? null,
    scores: reportData?.metadata?.scores || { security: null, tokenomics: null, liquidity: null, community: null, development: null },
    generatedAt: reportData?.metadata?.generatedAt || new Date().toISOString()
  }), [reportData, tokenCacheData, symbol]);

  // Memoize report URL - always compute consistently
  const reportUrl = useMemo(() => symbol ? generateCanonicalUrl(symbol) : "https://tokenhealthscan.com/token", [symbol]);

  // Memoize SEO data with safe defaults
  const seoData = useMemo(() => ({
    name: tokenCacheData?.name || safeMetadata.tokenName,
    symbol: tokenCacheData?.symbol || safeMetadata.tokenSymbol,
    logo_url: tokenCacheData?.logo_url,
    description: tokenCacheData?.description,
    website_url: tokenCacheData?.website_url,
    twitter_handle: tokenCacheData?.twitter_handle,
    coingecko_id: tokenCacheData?.coingecko_id,
    current_price_usd: tokenCacheData?.current_price_usd || safeMetadata.currentPrice,
    market_cap_usd: tokenCacheData?.market_cap_usd || safeMetadata.marketCap,
    overall_score: safeMetadata.overallScore,
    token_address: safeMetadata.tokenAddress,
    chain_id: safeMetadata.chainId
  }), [tokenCacheData, safeMetadata]);

  // Memoize SEO meta tags - always compute consistently
  const pageTitle = useMemo(() => generateTokenTitle(seoData), [seoData]);
  const pageDescription = useMemo(() => generateTokenDescription(seoData), [seoData]);
  const pageKeywords = useMemo(() => generateTokenKeywords(seoData), [seoData]);
  const imageUrl = useMemo(() => getTokenImageUrl(seoData), [seoData]);

  // Memoize image URLs with safe conditionals
  const imageUrls = useMemo(() => {
    const chainStr = safeMetadata.chainId === '0x1' ? 'ethereum' : safeMetadata.chainId;
    
    // Only compute URLs if we have a valid token address
    if (safeMetadata.tokenAddress) {
      const heroUrl = storagePublicUrl(supabase, pathHero(chainStr, safeMetadata.tokenAddress));
      const scoreUrl = storagePublicUrl(supabase, pathScore(chainStr, safeMetadata.tokenAddress));
      const priceUrl = storagePublicUrl(supabase, pathChartPrice(chainStr, safeMetadata.tokenAddress));
      const ogImage = heroUrl || scoreUrl || priceUrl || imageUrl;
      
      return { chainStr, heroUrl, scoreUrl, priceUrl, ogImage };
    }
    
    // Return safe defaults when no address available
    return { 
      chainStr, 
      heroUrl: undefined, 
      scoreUrl: undefined, 
      priceUrl: undefined, 
      ogImage: imageUrl 
    };
  }, [safeMetadata.chainId, safeMetadata.tokenAddress, imageUrl]);

  // Memoize helper functions for performance
  const getScoreColor = (score: MaybeScore) => ({
    good: "text-success ",
    medium: "text-warning ",
    bad: "text-danger ",
    none: "text-muted-foreground",
  })[scoreBand(score)];

  const getScoreIcon = (score: MaybeScore) => {
    const Icon = { good: CheckCircle, medium: AlertTriangle, bad: XCircle, none: MinusCircle }[scoreBand(score)];
    return <Icon className={`h-5 w-5 ${getScoreColor(score)}`} />;
  };

  const getScoreDescription = (score: MaybeScore) =>
    ({ good: "Excellent", medium: "Moderate", bad: "High Risk", none: "Not measured" })[scoreBand(score)];

  const renderAnalysisContent = (content: string | AnalysisSection) => {
    if (!content) return null;

    if (typeof content === 'string') {
      return (
        <div className="prose dark:prose-invert max-w-none">
          {content.split('\n').map((paragraph, idx) => (
            <p key={idx} className="mb-4 last:mb-0 text-muted-foreground leading-relaxed">
              {paragraph}
            </p>
          ))}
        </div>
      );
    }

    if (typeof content === 'object') {
      return (
        <div className="prose dark:prose-invert max-w-none">
          {content.summary && (
            <p className="mb-4 text-muted-foreground leading-relaxed">
              {content.summary}
            </p>
          )}
          {content.keyPoints && content.keyPoints.length > 0 && (
            <ul className="space-y-2 text-muted-foreground">
              {content.keyPoints.map((point, idx) => (
                <li key={idx} className="leading-relaxed">{point}</li>
              ))}
            </ul>
          )}
        </div>
      );
    }

    return null;
  };

  const renderHowToBuy = (content: string | HowToBuyStep[]) => {
    if (Array.isArray(content)) {
      return (
        <div className="space-y-4">
          {content.map((step, idx) => (
            <div key={idx} className="flex items-start gap-4 p-4 border rounded-lg hover:bg-muted/50 transition-colors">
              <div className="flex-shrink-0 w-8 h-8 bg-primary text-primary-foreground rounded-full flex items-center justify-center font-semibold text-sm">
                {step.step}
              </div>
              <div className="flex-1">
                <h4 className="font-semibold mb-2">{step.title}</h4>
                <p className="text-muted-foreground leading-relaxed">{step.description}</p>
              </div>
              <ArrowRight className="h-5 w-5 text-muted-foreground" />
            </div>
          ))}
        </div>
      );
    }

    if (typeof content === 'string') {
      const steps = content.split('\n').filter(step => step.trim());
      return (
        <div className="space-y-4">
          {steps.map((step, idx) => (
            <div key={idx} className="flex items-start gap-4 p-4 border rounded-lg">
              <div className="flex-shrink-0 w-8 h-8 bg-primary text-primary-foreground rounded-full flex items-center justify-center font-semibold text-sm">
                {idx + 1}
              </div>
              <div className="flex-1">
                <p className="text-muted-foreground leading-relaxed">{step}</p>
              </div>
            </div>
          ))}
        </div>
      );
    }

    return null;
  };

  // What 3.x reads (docs/scoring-3.md). Reports of 2.x keep the texts below.
  const v3CategoryInfo = {
    Security: { description: SECURITY_LINE, whyMatters: 'A contract can block selling, create new tokens or raise its tax after you buy.', keyIndicators: ['Can be sold', 'New tokens', 'Replaceable code', 'Taxes', 'Public code', 'Hidden owner'] },
    Liquidity: { description: 'What it costs to sell, how much trades in a day, and how much sits in pools that trade.', whyMatters: 'A price means little when selling moves it. A pool nobody trades in does not count.', keyIndicators: ['Cost of selling $10,000', 'Cost of selling $100,000', 'Volume in 24 hours', 'Pools that trade'] },
    Tokenomics: { description: 'Who holds the supply on this network, how much of it circulates, and what unlocks in the next 90 days.', whyMatters: 'Large holders and new supply decide who can sell, and how much.', keyIndicators: ['Ten largest holders', 'Circulating share', 'Unlocks in 90 days'] },
    Community: { description: 'People, not member counts: who posts about it, holds it, buys it and is online.', whyMatters: 'Member counts can be bought. Different people posting and buying are harder to fake.', keyIndicators: ['People posting on X', 'Holders', 'Buyers in 24 hours', 'People online'] },
    Development: { description: "People at work on the project's public code in the last 90 days. Bots are left out.", whyMatters: 'It shows whether a team is still building.', keyIndicators: ['People writing code', 'Weeks with work', 'Commits by people'] },
  };
  const getCategoryInfo = (category: string) => {
    if (Array.isArray(safeMetadata.limits) && v3CategoryInfo[category]) return v3CategoryInfo[category];
    const categoryMap = {
      'Security': {
        description: 'Evaluates smart contract security, audit status, and potential vulnerabilities.',
        whyMatters: 'Security flaws can lead to total loss of funds through hacks, exploits, or rug pulls.',
        keyIndicators: ['Smart contract audit', 'Code verification', 'Owner privileges', 'Liquidity locks', 'Honeypot detection']
      },
      'Liquidity': {
        description: 'Analyzes trading volume, market depth, and ease of buying/selling the token.',
        whyMatters: 'Poor liquidity can trap investors, prevent exits, and indicate market manipulation.',
        keyIndicators: ['Trading volume', 'Market depth', 'Exchange listings', 'Slippage tolerance', 'Price impact']
      },
      'Tokenomics': {
        description: 'Reviews token distribution, supply mechanics, and economic incentives.',
        whyMatters: 'Poor tokenomics can lead to inflation, unfair distribution, and unsustainable price dynamics.',
        keyIndicators: ['Total supply', 'Circulating supply', 'Token distribution', 'Inflation rate', 'Utility mechanics']
      },
      'Community': {
        description: 'Assesses social media presence, engagement levels, and community growth metrics.',
        whyMatters: 'Strong communities drive adoption and price stability, while weak communities often indicate pump-and-dump schemes.',
        keyIndicators: ['Social media followers', 'Engagement rates', 'Community growth', 'Official verification', 'Active discussions']
      },
      'Development': {
        description: 'Evaluates code activity, repository health, and ongoing project maintenance.',
        whyMatters: 'Active development indicates a committed team and project longevity, while abandoned projects often fail.',
        keyIndicators: ['Code commits', 'Repository activity', 'Developer count', 'Documentation quality', 'Update frequency']
      }
    };
    
    return categoryMap[category] || { description: '', whyMatters: '', keyIndicators: [] };
  };

  // Guard: Show loading state until symbol param is available and data is loaded
  if (isLoading || !symbol || (isError && isRefetching)) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="flex items-center justify-center min-h-[400px]">
          <div className="text-center">
            <Loader2 className="h-8 w-8 animate-spin mx-auto mb-4 text-primary" />
            <p className="text-muted-foreground">Loading token report...</p>
            <p className="text-xs text-muted-foreground mt-2">Please wait while we fetch the latest data</p>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  if (isError || !reportData) {
    const errorMessage = error as any;
    const isNotFound = errorMessage?.message === 'not_found';

    if (!isNotFound) {
      return (
        <div className="min-h-screen bg-background">
          <Navbar />
          <div className="flex min-h-[400px] items-center justify-center">
            <LoadError as="h1" what="this token report" note="It says nothing about the token." onRetry={() => refetch()}>
              <Button asChild variant="outline"><Link to="/token">Browse all tokens</Link></Button>
            </LoadError>
          </div>
          <Footer />
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="flex items-center justify-center min-h-[400px] px-4">
          <div className="text-center max-w-md">
            <XCircle className="h-16 w-16 text-danger mx-auto mb-4" />
            <h1 className="text-2xl font-bold mb-4">
              Report Not Found
            </h1>
            <p className="text-muted-foreground mb-6">
              {"The token report you're looking for doesn't exist or hasn't been generated yet."}
            </p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Button onClick={() => refetch()} variant="default">
                <RefreshCw className="mr-2 h-4 w-4" />
                Try Again
              </Button>
              <Button asChild variant="outline">
                <Link to="/token">
                  <ArrowRight className="mr-2 h-4 w-4" />
                  Browse All Tokens
                </Link>
              </Button>
            </div>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  const metadata = safeMetadata;
  const v3 = Array.isArray(metadata.limits); // built from a 3.x scan
  const noScores = metadata.notice?.status === "moved" || metadata.notice?.status === "labelled";

  // 3.x words: Security reads the contract only, and a score held down by a finding never gets a good word.
  const cardText = (key: string, score: number): string => {
    const notes = metadata.dimensionNotes?.[key];
    const word = notes?.limit ? getScoreDescription(0) : key === "security" && scoreBand(score) === "good" ? "Clean contract" : getScoreDescription(score);
    return [notes?.limit ? `${word}: ${notes.limit}` : word, ...(notes?.partial ?? []).map((t) => `Partial: ${t}`)].join(". ");
  };

  const { chainStr, heroUrl, scoreUrl, priceUrl, ogImage } = imageUrls;

  // Debug logging for URL construction
  if (process.env.NODE_ENV !== 'production') {
    console.log('Token Report URLs:', {
      chainStr,
      tokenAddress: metadata.tokenAddress,
      heroUrl,
      scoreUrl,
      priceUrl,
      ogImage
    });
  }

  return (
    <div className="min-h-screen bg-background">
      
      <SeoHead
        title={pageTitle}
        description={pageDescription}
        keywords={pageKeywords}
        canonicalUrl={reportUrl}
        ogImage={ogImage}
        ogTitle={`${seoData.name} (${seoData.symbol.toUpperCase()}) Risk Report`}
        twitterTitle={`${seoData.name} Risk Report`}
      >

        {/* FinancialProduct Schema */}
        <script type="application/ld+json">
          {JSON.stringify(generateFinancialProductSchema(seoData, reportUrl))}
        </script>

        {/* Organization Schema */}
        <script type="application/ld+json">
          {JSON.stringify(generateOrganizationSchema())}
        </script>

        {/* Breadcrumb Schema */}
        <script type="application/ld+json">
          {JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            "itemListElement": [
              {
                "@type": "ListItem",
                "position": 1,
                "name": "Home",
                "item": "https://tokenhealthscan.com"
              },
              {
                "@type": "ListItem", 
                "position": 2,
                "name": "Token Reports",
                "item": "https://tokenhealthscan.com/reports"
              },
              {
                "@type": "ListItem",
                "position": 3,
                "name": `${seoData.name} Report`,
                "item": reportUrl
              }
            ]
          })}
        </script>

        {/* FAQ Schema */}
        <script type="application/ld+json">
          {JSON.stringify({
            "@context": "https://schema.org",
            "@type": "FAQPage",
            "mainEntity": reportData.faq.map(item => ({
              "@type": "Question",
              "name": item.question,
              "acceptedAnswer": {
                "@type": "Answer",
                "text": item.answer
              }
            }))
          })}
        </script>

        {/* CreativeWork JSON-LD */}
        <script type="application/ld+json">
          {JSON.stringify({
            "@context": "https://schema.org",
            "@type": "CreativeWork",
            "name": `${seoData.name} (${seoData.symbol.toUpperCase()}) Token Report`,
            "url": reportUrl,
            "image": ogImage,
            "about": `On-chain health, risks and performance for ${seoData.name} (${seoData.symbol.toUpperCase()}).`,
            "publisher": { "@type": "Organization", "name": "Token Health Scan" }
          })}
        </script>
      </SeoHead>

      <Navbar />

      <div className="container mx-auto px-4 py-8 max-w-4xl">
        {/* Header Hero */}
        <section className="mb-8" aria-labelledby="token-hero-header">
          <h2 id="token-hero-header" className="sr-only">Token Header</h2>
          <TokenHeaderHero
            name={seoData.name}
            symbol={seoData.symbol}
            logoUrl={seoData.logo_url}
            overallScore={reportData.metadata.overallScore}
            currentPrice={seoData.current_price_usd}
            marketCap={seoData.market_cap_usd}
            emptyText={metadata.notice?.label ? `${metadata.notice.label}: no score` : v3 ? "Not enough data" : "Score not available"}
            partial={!!metadata.partial?.length}
            limited={hasDanger(metadata as any)}
            v3={!!v3}
          />
        </section>

        {/* Breadcrumb */}
        <nav className="flex items-center space-x-2 text-sm text-muted-foreground mb-8">
          <a href="/" className="hover:text-primary">Home</a>
          <ChevronRight className="h-4 w-4" />
          <span>Token Reports</span>
          <ChevronRight className="h-4 w-4" />
          <span>{seoData.name}</span>
        </nav>

        {/* What is Token */}
        {/* Header */}
        <header className="mb-8">
          <h1 className="text-4xl font-bold mb-4">
            {seoData.name} ({seoData.symbol.toUpperCase()}) Risk Report
          </h1>
          <p className="text-muted-foreground text-sm">
            Generated on {new Date(metadata.generatedAt).toLocaleDateString('en-US', { 
              year: 'numeric', 
              month: 'numeric', 
              day: 'numeric' 
            })} | Updated Daily | Last Updated: {new Date(metadata.generatedAt).toLocaleDateString('en-US', { 
              month: 'long', 
              year: 'numeric' 
            })}
          </p>
        </header>

        {v3 && !noScores && (
          <section className="mb-8" role="note" data-score-limits>
            <Card className={hasDanger(metadata as any) ? "border-danger/60" : undefined}>
              <CardContent className="pt-6 flex gap-3">
                {hasDanger(metadata as any) ? <AlertTriangle className="h-5 w-5 shrink-0 text-danger" /> : <Info className="h-5 w-5 shrink-0 text-muted-foreground" />}
                <div className="space-y-2">
                  {metadata.limitLine && <p className="leading-relaxed font-medium">{metadata.limitLine}</p>}
                  {limitSources(metadata as any).length > 0 && (
                    <p className="text-sm" data-score-sources>
                      {limitSources(metadata as any).length > 1 ? "Sources: " : "Source: "}
                      {limitSources(metadata as any).map((x, i) => (
                        <span key={x.url}>{i > 0 ? ", " : ""}<a href={x.url} target="_blank" rel="noopener noreferrer nofollow" className="underline">{x.site}</a></span>
                      ))}
                    </p>
                  )}
                  <p className="text-sm text-muted-foreground">{SCOPE_LINE}</p>
                </div>
              </CardContent>
            </Card>
          </section>
        )}

        {metadata.notice && (
          <section className="mb-8" role="note" data-token-notice={metadata.notice.status}>
            <Card className="border-warning/60">
              <CardContent className="pt-6 flex gap-3">
                <AlertTriangle className="h-5 w-5 shrink-0 text-warning " />
                <p className="leading-relaxed">
                  {metadata.notice.text}
                  {metadata.notice.newSymbol && <> <Link to={`/token/${metadata.notice.newSymbol.toLowerCase()}`} className="text-primary underline">See the {metadata.notice.newSymbol.toUpperCase()} report</Link>.</>}
                  {metadata.notice.sourceUrl && <> <a href={metadata.notice.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline">Official source</a>.</>}
                </p>
              </CardContent>
            </Card>
          </section>
        )}

        {/* What is Token */}
        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-4">What is {seoData.name}?</h2>
          <Card>
            <CardContent className="pt-6">
              <p className="text-muted-foreground leading-relaxed">{reportData.whatIsToken}</p>
            </CardContent>
          </Card>
        </section>

        {/* Risk Overview (a labelled token says it all in the notice above) */}
        {metadata.notice?.status !== "labelled" && <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-4">Risk Overview</h2>
          <Card>
            <CardContent className="pt-6">
              <p className="text-muted-foreground leading-relaxed">{reportData.riskOverview}</p>
            </CardContent>
          </Card>
        </section>}

        {/* Scores Grid */}
        {!noScores && <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-4">Risk Analysis Scores</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4 [&>*:last-child]:md:max-lg:col-span-2 [&>*]:lg:col-span-2 [&>*:nth-last-child(-n+2)]:lg:col-span-3">
            {([
              ["Security", "security", Shield, reportData.securityAnalysis],
              ["Tokenomics", "tokenomics", DollarSign, reportData.tokenomicsAnalysis],
              ["Liquidity", "liquidity", TrendingUp, reportData.liquidityAnalysis],
              ["Community", "community", Users, reportData.communityAnalysis],
              ["Development", "development", Code, reportData.developmentAnalysis],
            ] as const).map(([title, key, Icon, analysis]) => {
              const score = metadata.scores?.[key];
              const shade = metadata.dimensionNotes?.[key]?.limit ? 0 : score; // a held score takes the colour of its finding
              return (
                <Card key={key} data-score-card={key}>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium">{title}</CardTitle>
                    <Icon className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="flex items-center space-x-2">
                      {getScoreIcon(shade)}
                      <div className={`text-2xl font-bold ${getScoreColor(shade)}`}>{scoreLabel(score)}</div>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {isScore(score) ? v3 ? cardText(key, score) : `${getScoreDescription(score)}${key === "security" && metadata.partial?.length ? `. Partial: ${metadata.partial.join("; ")}` : ""}` : `Missing data, not a finding${notScoredReason(analysis) ? `: ${notScoredReason(analysis)}` : ""}`}
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>}

        {/* Detailed Analysis Sections */}
        {!noScores && [
          { 
            title: "Security Score", 
            content: reportData.securityAnalysis, 
            icon: Shield,
            category: "Security"
          },
          { 
            title: "Liquidity Score", 
            content: reportData.liquidityAnalysis, 
            icon: TrendingUp,
            category: "Liquidity"
          },
          { 
            title: "Tokenomics Score", 
            content: reportData.tokenomicsAnalysis, 
            icon: DollarSign,
            category: "Tokenomics"
          },
          { 
            title: "Community Score", 
            content: reportData.communityAnalysis, 
            icon: Users,
            category: "Community"
          },
          { 
            title: "Development Score", 
            content: reportData.developmentAnalysis, 
            icon: Code,
            category: "Development"
          }
        ].map(({ title, content, icon: Icon, category }) => {
          const categoryInfo = getCategoryInfo(category);
          return (
            <section key={title} className="mb-8">
              <h2 className="text-2xl font-semibold mb-4 flex items-center">
                <Icon className="mr-2 h-6 w-6" />
                {title}
              </h2>
              
              {/* Educational Info Card */}
              <Card className="mb-4 bg-muted/30">
                <CardContent className="pt-6">
                  <div className="flex items-start gap-3 mb-4">
                    <Info className="h-5 w-5 text-primary mt-0.5" />
                    <div>
                      <h4 className="font-semibold mb-2">What is {category}?</h4>
                      <p className="text-muted-foreground text-sm leading-relaxed mb-3">
                        {categoryInfo.description}
                      </p>
                      <h4 className="font-semibold mb-2">Why it matters</h4>
                      <p className="text-muted-foreground text-sm leading-relaxed mb-3">
                        {categoryInfo.whyMatters}
                      </p>
                      <h4 className="font-semibold mb-2">Key indicators we evaluate</h4>
                      <div className="flex flex-wrap gap-2">
                        {categoryInfo.keyIndicators.map((indicator, idx) => (
                          <Badge key={idx} variant="secondary" className="text-xs">
                            {indicator}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Analysis Content */}
              <Card>
                <CardContent className="pt-6">
                  {renderAnalysisContent(content)}
                </CardContent>
              </Card>
            </section>
          );
        })}

        {/* How We Score */}
        {metadata.notice?.status !== "labelled" && <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-4">How We Score</h2>
          <Card>
            <CardContent className="pt-6">
              <div className="prose dark:prose-invert max-w-none">
                {v3 ? <>
                  <p className="mb-4 text-muted-foreground">
                    The overall score is a weighted average of five categories. A dangerous finding sets a maximum, so good categories cannot hide it. Without Security, Tokenomics and Liquidity there is no overall score.
                  </p>
                  <ul className="space-y-2 text-muted-foreground">
                    {WEIGHT_LINES.map(([title, weight, text]) => <li key={title}><strong>{title} ({weight}):</strong> {text}</li>)}
                  </ul>
                </> : <>
                <p className="mb-4 text-muted-foreground">
                  Our scoring system evaluates tokens across five key categories, each weighted equally to provide a comprehensive risk assessment:
                </p>
                <ul className="space-y-2 text-muted-foreground">
                  <li><strong>Security (20%):</strong> Smart contract verification, ownership status, mint functions, and security vulnerabilities</li>
                  <li><strong>Tokenomics (20%):</strong> Supply mechanics, distribution, holder concentration, and inflationary/deflationary features</li>
                  <li><strong>Liquidity (20%):</strong> Trading volume, exchange listings, liquidity depth, and market accessibility</li>
                  <li><strong>Community (20%):</strong> Social media presence, engagement levels, and community growth metrics</li>
                  <li><strong>Development (20%):</strong> Code activity, repository health, contributor engagement, and project maintenance</li>
                </ul>
                </>}
              </div>
            </CardContent>
          </Card>
        </section>}

        {/* How to Buy */}
        {/* only when there is something to show: an empty box under the heading reads as a broken page */}
        {metadata.notice?.status !== "labelled" && (Array.isArray(reportData.howToBuy) ? reportData.howToBuy.length > 0 : typeof reportData.howToBuy === "string" && reportData.howToBuy.trim().length > 0) && <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-4 flex items-center">
            <Wallet className="mr-2 h-6 w-6" />
            How to Buy {seoData.symbol.toUpperCase()}
          </h2>
          <Card>
            <CardContent className="pt-6">
              {renderHowToBuy(reportData.howToBuy)}
            </CardContent>
          </Card>
        </section>}

        {/* FAQ */}
        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-4">Frequently Asked Questions</h2>
          <Card>
            <CardContent className="pt-6">
              <Accordion type="single" collapsible className="w-full">
                {reportData.faq.map((item, idx) => (
                  <AccordionItem key={idx} value={`item-${idx}`}>
                    <AccordionTrigger className="text-left">
                      {item.question}
                    </AccordionTrigger>
                    <AccordionContent>
                      <p className="text-muted-foreground leading-relaxed">
                        {item.answer}
                      </p>
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </CardContent>
          </Card>
        </section>

        {/* More Resources */}
        <section className="mb-8">
          <h2 className="text-2xl font-semibold mb-4">More Resources</h2>
          <Card>
            <CardContent className="pt-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {seoData.coingecko_id && (
                  <a 
                    href={`https://www.coingecko.com/en/coins/${seoData.coingecko_id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center p-3 border rounded-lg hover:bg-muted/50 transition-colors"
                  >
                    <ExternalLink className="mr-2 h-4 w-4" />
                    <span>View on CoinGecko</span>
                  </a>
                )}
                <a 
                  href={`https://etherscan.io/token/${metadata.tokenAddress}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center p-3 border rounded-lg hover:bg-muted/50 transition-colors"
                >
                  <ExternalLink className="mr-2 h-4 w-4" />
                  <span>View Contract</span>
                </a>
                {seoData.website_url && (
                  <a 
                    href={seoData.website_url.startsWith('http') ? seoData.website_url : `https://${seoData.website_url}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center p-3 border rounded-lg hover:bg-muted/50 transition-colors"
                  >
                    <ExternalLink className="mr-2 h-4 w-4" />
                    <span>Official Website</span>
                  </a>
                )}
                {seoData.twitter_handle && (
                  <a 
                    href={`https://twitter.com/${seoData.twitter_handle.replace('@', '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center p-3 border rounded-lg hover:bg-muted/50 transition-colors"
                  >
                    <ExternalLink className="mr-2 h-4 w-4" />
                    <span>Twitter/X</span>
                  </a>
                )}
              </div>
            </CardContent>
          </Card>
        </section>

        {/* Disclaimer */}
        <section className="mb-8">
          <Card className="border-2 border-warning/30 bg-warning/10 ">
            <CardContent className="pt-6">
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-6 w-6 text-warning mt-0.5 flex-shrink-0" />
                <div>
                  <h3 className="font-semibold text-warning mb-2">
                    Important Disclaimer
                  </h3>
                  <p className="text-warning leading-relaxed">
                    This analysis is not financial advice and should not be considered as such. 
                    Cryptocurrency investments carry significant risks, including the potential for 
                    total loss of capital. Always conduct your own research and consult with 
                    qualified financial advisors before making investment decisions. Only invest 
                    what you can afford to lose and ensure you fully understand the risks involved.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </section>
      </div>

      <Footer />
    </div>
  );
}
