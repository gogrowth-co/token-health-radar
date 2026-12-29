
import { reportLook, toneClass } from "@/lib/scoreBand";
import { useState, useMemo, useEffect } from "react";
import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { Search, Filter, TrendingUp, Shield, Zap, Users, Code, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import TokenLogo from "@/components/TokenLogo";
import TokenScore from "@/components/TokenScore";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { supabase } from "@/integrations/supabase/client";
import LoadError from "@/components/LoadError";
import { isScore, scoreLabel } from "@/utils/scoreDisplay";

// Define interfaces for our token data
interface TokenReport {
  id: string;
  name: string;
  symbol: string;
  logo: string;
  score: number | null; // null = not scored
  partial: boolean;
  v3: boolean; // a report of scoring 3.x: its colour is its verdict
  limited: boolean; // 3.x: a finding sets the maximum of the score
  note: string | null; // "Moved" for a token whose contract was replaced
  categories: string[];
  color: string;
  description?: string;
  created_at: string;
}

// Category to badge mapping (kept for potential future categorization)
const categoryIcons = {
  "DeFi": <Zap className="w-3 h-3" />,
  "RWA": <TrendingUp className="w-3 h-3" />,
  "L1": <Shield className="w-3 h-3" />,
  "L2": <Shield className="w-3 h-3" />,
  "Oracle": <Code className="w-3 h-3" />,
  "Infrastructure": <Code className="w-3 h-3" />,
  "Smart Contracts": <Code className="w-3 h-3" />,
  "Store of Value": <TrendingUp className="w-3 h-3" />,
  "Digital Gold": <TrendingUp className="w-3 h-3" />,
  "DEX": <Zap className="w-3 h-3" />,
  "Lending": <Zap className="w-3 h-3" />,
  "Yield": <TrendingUp className="w-3 h-3" />,
  "Scaling": <Shield className="w-3 h-3" />
};

// The score the token's own page shows. Never recomputed here: averaging the categories counted a missing one as 0, and a
// report without scores got a made-up 75 (28 of 54 tokens were wrong on 2026-12-26).
const extractOverallScore = (reportContent: any): number | null => {
  const overall = reportContent?.metadata?.overallScore;
  return isScore(overall) ? overall : null;
};

// Helper function to determine categories based on token data
const determineCategories = (tokenData: any, reportContent: any): string[] => {
  const categories: string[] = [];
  
  // Basic categorization logic - can be expanded
  if (tokenData?.description?.toLowerCase().includes('defi')) categories.push('DeFi');
  if (tokenData?.description?.toLowerCase().includes('yield')) categories.push('Yield');
  if (tokenData?.name?.toLowerCase().includes('ethereum')) categories.push('L1');
  if (tokenData?.name?.toLowerCase().includes('bitcoin')) categories.push('Store of Value', 'Digital Gold');
  
  // Default category if none found
  if (categories.length === 0) categories.push('DeFi');
  
  return categories;
};

// Helper function to get color based on token symbol
const getTokenColor = (symbol: string): string => {
  const colorMap: { [key: string]: string } = {
    'BTC': 'text-warning',
    'ETH': 'text-primary',
    'PENDLE': 'text-primary',
    'LINK': 'text-primary',
    'SOL': 'text-success',
    'MATIC': 'text-primary',
    'UNI': 'text-ember',
    'AAVE': 'text-primary'
  };
  return colorMap[symbol] || 'text-primary';
};

export default function TokenDirectory() {
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [tokens, setTokens] = useState<TokenReport[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [allCategories, setAllCategories] = useState<string[]>([]);

  // Fetch token reports from database
  useEffect(() => {
    const fetchTokenReports = async () => {
      try {
        setIsLoading(true);
        setFailed(false);
        
        console.log('Fetching token reports...');
        
        // First, fetch all token reports
        const { data: reports, error: reportsError } = await supabase
          .from('token_reports')
          .select('id, token_address, chain_id, token_symbol, token_name, report_content, created_at, updated_at')
          .order('created_at', { ascending: false });

        if (reportsError) {
          console.error('Error fetching token reports:', reportsError);
          setFailed(true);
          return;
        }

        console.log('Token reports fetched:', reports);

        if (!reports || reports.length === 0) {
          console.log('No token reports found in database');
          setTokens([]);
          setIsLoading(false);
          return;
        }

        // Extract unique token addresses to fetch their data
        const tokenAddresses = reports.map(report => report.token_address);
        console.log('Token addresses to fetch data for:', tokenAddresses);

        // Fetch token data for these addresses
        const { data: tokenDataList, error: tokenDataError } = await supabase
          .from('token_data_cache')
          .select('*')
          .in('token_address', tokenAddresses);

        if (tokenDataError) {
          console.error('Error fetching token data:', tokenDataError);
          // Continue without token data - we'll use fallbacks
        }

        console.log('Token data fetched:', tokenDataList);

        // Create a map of token address to token data for easier lookup
        const tokenDataMap = new Map();
        if (tokenDataList) {
          tokenDataList.forEach(tokenData => {
            tokenDataMap.set(tokenData.token_address, tokenData);
          });
        }

        // Combine reports with their corresponding token data
        const tokenReports: TokenReport[] = reports.map(report => {
          const tokenData = tokenDataMap.get(report.token_address);
          const score = extractOverallScore(report.report_content);
          const categories = determineCategories(tokenData, report.report_content);
          
          console.log(`Processing token ${report.token_symbol}:`, {
            hasTokenData: !!tokenData,
            logo: tokenData?.logo_url,
            score,
            categories
          });
          
          return {
            id: report.token_address.toLowerCase(), // Use address as ID for routing
            name: report.token_name,
            symbol: report.token_symbol,
            logo: tokenData?.logo_url || '/placeholder.svg',
            score,
            partial: !!(report.report_content as any)?.metadata?.partial?.length,
            v3: Array.isArray((report.report_content as any)?.metadata?.limits),
            limited: !!(report.report_content as any)?.metadata?.limits?.some((l: { max: number }) => l.max < 100),
            note: (report.report_content as any)?.metadata?.notice?.status === "moved" ? "Moved" : (report.report_content as any)?.metadata?.notice?.label ?? null, // a label: stablecoin, wrapped token (3.x)
            categories,
            color: getTokenColor(report.token_symbol),
            description: tokenData?.description,
            created_at: report.created_at
          };
        });

        console.log('Final token reports processed:', tokenReports);
        setTokens(tokenReports);
        
        // Extract unique categories
        const uniqueCategories = [...new Set(tokenReports.flatMap(token => token.categories))];
        setAllCategories(uniqueCategories);
        
      } catch (error) {
        console.error('Error in fetchTokenReports:', error);
        setFailed(true);
      } finally {
        setIsLoading(false);
      }
    };

    fetchTokenReports();
  }, [attempt]);

  const filteredTokens = useMemo(() => {
    return tokens.filter(token => {
      const matchesSearch = token.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                           token.symbol.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesCategory = selectedCategory === "all" || token.categories.includes(selectedCategory);
      return matchesSearch && matchesCategory;
    });
  }, [tokens, searchTerm, selectedCategory]);

  if (isLoading) {
    return (
      <>
        <Helmet>
          <title>Token Risk Reports Directory - Token Health Scan</title>
          <meta 
            name="description" 
            content="Explore comprehensive crypto token risk analysis across top cryptocurrencies. Real-time security, liquidity, and tokenomics assessments." 
          />
          <meta name="keywords" content="crypto token analysis, token risk reports, DeFi security, blockchain analytics" />
        </Helmet>

        <div className="min-h-screen bg-background">
          <Navbar />
          
          <main className="container mx-auto px-4 py-12">
            <div className="flex items-center justify-center min-h-[400px]">
              <div className="text-center">
                <Loader2 className="w-8 h-8 animate-spin mx-auto mb-4 text-primary" />
                <p className="text-muted-foreground">Loading token reports...</p>
              </div>
            </div>
          </main>

          <Footer />
        </div>
      </>
    );
  }

  return (
    <>
      <Helmet>
        <title>Token Risk Reports Directory - Token Health Scan</title>
        <meta 
          name="description" 
          content="Explore comprehensive crypto token risk analysis across top cryptocurrencies. Real-time security, liquidity, and tokenomics assessments." 
        />
        <meta name="keywords" content="crypto token analysis, token risk reports, DeFi security, blockchain analytics" />
      </Helmet>

      <div className="min-h-screen bg-background">
        <Navbar />
        
        <main className="container mx-auto px-4 py-12">
          {/* Header Section */}
          <div className="text-center mb-12">
            <h1 className="text-4xl md:text-5xl font-bold text-foreground mb-4">
              Token Risk Reports
            </h1>
            <p className="text-xl text-muted-foreground mb-8 max-w-2xl mx-auto">
              Explore real-time risk analysis across popular crypto tokens
            </p>
            
            {/* Search Bar */}
            <div className="max-w-lg mx-auto mb-8">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground w-4 h-4" />
                <Input
                  type="text"
                  placeholder="Search by token name or symbol..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-10 h-12 text-base"
                />
              </div>
            </div>
            
            {/* Category Filter */}
            <div className="flex justify-center">
              <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                <SelectTrigger className="w-48">
                  <Filter className="w-4 h-4 mr-2" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  {allCategories.map(category => (
                    <SelectItem key={category} value={category}>
                      <div className="flex items-center gap-2">
                        {categoryIcons[category]}
                        {category}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Results Summary */}
          <div className={failed ? "hidden" : "text-center mb-8"}>
            <p className="text-muted-foreground">
              {filteredTokens.length} {filteredTokens.length === 1 ? 'token' : 'tokens'} found
              {selectedCategory !== "all" && ` in ${selectedCategory}`}
            </p>
          </div>

          {/* Token Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 mb-12">
            {filteredTokens.map((token) => (
              <Link key={token.id} to={`/token/${token.symbol.toLowerCase()}`} className={`${toneClass(token.v3 ? reportLook(token.score, token.limited).tone : "none")} group block rounded-lg`}>
                <Card className="h-full transition-colors duration-200 group-hover:border-tone/60">
                  <CardContent className="flex h-full flex-col gap-4 p-6">
                    <div className="flex items-center gap-4">
                      <TokenLogo logo={token.logo} name={token.name} />
                      <div className="min-w-0">
                        <h3 className="truncate text-base font-semibold text-foreground">{token.name}</h3>
                        <p className="data text-sm text-muted-foreground">${token.symbol}</p>
                      </div>
                    </div>

                    {/* Score Display: a number with its bar, or the label of a token that has none */}
                    {typeof token.score === "number" ? (
                      <div>
                        <span className="data text-3xl font-medium" style={{ color: "hsl(var(--tone))" }}>
                          {scoreLabel(token.score)}
                        </span>
                        <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-tone" style={{ width: `${token.score}%` }} />
                        </div>
                        <div className="mt-2 text-xs text-muted-foreground">{token.partial ? "Health Score (partial)" : "Health Score"}</div>
                      </div>
                    ) : (
                      <div>
                        <span className={`inline-flex min-h-8 items-center rounded-full px-3 py-1 text-sm font-medium ${token.limited ? "bg-tone/15 text-foreground ring-1 ring-tone/50" : "bg-muted text-muted-foreground"}`}>
                          {token.note ?? "Not scored"}
                        </span>
                        {token.limited && <p className="mt-2 text-xs text-muted-foreground">A danger was found. Open the report.</p>}
                      </div>
                    )}

                    {/* Category Tags */}
                    <div className="mt-auto flex flex-wrap gap-2">
                      {token.categories.map((category) => (
                        <Badge key={category} variant="secondary" className="text-xs">
                          <div className="flex items-center gap-1">
                            {categoryIcons[category]}
                            {category}
                          </div>
                        </Badge>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>

          {/* Empty State */}
          {failed && <LoadError what="the token reports" onRetry={() => setAttempt((n) => n + 1)} />}
          {!failed && filteredTokens.length === 0 && !isLoading && (
            <div className="text-center py-12">
              <div className="mb-4">
                <Search className="w-16 h-16 mx-auto text-muted-foreground opacity-50" />
              </div>
              <h3 className="text-xl font-semibold text-foreground mb-2">
                {tokens.length === 0 ? "No token reports yet" : "No tokens found"}
              </h3>
              <p className="text-muted-foreground mb-4">
                {tokens.length === 0 
                  ? "Token reports will appear here as they are created"
                  : "Try adjusting your search term or category filter"
                }
              </p>
              {tokens.length > 0 && (
                <Button 
                  variant="outline" 
                  onClick={() => {
                    setSearchTerm("");
                    setSelectedCategory("all");
                  }}
                >
                  Clear Filters
                </Button>
              )}
            </div>
          )}

          {/* CTA Section */}
          <div className="text-center py-12 border-t border-border">
            <h2 className="text-2xl font-semibold text-foreground mb-4">
              Don't see your token?
            </h2>
            <p className="text-muted-foreground mb-6">
              Submit a token for analysis or scan any ERC-20 token instantly
            </p>
            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              <Link to="/">
                <Button size="lg">
                  Scan Any Token
                </Button>
              </Link>
              <Link to="/pricing">
                <Button variant="outline" size="lg">
                  View Pricing
                </Button>
              </Link>
            </div>
          </div>
        </main>

        <Footer />
      </div>
    </>
  );
}
