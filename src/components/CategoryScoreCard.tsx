
import { Card } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Progress } from "@/components/ui/progress";

interface CategoryScoreCardProps {
  category: string;
  score: number | null; // null = not scored
  level: string;
  color: string;
  onClick?: () => void;
  levelText?: string; // 3.x: replaces the word of the band
  finding?: string; // 3.x: what holds this score down
  notes?: string[]; // 3.x: what was missing, or why there is no score
}

export default function CategoryScoreCard({
  category,
  score,
  level,
  color,
  onClick,
  levelText,
  finding,
  notes
}: CategoryScoreCardProps) {
  const getColorClass = () => {
    switch (color) {
      case 'success':
        return 'bg-gradient-to-br from-emerald-400 to-green-500';
      case 'warning':
        return 'bg-gradient-to-br from-amber-400 to-orange-500';
      case 'danger':
        return 'bg-gradient-to-br from-red-400 to-rose-500';
      case 'muted':
        return 'bg-gradient-to-br from-slate-300 to-slate-400';
      case 'info':
      default:
        return 'bg-gradient-to-br from-blue-400 to-indigo-500';
    }
  };
  
  const getTextColorClass = () => {
    switch (color) {
      case 'success':
        return 'text-success';
      case 'warning':
        return 'text-warning';
      case 'danger':
        return 'text-danger';
      case 'muted':
        return 'text-muted-foreground';
      case 'info':
      default:
        return 'text-info';
    }
  };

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

  return (
    <Card 
      className="token-score-card cursor-pointer hover:shadow-md hover:scale-105 relative"
      onClick={onClick}
    >
      <div className={`score-gradient-bg ${getColorClass()}`}></div>
      
      <div className="flex flex-col items-center gap-2 p-1">
        <div className={`text-3xl font-bold ${getTextColorClass()}`}>
          {score === null ? '\u2014' : score}
        </div>
        
        <div className="text-sm font-medium capitalize">
          {category}
        </div>
        
        <Progress 
          value={score ?? 0} 
          className={`h-1.5 w-full ${color === 'success' ? 'bg-green-100 dark:bg-green-900/30' : 
                   color === 'warning' ? 'bg-amber-100 dark:bg-amber-900/30' : 
                   color === 'danger' ? 'bg-red-100 dark:bg-red-900/30' : 
                   'bg-blue-100 dark:bg-blue-900/30'}`}
        />

        <span className={`text-xs ${getTextColorClass()}`}>
          {levelText ?? getLevelText()}
        </span>

        {finding && <p className="text-xs text-center font-medium leading-snug">{finding}</p>}
        {notes?.map((n) => <p key={n} className="text-xs text-center text-muted-foreground leading-snug">{n}</p>)}
      </div>
    </Card>
  );
}
