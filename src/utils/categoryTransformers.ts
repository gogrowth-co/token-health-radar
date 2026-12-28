
import { formatCurrency, formatNumber, formatTokensCompact } from "./formattingUtils";
import {
  Shield,
  Lock,
  AlertCircle,
  Activity,
  DollarSign,
  TrendingUp,
  Users,
  Coins,
  BarChart3,
  Github,
  Code,
  GitCommit,
  Star,
  GitFork,
  AlertOctagon,
  FileCode,
  Heart,
  Award,
  Info,
  Hash,
  MessageCircle,
  LucideIcon
} from "lucide-react";
import { inputBadge, inputSentence, inputTitle, inputTopic, noPublicCode, whyWords, type V3Dimension } from "../../supabase/functions/_shared/scoreText";

export interface CategoryFeature {
  icon: LucideIcon;
  title: string;
  description: string;
  badgeLabel: string;
  badgeVariant: "gray" | "blue" | "green" | "red" | "orange" | "yellow";
}

export interface SecurityData {
  token_address: string;
  chain_id?: string | null;
  ownership_renounced: boolean | null;
  can_mint: boolean | null;
  honeypot_detected: boolean | null;
  freeze_authority: boolean | null;
  audit_status: string | null;
  multisig_status: string | null;
  score: number | null;
  // Webacy-specific fields
  webacy_risk_score?: number | null;
  webacy_severity?: string | null;
  webacy_flags?: any[] | null;
  is_proxy?: boolean | null;
  is_blacklisted?: boolean | null;
  access_control?: boolean | null;
  contract_verified?: boolean | null;
  // GoPlus tax information
  buy_tax?: number | null;
  sell_tax?: number | null;
  transfer_tax?: number | null;
}

export interface TokenomicsData {
  token_address: string;
  circulating_supply: number | null;
  supply_cap: number | null;
  tvl_usd: number | null;
  treasury_usd: number | null;
  burn_mechanism: boolean | null;
  distribution_score: string | null;
  vesting_schedule: string | null;
  score: number | null;
  // Enhanced tokenomics fields
  actual_circulating_supply?: number | null;
  total_supply?: number | null;
  inflation_rate?: number | null;
  dex_liquidity_usd?: number | null;
  major_dex_pairs?: any[] | null;
  burn_events_detected?: boolean | null;
  burn_addresses_found?: string[] | null;
  top_holders_count?: number | null;
  distribution_gini_coefficient?: number | null;
  holder_concentration_risk?: string | null;
  treasury_addresses?: string[] | null;
  data_confidence_score?: number | null;
  last_holder_analysis?: string | null;
}

export interface LiquidityData {
  token_address: string;
  trading_volume_24h_usd: number | null;
  cex_listings: number | null;
  liquidity_locked_days: number | null;
  dex_depth_status: string | null;
  holder_distribution: string | null;
  score: number | null;
}

export interface CommunityData {
  token_address: string;
  twitter_followers: number | null;
  twitter_verified: boolean | null;
  twitter_growth_7d: number | null;
  discord_members: number | null;
  telegram_members: number | null;
  team_visibility: string | null;
  active_channels: string[] | null;
  score: number | null;
  // LunarCrush fields
  galaxy_score: number | null;
  alt_rank: number | null;
  sentiment: number | null;
  interactions_24h: number | null;
  posts_active: number | null;
  contributors_active: number | null;
  social_dominance: number | null;
  trend: string | null;
}

export interface DevelopmentData {
  token_address: string;
  github_repo: string | null;
  is_open_source: boolean | null;
  contributors_count: number | null;
  commits_30d: number | null;
  last_commit: string | null;
  stars: number | null;
  forks: number | null;
  open_issues: number | null;
  language: string | null;
  is_archived: boolean | null;
  repo_created_at: string | null;
  roadmap_progress: string | null;
  score: number | null;
}

// Helper function for safe property access
const safeAccess = <T>(data: any, key: string, fallback: T): T => {
  return data && data[key] != null ? data[key] : fallback;
};

// Helper function for safe boolean access - returns null when unavailable
const safeBooleanAccess = (data: any, key: string): boolean | null => {
  if (!data || data[key] === null || data[key] === undefined) {
    return null;
  }
  return Boolean(data[key]);
};

// Helper function for safe number access
const safeNumberAccess = (data: any, key: string, fallback: number = 0): number => {
  return data && data[key] != null ? Number(data[key]) : fallback;
};

// Helper to get badge variant for boolean security values (handles null)
const getSecurityBadgeVariant = (value: boolean | null, positiveIsSafe: boolean): "green" | "red" | "gray" => {
  if (value === null) return "gray"; // Unknown = gray
  if (positiveIsSafe) {
    return value ? "green" : "red"; // true is safe, false is risky
  } else {
    return value ? "red" : "green"; // true is risky, false is safe
  }
};

// Helper to get badge label for boolean values (handles null)
const getSecurityBadgeLabel = (value: boolean | null): string => {
  if (value === null) return "Unknown";
  return value ? "Yes" : "No";
};

// Transform security data into feature format
export const transformSecurityData = (data: SecurityData | null): CategoryFeature[] => {
  if (!data) {
    return [
      { icon: Shield, title: "Contract Verified", description: "Source code is public and verified on block explorer", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: AlertCircle, title: "Honeypot Detection", description: "Checks if token can be sold after purchase", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: Shield, title: "Ownership Renounced", description: "Contract ownership has been renounced (more secure)", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: Lock, title: "Mint Function", description: "Ability to create new tokens", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: Activity, title: "Freeze Authority", description: "Ability to freeze token transfers", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: Shield, title: "Security Audit", description: "Third-party security audit status", badgeLabel: "Unknown", badgeVariant: "gray" }
    ];
  }

  // Priority order: Most important security checks first
  const features: CategoryFeature[] = [];

  // 1. CONTRACT VERIFICATION (Most important - can't audit unverified code)
  // Solana tokens share one token program, so there is no per-token source code to verify: no row instead of "Unknown".
  const contractVerified = safeBooleanAccess(data, 'contract_verified');
  if (data.chain_id !== 'solana') features.push({
    icon: Shield,
    title: "Contract Verified",
    description: contractVerified === null
      ? "Verification status unknown - source code availability not confirmed"
      : contractVerified
        ? "Source code is publicly verified on block explorer"
        : "Source code NOT verified - higher risk, cannot audit",
    badgeLabel: getSecurityBadgeLabel(contractVerified),
    badgeVariant: getSecurityBadgeVariant(contractVerified, true)
  });

  // 2. HONEYPOT DETECTION (Critical - can you sell the token?)
  const honeypotDetected = safeBooleanAccess(data, 'honeypot_detected');
  features.push({
    icon: AlertCircle,
    title: "Honeypot Detection",
    description: honeypotDetected === null
      ? "Honeypot check unavailable - sell functionality not tested"
      : honeypotDetected
        ? "WARNING: Honeypot detected - tokens may not be sellable"
        : "No honeypot detected - token can be sold normally",
    badgeLabel: honeypotDetected === null ? "Unknown" : honeypotDetected ? "Detected ⚠️" : "Clean ✓",
    badgeVariant: getSecurityBadgeVariant(honeypotDetected, false)
  });

  // 3. OWNERSHIP STATUS
  const ownershipRenounced = safeBooleanAccess(data, 'ownership_renounced');
  features.push({
    icon: Shield,
    title: "Ownership Renounced",
    description: ownershipRenounced === null
      ? "We could not confirm who controls this contract - it may use admin roles"
      : ownershipRenounced
        ? "No one owns this contract - ownership was given up, or it never had an owner"
        : "Owner can still modify contract - requires trust in team",
    badgeLabel: getSecurityBadgeLabel(ownershipRenounced),
    badgeVariant: getSecurityBadgeVariant(ownershipRenounced, true)
  });

  // 4. MINT FUNCTION
  const canMint = safeBooleanAccess(data, 'can_mint');
  features.push({
    icon: Lock,
    title: "Mint Function",
    description: canMint === null
      ? "Mint capability unknown - supply inflation risk unclear"
      : canMint
        ? "Contract can mint new tokens - supply may increase (inflation risk)"
        : "No mint function - fixed supply (better for value preservation)",
    badgeLabel: getSecurityBadgeLabel(canMint),
    badgeVariant: getSecurityBadgeVariant(canMint, false)
  });

  // 5. FREEZE AUTHORITY
  const freezeAuthority = safeBooleanAccess(data, 'freeze_authority');
  features.push({
    icon: Activity,
    title: "Freeze Authority",
    description: freezeAuthority === null
      ? "We could not confirm whether transfers can be paused"
      : freezeAuthority
        ? "Contract can freeze transfers - owner has significant control"
        : "No freeze authority - transfers cannot be blocked",
    badgeLabel: getSecurityBadgeLabel(freezeAuthority),
    badgeVariant: getSecurityBadgeVariant(freezeAuthority, false)
  });

  // 6. WEBACY RISK ASSESSMENT (if available)
  if (data.webacy_risk_score !== null && data.webacy_risk_score !== undefined) {
    const riskScore = data.webacy_risk_score;
    const flagCount = data.webacy_flags?.length || 0;
    const severity = data.webacy_severity || 'unknown';

    features.push({
      icon: AlertCircle,
      title: "Webacy Risk Assessment",
      description: flagCount > 0
        ? `${flagCount} risk flag${flagCount > 1 ? 's' : ''} detected - ${severity} severity`
        : `Risk score: ${riskScore}/100 - ${severity} risk level`,
      badgeLabel: riskScore >= 70 ? `High Risk (${riskScore})` :
                  riskScore >= 40 ? `Medium Risk (${riskScore})` :
                  riskScore >= 20 ? `Low Risk (${riskScore})` :
                  `Minimal Risk (${riskScore})`,
      badgeVariant: riskScore >= 70 ? 'red' : riskScore >= 40 ? 'orange' : riskScore >= 20 ? 'yellow' : 'green'
    });
  }

  // 7. SECURITY AUDIT
  const auditStatus = safeAccess(data, 'audit_status', null);
  if (auditStatus && auditStatus !== 'unknown') {
    features.push({
      icon: Shield,
      title: "Security Audit",
      description: auditStatus === 'verified'
        ? "Contract has been audited by a third-party security firm"
        : "No verified security audit found",
      badgeLabel: auditStatus === 'verified' ? 'Audited ✓' : 'Not Audited',
      badgeVariant: auditStatus === 'verified' ? 'green' : 'yellow'
    });
  }

  // 8. PROXY CONTRACT (Upgradeability risk)
  const isProxy = safeBooleanAccess(data, 'is_proxy');
  if (isProxy !== null) {
    features.push({
      icon: Shield,
      title: "Proxy Contract",
      description: isProxy
        ? "Contract is upgradeable via proxy - code can be changed by owner"
        : "Not a proxy contract - code is immutable",
      badgeLabel: getSecurityBadgeLabel(isProxy),
      badgeVariant: isProxy ? "yellow" : "green"
    });
  }

  // 9. BLACKLIST FUNCTION
  const hasBlacklist = safeBooleanAccess(data, 'is_blacklisted');
  if (hasBlacklist !== null) {
    features.push({
      icon: AlertCircle,
      title: "Blacklist Function",
      description: hasBlacklist
        ? "Contract can blacklist addresses - owner can block specific wallets"
        : "No blacklist function - all addresses treated equally",
      badgeLabel: hasBlacklist ? "Present ⚠️" : "None ✓",
      badgeVariant: hasBlacklist ? "red" : "green"
    });
  }

  // 10. ACCESS CONTROL
  const hasAccessControl = safeBooleanAccess(data, 'access_control');
  if (hasAccessControl !== null) {
    features.push({
      icon: Lock,
      title: "Access Control",
      description: hasAccessControl
        ? "Special privileges exist for certain addresses - unequal access"
        : "No special access controls - equal treatment for all users",
      badgeLabel: hasAccessControl ? "Present" : "None ✓",
      badgeVariant: hasAccessControl ? "yellow" : "green"
    });
  }

  // 11. TRANSACTION TAXES - Buy Tax
  if (data.buy_tax !== null && data.buy_tax !== undefined) {
    const buyTaxPercent = data.buy_tax * 100;
    features.push({
      icon: DollarSign,
      title: "Buy Tax",
      description: buyTaxPercent === 0
        ? "No buy tax - full amount goes to purchase"
        : buyTaxPercent > 10
          ? `HIGH buy tax of ${buyTaxPercent.toFixed(1)}% - significant cost to purchase`
          : `${buyTaxPercent.toFixed(1)}% buy tax - moderate transaction cost`,
      badgeLabel: `${buyTaxPercent.toFixed(1)}%`,
      badgeVariant: buyTaxPercent === 0 ? "green" : buyTaxPercent > 10 ? "red" : buyTaxPercent > 5 ? "yellow" : "blue"
    });
  }

  // 12. TRANSACTION TAXES - Sell Tax
  if (data.sell_tax !== null && data.sell_tax !== undefined) {
    const sellTaxPercent = data.sell_tax * 100;
    features.push({
      icon: DollarSign,
      title: "Sell Tax",
      description: sellTaxPercent === 0
        ? "No sell tax - full proceeds from sale"
        : sellTaxPercent > 10
          ? `HIGH sell tax of ${sellTaxPercent.toFixed(1)}% - difficult to exit position`
          : `${sellTaxPercent.toFixed(1)}% sell tax - moderate transaction cost`,
      badgeLabel: `${sellTaxPercent.toFixed(1)}%`,
      badgeVariant: sellTaxPercent === 0 ? "green" : sellTaxPercent > 10 ? "red" : sellTaxPercent > 5 ? "yellow" : "blue"
    });
  }

  // 13. TRANSFER TAX (if different from buy/sell)
  if (data.transfer_tax !== null && data.transfer_tax !== undefined &&
      data.transfer_tax > 0 && data.transfer_tax !== data.buy_tax && data.transfer_tax !== data.sell_tax) {
    const transferTaxPercent = data.transfer_tax * 100;
    features.push({
      icon: DollarSign,
      title: "Transfer Tax",
      description: `${transferTaxPercent.toFixed(1)}% tax on wallet-to-wallet transfers`,
      badgeLabel: `${transferTaxPercent.toFixed(1)}%`,
      badgeVariant: transferTaxPercent > 5 ? "red" : transferTaxPercent > 2 ? "yellow" : "blue"
    });
  }

  return features;
};

// Transform tokenomics data into feature format
export const transformTokenomicsData = (data: TokenomicsData | null, tokenDataCache?: any): CategoryFeature[] => {
  if (!data) {
    return [
      { icon: Coins, title: "Circulating Supply", description: "Number of tokens currently in circulation", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: DollarSign, title: "TVL (USD)", description: "Total Value Locked from DeFiLlama", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: TrendingUp, title: "Treasury (USD)", description: "Value held in project treasury", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: Users, title: "Distribution Quality", description: "How well distributed the token supply is among holders", badgeLabel: "Unknown", badgeVariant: "gray" }
    ];
  }

  // Enhanced supply analysis with real vs total supply - prioritize token_data_cache
  const totalSupply = safeNumberAccess(data, 'total_supply');
  const circulatingSupply = safeNumberAccess(tokenDataCache, 'circulating_supply') ||
                          safeNumberAccess(data, 'actual_circulating_supply') ||
                          safeNumberAccess(data, 'circulating_supply');
  const supplyCap = safeNumberAccess(data, 'supply_cap');

  console.log('[TRANSFORM-TOKENOMICS] Circulating supply sources:', {
    fromTokenDataCache: safeNumberAccess(tokenDataCache, 'circulating_supply'),
    fromActualCirculating: safeNumberAccess(data, 'actual_circulating_supply'),
    fromRegularCirculating: safeNumberAccess(data, 'circulating_supply'),
    finalValue: circulatingSupply
  });

  // Enhanced liquidity from DEX pairs
  const dexLiquidityUsd = safeNumberAccess(data, 'dex_liquidity_usd');
  const treasuryUsd = safeNumberAccess(data, 'treasury_usd');
  const burnMechanism = safeBooleanAccess(data, 'burn_mechanism');
  const burnEventsDetected = safeBooleanAccess(data, 'burn_events_detected');
  const inflationRate = safeNumberAccess(data, 'inflation_rate');

  // Enhanced distribution metrics
  const distributionScore = safeAccess(data, 'distribution_score', 'Unknown');
  const concentrationRisk = safeAccess(data, 'holder_concentration_risk', 'Unknown');
  const giniCoefficient = safeNumberAccess(data, 'distribution_gini_coefficient');
  const topHoldersCount = safeNumberAccess(data, 'top_holders_count');

  // Data quality indicators
  const confidenceScore = safeNumberAccess(data, 'data_confidence_score');

  // Build comprehensive metrics list
  const metrics: CategoryFeature[] = [];

  // 1. Total Supply (if available)
  if (totalSupply > 0 || supplyCap > 0) {
    const supply = totalSupply > 0 ? totalSupply : supplyCap;
    const isCapped = supplyCap > 0;
    metrics.push({
      icon: Coins,
      title: "Total Supply",
      description: isCapped
        ? `Maximum supply is capped (${formatTokensCompact(supply)} total)`
        : "Current total supply - may increase if minting is enabled",
      badgeLabel: formatTokensCompact(supply),
      badgeVariant: isCapped ? "green" : "yellow"
    });
  }

  // 2. Circulating Supply (with context of total)
  if (circulatingSupply > 0) {
    const ratio = totalSupply > 0 ? (circulatingSupply / totalSupply) * 100 : null;
    const description = ratio
      ? `${ratio.toFixed(1)}% of total supply in circulation (${formatTokensCompact(circulatingSupply)} of ${formatTokensCompact(totalSupply)})`
      : "Number of tokens currently in circulation";

    metrics.push({
      icon: Coins,
      title: "Circulating Supply",
      description,
      badgeLabel: formatTokensCompact(circulatingSupply),
      badgeVariant: ratio && ratio > 90 ? "green" : ratio && ratio > 50 ? "blue" : "orange"
    });
  }

  // 3. Inflation Rate (if available and meaningful)
  if (inflationRate !== 0 && inflationRate !== null) {
    const isInflationary = inflationRate > 0;
    const absRate = Math.abs(inflationRate);
    const description = isInflationary
      ? `Token supply is increasing at ${absRate.toFixed(2)}% per year - dilution risk`
      : `Deflationary: supply decreasing at ${absRate.toFixed(2)}% per year - scarcity increases`;

    metrics.push({
      icon: TrendingUp,
      title: "Inflation Rate",
      description,
      badgeLabel: (isInflationary ? "+" : "-") + absRate.toFixed(2) + "%/year",
      badgeVariant: isInflationary ? (absRate > 5 ? "orange" : "yellow") : "blue"
    });
  }

  // 4. Burn Mechanism (if available)
  if (burnMechanism !== null) {
    const hasActiveBurns = burnEventsDetected === true;
    const description = hasActiveBurns
      ? "Active burn mechanism detected - tokens are being permanently removed from supply"
      : burnMechanism
        ? "Burn mechanism exists - tokens can be removed from supply over time"
        : "No burn mechanism - token supply will not decrease through burns";

    metrics.push({
      icon: TrendingUp,
      title: "Burn Mechanism",
      description,
      badgeLabel: hasActiveBurns ? "Active ✓" : burnMechanism ? "Exists" : "None",
      badgeVariant: hasActiveBurns ? "green" : burnMechanism ? "green" : "yellow"
    });
  }

  // 5. Holder Distribution
  if (giniCoefficient > 0 || distributionScore !== "Unknown" || concentrationRisk !== "Unknown") {
    let distributionText = "";
    if (giniCoefficient > 0) {
      if (giniCoefficient < 0.4) distributionText = "very well distributed";
      else if (giniCoefficient < 0.6) distributionText = "moderately distributed";
      else if (giniCoefficient < 0.8) distributionText = "concentrated";
      else distributionText = "highly concentrated";
    }

    const description = giniCoefficient > 0
      ? `Supply is ${distributionText} among ${topHoldersCount || 'top'} holders (Gini coefficient: ${giniCoefficient.toFixed(2)})`
      : concentrationLevel(concentrationRisk) === null && concentrationRisk !== "Unknown"
        ? concentrationRisk
        : "How well tokens are distributed among holders - lower concentration is better";

    metrics.push({
      icon: Users,
      title: "Holder Distribution",
      description,
      badgeLabel: distributionScore !== "Unknown"
        ? distributionScore
        : concentrationBadge(concentrationRisk),
      badgeVariant: getDistributionVariant(distributionScore, concentrationRisk)
    });
  }

  // 6. Total Value Locked
  if (data.tvl_usd && data.tvl_usd > 0) {
    const tvl = data.tvl_usd;
    const description = tvl > 100000000
      ? `Strong TVL of ${formatCurrency(tvl)} indicates significant DeFi integration`
      : tvl > 10000000
        ? `Moderate TVL of ${formatCurrency(tvl)} from DeFiLlama`
        : `Low TVL of ${formatCurrency(tvl)} - limited DeFi usage`;

    metrics.push({
      icon: DollarSign,
      title: "Total Value Locked",
      description,
      badgeLabel: formatCurrency(tvl),
      badgeVariant: tvl > 100000000 ? "green" : tvl > 10000000 ? "blue" : "orange"
    });
  }

  // 7. DEX Liquidity (if available)
  if (dexLiquidityUsd > 0) {
    const description = dexLiquidityUsd > 1000000
      ? `High liquidity of ${formatCurrency(dexLiquidityUsd)} - easy to trade large amounts without slippage`
      : dexLiquidityUsd > 100000
        ? `Moderate liquidity of ${formatCurrency(dexLiquidityUsd)} - reasonable for trading`
        : `Low liquidity of ${formatCurrency(dexLiquidityUsd)} - higher slippage risk on large trades`;

    metrics.push({
      icon: Activity,
      title: "DEX Liquidity",
      description,
      badgeLabel: formatCurrency(dexLiquidityUsd),
      badgeVariant: dexLiquidityUsd > 1000000 ? "green" : dexLiquidityUsd > 100000 ? "blue" : "orange"
    });
  }

  // 8. Treasury Holdings
  if (treasuryUsd > 0) {
    const description = treasuryUsd > 1000000
      ? `Strong treasury of ${formatCurrency(treasuryUsd)} - project is well-funded`
      : treasuryUsd > 100000
        ? `Moderate treasury of ${formatCurrency(treasuryUsd)} - some runway available`
        : `Small treasury of ${formatCurrency(treasuryUsd)} - limited resources`;

    metrics.push({
      icon: TrendingUp,
      title: "Treasury Holdings",
      description,
      badgeLabel: formatCurrency(treasuryUsd),
      badgeVariant: treasuryUsd > 1000000 ? "green" : treasuryUsd > 100000 ? "blue" : "orange"
    });
  }

  // If we have comprehensive data, return it; otherwise fall back to basic 4 metrics
  if (metrics.length >= 4) {
    return metrics;
  }

  // Fallback to basic metrics if insufficient data
  return [
    {
      icon: Coins,
      title: "Circulating Supply",
      description: circulatingSupply > 0 ? "Number of tokens currently in circulation" : "Circulating supply information not available",
      badgeLabel: circulatingSupply > 0 ? formatTokensCompact(circulatingSupply) : "Not Available",
      badgeVariant: circulatingSupply > 0 ? "blue" : "gray"
    },
    {
      icon: DollarSign,
      title: "TVL (USD)",
      description: "Total Value Locked from DeFiLlama",
      badgeLabel: data.tvl_usd && data.tvl_usd > 0 ? formatCurrency(data.tvl_usd) : "Not Available",
      badgeVariant: data.tvl_usd && data.tvl_usd > 10000000 ? "green" : data.tvl_usd && data.tvl_usd > 1000000 ? "blue" : data.tvl_usd && data.tvl_usd > 100000 ? "orange" : "gray"
    },
    {
      icon: TrendingUp,
      title: "Treasury (USD)",
      description: "Value held in project treasury",
      badgeLabel: treasuryUsd > 0 ? formatCurrency(treasuryUsd) : "Not Available",
      badgeVariant: treasuryUsd > 500000 ? "green" : treasuryUsd > 50000 ? "blue" : treasuryUsd > 0 ? "orange" : "gray"
    },
    {
      icon: Users,
      title: "Distribution Quality",
      description: giniCoefficient > 0
        ? `Supply distribution among ${topHoldersCount || 'top'} holders (Gini: ${giniCoefficient.toFixed(2)})`
        : "How well distributed the token supply is among holders",
      badgeLabel: distributionScore !== "Unknown" ? distributionScore : concentrationBadge(concentrationRisk),
      badgeVariant: getDistributionVariant(distributionScore, concentrationRisk)
    }
  ];
};

// holder_concentration_risk is a level on old scans ("High") and a sentence on current ones ("Top 10 hold 71.4% of ...").
const LEVELS = ["Low", "Medium", "High", "Very High"];
const concentrationLevel = (text: string): string | null => (LEVELS.includes(text) ? text : null);
const concentrationPct = (text: string): number | null => {
  const adjusted = text.match(/([\d.]+)% excluding/) ?? text.match(/^Top 10 hold ([\d.]+)%/);
  return adjusted ? Number(adjusted[1]) : null;
};
function concentrationBadge(text: string): string {
  if (concentrationLevel(text)) return `${text} Risk`;
  const pct = concentrationPct(text);
  return pct === null ? "Unknown" : `Top 10: ${pct.toFixed(0)}%`;
}

// Helper function to determine distribution badge variant
function getDistributionVariant(distributionScore: string, concentrationRisk: string): "gray" | "blue" | "green" | "red" | "orange" | "yellow" {
  if (distributionScore !== "Unknown") {
    switch (distributionScore) {
      case "Excellent": return "green";
      case "Good": return "blue";
      case "Fair": return "orange";
      case "Poor": return "red";
      default: return "gray";
    }
  }
  
  // same bands as the top-10 points in scanner/scoring.ts
  const pct = concentrationPct(concentrationRisk);
  if (pct !== null) return pct >= 70 ? "red" : pct >= 50 ? "orange" : pct >= 35 ? "yellow" : "green";

  if (concentrationRisk !== "Unknown") {
    switch (concentrationRisk) {
      case "Low": return "green";
      case "Medium": return "blue";
      case "High": return "orange";
      case "Very High": return "red";
      default: return "gray";
    }
  }
  
  return "gray";
}

// Transform liquidity data into feature format
export const transformLiquidityData = (data: LiquidityData | null): CategoryFeature[] => {
  if (!data) {
    return [
      { icon: TrendingUp, title: "Trading Volume (24h)", description: "Total trading volume in the last 24 hours - indicates liquidity and ease of buying/selling", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: Lock, title: "Liquidity Lock", description: "How long liquidity is locked for - prevents sudden removal of trading liquidity", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: Activity, title: "DEX Depth", description: "Liquidity depth on decentralized exchanges - affects slippage and price impact on trades", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: BarChart3, title: "CEX Listings", description: "Number of centralized exchange listings - indicates accessibility and institutional adoption", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: Users, title: "Holder Distribution", description: "How tokens are distributed among holders - concentrated holdings increase manipulation risk", badgeLabel: "Unknown", badgeVariant: "gray" }
    ];
  }

  const tradingVolume = safeNumberAccess(data, 'trading_volume_24h_usd');
  const cexListings = safeNumberAccess(data, 'cex_listings');
  const liquidityLocked = safeNumberAccess(data, 'liquidity_locked_days');
  const dexDepth = safeAccess(data, 'dex_depth_status', 'Unknown');
  const holderDistribution = safeAccess(data, 'holder_distribution', 'Unknown');

  // Build comprehensive liquidity metrics
  const metrics: CategoryFeature[] = [];

  // 1. Trading Volume (24h) - Critical for understanding liquidity
  let volumeVariant: "gray" | "blue" | "green" | "red" | "orange" | "yellow" = "gray";

  if (tradingVolume === 0) {
    volumeVariant = "red";
  } else if (tradingVolume < 1000) {
    volumeVariant = "red";
  } else if (tradingVolume < 10000) {
    volumeVariant = "orange";
  } else if (tradingVolume < 100000) {
    volumeVariant = "yellow";
  } else if (tradingVolume < 1000000) {
    volumeVariant = "blue";
  } else {
    volumeVariant = "green";
  }

  metrics.push({
    icon: TrendingUp,
    title: "Trading Volume (24h)",
    description: "Total trading volume in the last 24 hours - indicates liquidity and ease of buying/selling",
    badgeLabel: tradingVolume > 0 ? formatCurrency(tradingVolume) : "No Volume",
    badgeVariant: volumeVariant
  });

  // 2. Liquidity Lock - Important security measure
  let lockVariant: "gray" | "blue" | "green" | "red" | "orange" | "yellow" = "gray";

  if (liquidityLocked === 0) {
    lockVariant = "red";
  } else if (liquidityLocked < 30) {
    lockVariant = "orange";
  } else if (liquidityLocked < 90) {
    lockVariant = "yellow";
  } else if (liquidityLocked < 365) {
    lockVariant = "blue";
  } else if (liquidityLocked < 730) {
    lockVariant = "green";
  } else {
    lockVariant = "green";
  }

  metrics.push({
    icon: Lock,
    title: "Liquidity Lock",
    description: "How long liquidity is locked for - prevents sudden removal of trading liquidity",
    badgeLabel: liquidityLocked > 0 ? `${liquidityLocked} days` : "Not Locked",
    badgeVariant: lockVariant
  });

  // 3. DEX Depth - Liquidity depth assessment
  let depthVariant: "gray" | "blue" | "green" | "red" | "orange" | "yellow" = "gray";
  const normalizedDepth = dexDepth.toLowerCase();

  if (normalizedDepth === "unknown" || !dexDepth) {
    depthVariant = "gray";
  } else if (normalizedDepth === "good" || normalizedDepth === "high") {
    depthVariant = "green";
  } else if (normalizedDepth === "medium" || normalizedDepth === "moderate") {
    depthVariant = "blue";
  } else if (normalizedDepth === "limited" || normalizedDepth === "low") {
    depthVariant = "orange";
  } else if (normalizedDepth === "very low" || normalizedDepth === "poor") {
    depthVariant = "red";
  } else {
    depthVariant = "gray";
  }

  metrics.push({
    icon: Activity,
    title: "DEX Depth",
    description: "Liquidity depth on decentralized exchanges - affects slippage and price impact on trades",
    badgeLabel: dexDepth.charAt(0).toUpperCase() + dexDepth.slice(1),
    badgeVariant: depthVariant
  });

  // 4. CEX Listings - Exchange availability
  let cexVariant: "gray" | "blue" | "green" | "red" | "orange" | "yellow" = "gray";

  if (cexListings === 0) {
    cexVariant = "orange";
  } else if (cexListings === 1) {
    cexVariant = "yellow";
  } else if (cexListings < 5) {
    cexVariant = "blue";
  } else if (cexListings < 10) {
    cexVariant = "green";
  } else {
    cexVariant = "green";
  }

  metrics.push({
    icon: BarChart3,
    title: "CEX Listings",
    description: "Number of centralized exchange listings - indicates accessibility and institutional adoption",
    badgeLabel: cexListings === 0 ? "None" : cexListings.toString(),
    badgeVariant: cexVariant
  });

  // 5. Holder Distribution - Concentration risk
  let distributionVariant: "gray" | "blue" | "green" | "red" | "orange" | "yellow" = "gray";
  const normalizedDistribution = holderDistribution.toLowerCase();

  if (normalizedDistribution === "unknown") {
    distributionVariant = "gray";
  } else if (normalizedDistribution === "low" || normalizedDistribution === "good") {
    distributionVariant = "green";
  } else if (normalizedDistribution === "medium" || normalizedDistribution === "fair" || normalizedDistribution === "moderate") {
    distributionVariant = "blue";
  } else if (normalizedDistribution === "high" || normalizedDistribution === "poor") {
    distributionVariant = "orange";
  } else if (normalizedDistribution === "very high" || normalizedDistribution === "critical") {
    distributionVariant = "red";
  } else {
    distributionVariant = "gray";
  }

  metrics.push({
    icon: Users,
    title: "Holder Distribution",
    description: "How tokens are distributed among holders - concentrated holdings increase manipulation risk",
    badgeLabel: holderDistribution.charAt(0).toUpperCase() + holderDistribution.slice(1) + " Risk",
    badgeVariant: distributionVariant
  });

  return metrics;
};

// Transform community data into feature format
export const transformCommunityData = (data: CommunityData | null): CategoryFeature[] => {
  if (!data) {
    return [
      { icon: Heart, title: "Sentiment", description: "Community sentiment across social platforms — higher is more positive", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: TrendingUp, title: "Social Dominance", description: "Share of total crypto social conversation", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: Activity, title: "Trend", description: "Social momentum direction — is buzz growing or fading?", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: Hash, title: "Discord Members", description: "Active Discord community size", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: MessageCircle, title: "Telegram Members", description: "Telegram group participation", badgeLabel: "Unknown", badgeVariant: "gray" }
    ];
  }

  const sentiment = safeNumberAccess(data, 'sentiment');
  const socialDominance = safeNumberAccess(data, 'social_dominance');
  const trend = safeAccess(data, 'trend', null) as string | null;
  const discordMembers = safeNumberAccess(data, 'discord_members');
  const telegramMembers = safeNumberAccess(data, 'telegram_members');

  // Paywalled metrics (show as available but locked)
  const galaxyScore = safeNumberAccess(data, 'galaxy_score');
  const altRank = safeNumberAccess(data, 'alt_rank');
  const interactions24h = safeNumberAccess(data, 'interactions_24h');

  const metrics: CategoryFeature[] = [];

  // 1. Sentiment (primary metric)
  let sentVariant: CategoryFeature["badgeVariant"] = "gray";
  if (sentiment >= 75) sentVariant = "green";
  else if (sentiment >= 60) sentVariant = "blue";
  else if (sentiment >= 45) sentVariant = "yellow";
  else if (sentiment > 0) sentVariant = "orange";

  metrics.push({
    icon: Heart,
    title: "Sentiment",
    description: "Share of positive community sentiment votes on CoinGecko — higher is more positive",
    badgeLabel: sentiment > 0 ? `${sentiment.toFixed(1)}%` : "—",
    badgeVariant: sentVariant
  });

  // 2. Social Dominance
  let domVariant: CategoryFeature["badgeVariant"] = "gray";
  if (socialDominance >= 2) domVariant = "green";
  else if (socialDominance >= 0.5) domVariant = "blue";
  else if (socialDominance >= 0.1) domVariant = "yellow";
  else if (socialDominance > 0) domVariant = "orange";

  metrics.push({
    icon: TrendingUp,
    title: "Social Dominance",
    description: "Share of total crypto social conversation · Not available: we have no social data source for it right now",
    badgeLabel: socialDominance > 0 ? `${socialDominance.toFixed(3)}%` : "—",
    badgeVariant: domVariant
  });

  // 3. Trend
  let trendVariant: CategoryFeature["badgeVariant"] = "gray";
  let trendLabel = "—";
  if (trend === 'up') { trendVariant = "green"; trendLabel = "↑ Rising"; }
  else if (trend === 'flat') { trendVariant = "blue"; trendLabel = "→ Stable"; }
  else if (trend === 'down') { trendVariant = "red"; trendLabel = "↓ Falling"; }

  metrics.push({
    icon: Activity,
    title: "Trend",
    description: "Social momentum direction · Not available: we have no social data source for it right now",
    badgeLabel: trendLabel,
    badgeVariant: trendVariant
  });

  // 4. Discord Members
  let discordVariant: CategoryFeature["badgeVariant"] = "gray";
  if (discordMembers > 50000) discordVariant = "green";
  else if (discordMembers > 5000) discordVariant = "blue";
  else if (discordMembers > 500) discordVariant = "yellow";
  else if (discordMembers > 0) discordVariant = "orange";

  metrics.push({
    icon: Hash,
    title: "Discord Members",
    description: "Active Discord community size — engaged communities provide support and long-term sustainability",
    badgeLabel: discordMembers > 0 ? formatNumber(discordMembers) : "No Discord",
    badgeVariant: discordVariant
  });

  // 5. Telegram Members
  let telegramVariant: CategoryFeature["badgeVariant"] = "gray";
  if (telegramMembers > 50000) telegramVariant = "green";
  else if (telegramMembers > 5000) telegramVariant = "blue";
  else if (telegramMembers > 500) telegramVariant = "yellow";
  else if (telegramMembers > 0) telegramVariant = "orange";

  metrics.push({
    icon: MessageCircle,
    title: "Telegram Members",
    description: "Telegram group participation — large groups indicate widespread community engagement",
    badgeLabel: telegramMembers > 0 ? formatNumber(telegramMembers) : "No Telegram",
    badgeVariant: telegramVariant
  });

  // 6. Paywalled metrics shown as locked (only if they have data from a previous paid scan)
  if (galaxyScore > 0) {
    metrics.push({
      icon: Star,
      title: "Galaxy Score",
      description: "LunarCrush Galaxy Score — overall social health metric",
      badgeLabel: `${galaxyScore}`,
      badgeVariant: galaxyScore >= 70 ? "green" : galaxyScore >= 50 ? "blue" : "yellow"
    });
  }

  if (altRank > 0) {
    metrics.push({
      icon: Award,
      title: "AltRank",
      description: "LunarCrush AltRank — lower is better",
      badgeLabel: `#${altRank}`,
      badgeVariant: altRank <= 100 ? "green" : altRank <= 500 ? "blue" : "yellow"
    });
  }

  if (interactions24h > 0) {
    metrics.push({
      icon: Users,
      title: "Daily Engagements",
      description: "Total social interactions in the last 24 hours",
      badgeLabel: formatNumber(interactions24h),
      badgeVariant: "blue"
    });
  }


  return metrics;
};

// Transform development data into feature format
export const transformDevelopmentData = (data: DevelopmentData | null): CategoryFeature[] => {
  if (!data) {
    return [
      { icon: Github, title: "Repository", description: "Project's GitHub repository and visibility status", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: Star, title: "GitHub Stars", description: "Community recognition and project popularity", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: Users, title: "Contributors", description: "Active developers contributing code to the project", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: GitCommit, title: "Recent Activity", description: "Code commits in the last 30 days - indicates active development", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: Activity, title: "Last Commit", description: "How recently the codebase was updated", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: GitFork, title: "Forks", description: "Number of times the repository has been forked", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: AlertOctagon, title: "Open Issues", description: "Unresolved bug reports and feature requests", badgeLabel: "Unknown", badgeVariant: "gray" },
      { icon: FileCode, title: "Language", description: "Primary programming language used in the codebase", badgeLabel: "Unknown", badgeVariant: "gray" }
    ];
  }

  const isOpenSource = safeBooleanAccess(data, 'is_open_source');
  const contributorsCount = safeNumberAccess(data, 'contributors_count');
  const commits30d = safeNumberAccess(data, 'commits_30d');
  const lastCommit = safeAccess(data, 'last_commit', null);
  const stars = safeNumberAccess(data, 'stars');
  const forks = safeNumberAccess(data, 'forks');
  const openIssues = safeNumberAccess(data, 'open_issues');
  const language = safeAccess(data, 'language', null);
  const isArchived = safeBooleanAccess(data, 'is_archived');
  const githubRepo = safeAccess(data, 'github_repo', null);

  // Calculate days since last commit
  const daysSinceCommit = lastCommit ? Math.floor((Date.now() - new Date(lastCommit).getTime()) / (1000 * 60 * 60 * 24)) : null;

  // Format repository badge
  let repoBadgeLabel = "Unknown";
  let repoBadgeVariant: "gray" | "blue" | "green" | "red" | "orange" | "yellow" = "gray";

  if (githubRepo) {
    repoBadgeLabel = isArchived ? "Archived" : "Public";
    repoBadgeVariant = isArchived ? "red" : "green";
  } else if (isOpenSource) {
    repoBadgeLabel = "Public";
    repoBadgeVariant = "green";
  } else {
    repoBadgeLabel = "Not Found";
    repoBadgeVariant = "orange";
  }

  return [
    {
      icon: Github,
      title: "Repository",
      description: "Project's GitHub repository and visibility status",
      badgeLabel: repoBadgeLabel,
      badgeVariant: repoBadgeVariant
    },
    {
      icon: Star,
      title: "GitHub Stars",
      description: "Community recognition and project popularity",
      badgeLabel: stars >= 1000 ? `${(stars / 1000).toFixed(1)}k` : stars.toString(),
      badgeVariant: stars >= 1000 ? "green" : stars >= 100 ? "blue" : stars >= 10 ? "orange" : "gray"
    },
    {
      icon: Users,
      title: "Contributors",
      description: "Active developers contributing code to the project",
      badgeLabel: contributorsCount.toString(),
      badgeVariant: contributorsCount >= 50 ? "green" : contributorsCount >= 10 ? "blue" : contributorsCount >= 3 ? "orange" : contributorsCount >= 1 ? "yellow" : "gray"
    },
    {
      icon: GitCommit,
      title: "Recent Activity",
      description: "Code commits in the last 30 days - indicates active development",
      badgeLabel: commits30d === 0 ? "No commits" : `${commits30d} commits`,
      badgeVariant: commits30d >= 20 ? "green" : commits30d >= 10 ? "blue" : commits30d >= 5 ? "orange" : commits30d >= 1 ? "yellow" : "red"
    },
    {
      icon: Activity,
      title: "Last Commit",
      description: "How recently the codebase was updated",
      badgeLabel: daysSinceCommit !== null ?
        (daysSinceCommit === 0 ? "Today" :
         daysSinceCommit === 1 ? "Yesterday" :
         daysSinceCommit < 30 ? `${daysSinceCommit} days ago` :
         daysSinceCommit < 365 ? `${Math.floor(daysSinceCommit / 30)} months ago` :
         `${Math.floor(daysSinceCommit / 365)} years ago`) : "Unknown",
      badgeVariant: daysSinceCommit !== null ?
        (daysSinceCommit <= 7 ? "green" :
         daysSinceCommit <= 30 ? "blue" :
         daysSinceCommit <= 90 ? "orange" :
         daysSinceCommit <= 180 ? "yellow" : "red") : "gray"
    },
    {
      icon: GitFork,
      title: "Forks",
      description: "Number of times the repository has been forked",
      badgeLabel: forks >= 1000 ? `${(forks / 1000).toFixed(1)}k` : forks.toString(),
      badgeVariant: forks >= 100 ? "green" : forks >= 20 ? "blue" : forks >= 5 ? "orange" : forks >= 1 ? "yellow" : "gray"
    },
    {
      icon: AlertOctagon,
      title: "Open Issues",
      description: "Unresolved bug reports and feature requests",
      badgeLabel: openIssues === 0 ? "None" : openIssues.toString(),
      badgeVariant: openIssues === 0 ? "green" : openIssues <= 10 ? "blue" : openIssues <= 50 ? "orange" : "red"
    },
    {
      icon: FileCode,
      title: "Language",
      description: "Primary programming language used in the codebase",
      badgeLabel: language || "Unknown",
      badgeVariant: language ?
        (language === "Solidity" || language === "Rust" || language === "Go" ? "blue" :
         language === "TypeScript" || language === "JavaScript" ? "green" :
         language === "Python" ? "orange" : "gray") : "gray"
    }
  ];
};

// ---- Scoring 3.x: the cards show exactly what the score read, with the scanner's own values. Scans of 2.x use the functions above.
const V3_ICON: Record<string, LucideIcon> = {
  honeypot: AlertCircle, mint_authority_active: Lock, upgradeable_proxy: FileCode, max_tax_pct: DollarSign, transfer_tax_pct: DollarSign, tax_modifiable: DollarSign,
  pausable: Activity, freeze_authority_active: Activity, blacklist: AlertOctagon, source_verified: Code,
  top10_tradable_pct: Users, circulating_ratio: Coins, unlock_90d_pct_of_circ: TrendingUp, unlock_90d_min_pct_of_circ: TrendingUp,
  slippage_10k_pct: DollarSign, slippage_100k_pct: DollarSign, volume_24h_usd: BarChart3, live_liquidity_usd: Activity,
  people_90d: Users, weeks_active_13: Activity, commits_90d: GitCommit,
  x_people_per_day: MessageCircle, holder_count: Users, buyers_24h: TrendingUp, online_now: Hash,
};
const V3_ORDER: Record<string, string[]> = {
  liquidity: ["slippage_10k_pct", "slippage_100k_pct", "volume_24h_usd", "live_liquidity_usd"],
  development: ["people_90d", "weeks_active_13", "commits_90d"],
};
const byPoints = (points: number, max: number): CategoryFeature["badgeVariant"] => {
  const share = max ? points / max : 0;
  return share >= 0.75 ? "green" : share >= 0.4 ? "yellow" : share > 0 ? "orange" : "red";
};

export const transformV3Dimension = (key: string, d: V3Dimension | undefined, scannedAt?: string | null): CategoryFeature[] => {
  if (!d) return [];
  if (noPublicCode(d)) return [{ icon: Github, title: "Public code", description: "No public code found. We checked every source we have for this project.", badgeLabel: "Not found", badgeVariant: "red" }];
  const used = d.inputs_used ?? {};
  const order = V3_ORDER[key] ?? [];
  const keys = [...order.filter((k) => used[k]), ...Object.keys(used).filter((k) => !order.includes(k))];
  const read = keys.map((k): CategoryFeature => ({
    icon: V3_ICON[k] ?? Shield,
    title: inputTitle(k),
    description: inputSentence(k, used[k], scannedAt),
    badgeLabel: inputBadge(k, used[k]),
    badgeVariant: used[k].value === null ? "gray" : byPoints(used[k].points, used[k].max),
  }));
  const missing = Object.entries(d.inputs_excluded ?? {}).map(([k, why]): CategoryFeature => ({
    icon: V3_ICON[k] ?? Shield,
    title: inputTopic(k),
    description: `Not counted: ${whyWords(why) ?? why}.`,
    badgeLabel: "No answer",
    badgeVariant: "gray",
  }));
  return [...read, ...missing];
};
