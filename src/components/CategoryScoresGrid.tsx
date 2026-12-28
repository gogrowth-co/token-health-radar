
import CategoryScoreCard from "./CategoryScoreCard";
import { scoreTone } from "@/lib/scoreBand";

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
}

export default function CategoryScoresGrid({
  securityScore,
  tokenomicsScore,
  liquidityScore,
  communityScore,
  developmentScore,
  onCategoryClick
}: CategoryScoresGridProps) {
  const getScoreLevel = (score: number | null) =>
    ({ healthy: "high", risk: "medium", critical: "low", none: "not_scored" })[scoreTone(score)];

  const getScoreColor = (score: number | null) =>
    ({ healthy: "success", risk: "warning", critical: "danger", none: "muted" })[scoreTone(score)];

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

  return (
    <div className="w-full">
      <h3 className="eyebrow mb-4">Token Health Categories</h3>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        {categories.map((category) => (
          <CategoryScoreCard
            key={category.category}
            category={category.category}
            score={category.score}
            level={category.level}
            color={category.color}
            onClick={() => onCategoryClick(category.category.toLowerCase())}
          />
        ))}
      </div>
    </div>
  );
}
