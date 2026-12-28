
import { ReactNode, useEffect, useRef, useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Info, Lock } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import CategoryFeatureGrid from "./CategoryFeatureGrid";
import WebacyRiskFlags from "./WebacyRiskFlags";
import BlurredCategoryOverlay from "./BlurredCategoryOverlay";
import { 
  transformSecurityData, 
  transformTokenomicsData,
  transformLiquidityData,
  transformCommunityData,
  transformDevelopmentData,
  transformV3Dimension,
  SecurityData,
  TokenomicsData,
  LiquidityData,
  CommunityData,
  DevelopmentData
} from "@/utils/categoryTransformers";
import { DEFILLAMA_LINE, SECURITY_LINE, type V3Score } from "../../supabase/functions/_shared/scoreText";

enum ScanCategory {
  Security = "security",
  Tokenomics = "tokenomics",
  Liquidity = "liquidity",
  Community = "community",
  Development = "development"
}

interface CategoryTabsProps {
  activeTab: ScanCategory;
  securityData: SecurityData | null;
  tokenomicsData: TokenomicsData | null;
  tokenDataCache?: any;
  liquidityData: LiquidityData | null;
  communityData: CommunityData | null;
  developmentData: DevelopmentData | null;
  isPro: boolean;
  onCategoryChange: (value: ScanCategory) => void;
  scoring?: V3Score | null; // the stored 3.x result; null for scans of 2.x
  scannedAt?: string | null;
}

export default function CategoryTabs({ 
  activeTab, 
  securityData, 
  tokenomicsData, 
  tokenDataCache,
  liquidityData, 
  communityData, 
  developmentData, 
  isPro,
  onCategoryChange,
  scoring = null,
  scannedAt = null
}: CategoryTabsProps) {
  
  // 3.x reads other things than 2.x, so each category explains itself with its own words.
  const v3Descriptions: Record<ScanCategory, string> = {
    [ScanCategory.Security]: SECURITY_LINE,
    [ScanCategory.Tokenomics]: "Who holds the supply on this network, how much of it circulates, and what unlocks in the next 90 days.",
    [ScanCategory.Liquidity]: "What it costs to sell, how much trades in a day, and how much sits in pools that trade.",
    [ScanCategory.Community]: "People, not member counts: who posts about it, holds it, buys it and is online.",
    [ScanCategory.Development]: "People at work on the project's public code in the last 90 days. Bots are left out."
  };
  // The liquidity lock is a fact on the page, not points (docs/scoring-3.md).
  const lockedPct = (securityData as { liquidity_percentage?: number | null } | null)?.liquidity_percentage;
  const v3Features = (key: ScanCategory) => [
    ...transformV3Dimension(key, scoring?.dimensions[key], scannedAt),
    ...(key === ScanCategory.Liquidity && typeof lockedPct === "number"
      ? [{ icon: Lock, title: "Locked liquidity", description: `${Math.round(lockedPct)}% of the pool we checked is locked. This is a fact, it earns no points.`, badgeLabel: `${Math.round(lockedPct)}%`, badgeVariant: "gray" as const }]
      : [])
  ];

  // On a phone the strip scrolls sideways: keep the open tab in sight, and fade the edge only while there is more to see.
  const stripRef = useRef<HTMLDivElement>(null);
  const [atEnd, setAtEnd] = useState(false);
  const readEnd = () => {
    const strip = stripRef.current;
    if (strip) setAtEnd(strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 8);
  };
  useEffect(() => {
    const strip = stripRef.current;
    const tab = strip?.querySelector<HTMLElement>('[role="tab"][data-state="active"]');
    if (!strip || !tab) return;
    const s = strip.getBoundingClientRect(), t = tab.getBoundingClientRect();
    strip.scrollLeft += t.left + t.width / 2 - (s.left + s.width / 2);
    readEnd();
  }, [activeTab]);

  // Define category descriptions with explanations for tooltips
  const categoryDescriptions = scoring ? v3Descriptions : {
    [ScanCategory.Security]: "Security metrics assess smart contract risks, ownership status, and audit quality - critical indicators of potential vulnerabilities that could lead to hacks or rug pulls.",
    [ScanCategory.Tokenomics]: "Tokenomics evaluates supply distribution, token utility, and economic design - key factors that affect token value and sustainability.",
    [ScanCategory.Liquidity]: "Liquidity metrics measure how easily tokens can be bought or sold without significant price impact - important for traders and long-term holders.",
    [ScanCategory.Community]: "Community indicators measure user engagement and growth across social platforms - strong communities often correlate with long-term project success.",
    [ScanCategory.Development]: "Development metrics assess code quality, team contributions, and roadmap progress - important signals of project activity and technical health."
  };
  
  // Handle tab change
  const handleTabChange = (value: string) => {
    onCategoryChange(value as ScanCategory);
  };
  
  // Create tab content with BlurredCategoryOverlay for non-pro users
  const renderTabContent = (categoryData: any, children: ReactNode, category: ScanCategory) => {
    return (
      <TabsContent value={category}>
        <Card>
          <CardHeader className="pb-4">
            <h3 className="text-lg font-semibold">{category.charAt(0).toUpperCase() + category.slice(1)} Analysis</h3>
          </CardHeader>
          <CardContent>
            <BlurredCategoryOverlay isBlurred={!isPro}>
              {children}
            </BlurredCategoryOverlay>
          </CardContent>
        </Card>
      </TabsContent>
    );
  };
  
  return (
    <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
      <TabsList ref={stripRef} onScroll={readEnd} className={`mb-6 flex w-full snap-x no-scrollbar justify-start overflow-x-auto md:grid md:grid-cols-5 ${atEnd ? "" : "max-md:[mask-image:linear-gradient(90deg,#000_82%,transparent)]"}`}>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center w-full">
                <TabsTrigger value={ScanCategory.Security} className="w-auto shrink-0 px-4 md:w-full">
                  Security
                  <Info className="h-3.5 w-3.5 ml-1 text-muted-foreground" />
                </TabsTrigger>
              </div>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs">
              <p>{categoryDescriptions[ScanCategory.Security]}</p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
        
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center w-full">
                <TabsTrigger value={ScanCategory.Tokenomics} className="w-auto shrink-0 px-4 md:w-full">
                  Tokenomics
                  <Info className="h-3.5 w-3.5 ml-1 text-muted-foreground" />
                </TabsTrigger>
              </div>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs">
              <p>{categoryDescriptions[ScanCategory.Tokenomics]}</p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
        
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center w-full">
                <TabsTrigger value={ScanCategory.Liquidity} className="w-auto shrink-0 px-4 md:w-full">
                  Liquidity
                  <Info className="h-3.5 w-3.5 ml-1 text-muted-foreground" />
                </TabsTrigger>
              </div>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs">
              <p>{categoryDescriptions[ScanCategory.Liquidity]}</p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
        
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center w-full">
                <TabsTrigger value={ScanCategory.Community} className="w-auto shrink-0 px-4 md:w-full">
                  Community
                  <Info className="h-3.5 w-3.5 ml-1 text-muted-foreground" />
                </TabsTrigger>
              </div>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs">
              <p>{categoryDescriptions[ScanCategory.Community]}</p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
        
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center w-full">
                <TabsTrigger value={ScanCategory.Development} className="w-auto shrink-0 px-4 md:w-full">
                  Development
                  <Info className="h-3.5 w-3.5 ml-1 text-muted-foreground" />
                </TabsTrigger>
              </div>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs">
              <p>{categoryDescriptions[ScanCategory.Development]}</p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </TabsList>
      
      {/* Security Tab Content */}
      {renderTabContent(securityData, (
        <div>
          <CategoryFeatureGrid 
            features={scoring ? v3Features(ScanCategory.Security) : transformSecurityData(securityData)}
            description={scoring ? v3Descriptions[ScanCategory.Security] : "Key security indicators for this token's smart contract"}
          />
        </div>
      ), ScanCategory.Security)}
      
      {/* Tokenomics Tab Content */}
      {renderTabContent(tokenomicsData, (
        <CategoryFeatureGrid
          features={scoring ? v3Features(ScanCategory.Tokenomics) : transformTokenomicsData(tokenomicsData, tokenDataCache)}
          description={scoring ? (
            <>
              {v3Descriptions[ScanCategory.Tokenomics]} {DEFILLAMA_LINE.replace("DefiLlama.", "")}
              <a href="https://defillama.com" target="_blank" rel="noopener noreferrer" className="underline">DefiLlama</a>.
            </>
          ) : "Economic metrics and token supply analysis"}
        />
      ), ScanCategory.Tokenomics)}
      
      {/* Liquidity Tab Content */}
      {renderTabContent(liquidityData, (
        <CategoryFeatureGrid
          features={scoring ? v3Features(ScanCategory.Liquidity) : transformLiquidityData(liquidityData)}
          description={scoring ? v3Descriptions[ScanCategory.Liquidity] : "Measures of token trading activity and accessibility"}
        />
      ), ScanCategory.Liquidity)}
      
      {/* Community Tab Content */}
      {renderTabContent(communityData, (
        <CategoryFeatureGrid
          features={scoring ? v3Features(ScanCategory.Community) : transformCommunityData(communityData)}
          description={scoring ? v3Descriptions[ScanCategory.Community] : "Social media presence and community engagement metrics"}
        />
      ), ScanCategory.Community)}
      
      {/* Development Tab Content */}
      {renderTabContent(developmentData, (
        <CategoryFeatureGrid
          features={scoring ? v3Features(ScanCategory.Development) : transformDevelopmentData(developmentData)}
          description={
            developmentData?.github_repo ? (
              <div className="space-y-1">
                <p>{scoring ? v3Descriptions[ScanCategory.Development] : "GitHub activity and development progress metrics"}</p>
                <p className="text-sm">
                  Repository: <a
                    href={`https://github.com/${developmentData.github_repo}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:text-primary underline inline-flex items-center gap-1"
                  >
                    {developmentData.github_repo}
                    <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                    </svg>
                  </a>
                </p>
              </div>
            ) : scoring ? v3Descriptions[ScanCategory.Development] : "GitHub activity and development progress metrics"
          }
        />
      ), ScanCategory.Development)}
    </Tabs>
  );
}
