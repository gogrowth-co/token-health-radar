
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
        return 'bg-gradient-to-br from-success to-success';
      case 'warning':
        return 'bg-gradient-to-br from-warning to-warning';
      case 'danger':
        return 'bg-gradient-to-br from-danger to-danger';
      case 'muted':
        return 'bg-gradient-to-br from-muted to-muted';
      case 'info':
      default:
        return 'bg-gradient-to-br from-primary to-primary';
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
          className={`h-1.5 w-full ${color === 'success' ? 'bg-success/10 ' : 
                   color === 'warning' ? 'bg-warning/10 ' : 
                   color === 'danger' ? 'bg-danger/10 ' : 
                   'bg-primary/10 '}`}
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
