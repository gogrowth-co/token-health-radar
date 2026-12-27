
import CategoryScoreCard from "./CategoryScoreCard";
import { SECURITY_LINE, dimensionLevel, lowerFirst, notScoredText, noPublicCode, partialNotes, type V3Score } from "../../supabase/functions/_shared/scoreText";

interface CategoryScore {
  category: string;
  score: number | null; // null = not scored (missing or disputed inputs), never shown as 0
  level: string;
  color: string;
}

interface CategoryScoresGridProps {
  securityScore: number | null;
  tokenomicsScore: number | null;
  liquidityScore: number | null;
  communityScore: number | null;
  developmentScore: number | null;
  onCategoryClick: (category: string) => void;
  scoring?: V3Score | null; // the stored 3.x result; null for scans of 2.x, which keep their old words
}

export default function CategoryScoresGrid({
  securityScore,
  tokenomicsScore,
  liquidityScore,
  communityScore,
  developmentScore,
  onCategoryClick,
  scoring = null
}: CategoryScoresGridProps) {
  const getScoreLevel = (score: number | null) => {
    if (score === null) return "not_scored";
    if (score >= 70) return "high";
    if (score >= 40) return "medium";
    return "low";
  };

  const getScoreColor = (score: number | null) => {
    if (score === null) return "muted";
    if (score >= 70) return "success";
    if (score >= 40) return "warning";
    return "danger";
  };

  const categories: CategoryScore[] = [
    {
      category: "Security",
      score: securityScore,
      level: getScoreLevel(securityScore),
      color: getScoreColor(securityScore)
    },
    {
      category: "Tokenomics",
      score: tokenomicsScore,
      level: getScoreLevel(tokenomicsScore),
      color: getScoreColor(tokenomicsScore)
    },
    {
      category: "Liquidity",
      score: liquidityScore,
      level: getScoreLevel(liquidityScore),
      color: getScoreColor(liquidityScore)
    },
    {
      category: "Community",
      score: communityScore,
      level: getScoreLevel(communityScore),
      color: getScoreColor(communityScore)
    },
    {
      category: "Development",
      score: developmentScore,
      level: getScoreLevel(developmentScore),
      color: getScoreColor(developmentScore)
    }
  ];

  // 3.x: the word follows the finding that holds the score down, and the card says what that was or what was missing.
  const v3 = (category: string) => {
    const key = category.toLowerCase();
    const d = scoring?.dimensions[key];
    if (!scoring || !d) return {};
    const { level, word } = dimensionLevel(key, d);
    return {
      levelText: word,
      ...(level === "low" ? { level: "low", color: "danger" } : {}),
      finding: d.limit?.text ?? (noPublicCode(d) ? "No public code found" : undefined),
      notes: d.score === null ? [notScoredText(d)] : partialNotes(d).map((t) => `Partial: ${lowerFirst(t)}`),
    };
  };

  return (
    <div className="w-full">
      <h3 className={`text-xl font-semibold ${scoring ? "mb-2" : "mb-6"}`}>Token Health Categories</h3>
      {scoring && <p className="text-sm text-muted-foreground mb-6"><span className="font-medium">Security:</span> {SECURITY_LINE.charAt(0).toLowerCase() + SECURITY_LINE.slice(1)}</p>}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        {categories.map((category) => (
          <CategoryScoreCard
            key={category.category}
            category={category.category}
            score={category.score}
            level={category.level}
            color={category.color}
            onClick={() => onCategoryClick(category.category.toLowerCase())}
            {...v3(category.category)}
          />
        ))}
      </div>
    </div>
  );
}
