
import { Card } from "@/components/ui/card";

interface CategoryScoreCardProps {
  category: string;
  score: number | null; // null = not scored
  level: string;
  color: string;
  onClick?: () => void;
}

export default function CategoryScoreCard({
  category,
  score,
  level,
  color,
  onClick
}: CategoryScoreCardProps) {
  const getLevelText = () => {
    switch (level) {
      case 'high':
        return 'Excellent';
      case 'medium':
        return 'Good';
      case 'low':
        return 'Needs Improvement';
      case 'not_scored':
        return 'Not scored';
      default:
        return 'Unknown';
    }
  };

  const tone = color === 'success' ? 'tone-healthy' : color === 'warning' ? 'tone-risk' : color === 'danger' ? 'tone-critical' : 'tone-none';

  return (
    <Card
      className={`${tone} token-score-card cursor-pointer hover:border-tone/60`}
      onClick={onClick}
    >
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-16"
        style={{ background: 'radial-gradient(80% 100% at 50% 0%, hsl(var(--tone) / 0.16), transparent)' }}
        aria-hidden="true"
      />
      <div className="relative flex flex-col gap-2">
        <div className="text-sm font-medium capitalize text-muted-foreground">
          {category}
        </div>
        <div className="data text-3xl font-medium">
          {score === null ? '\u2014' : score}
        </div>
        <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-tone" style={{ width: `${score ?? 0}%` }} />
        </div>
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="h-2 w-2 rounded-full bg-tone" />
          {getLevelText()}
        </span>
      </div>
    </Card>
  );
}
