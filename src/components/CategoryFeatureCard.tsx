
import { LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type BadgeVariant = "gray" | "blue" | "green" | "red" | "orange" | "yellow";

export interface CategoryFeatureProps {
  icon: LucideIcon;
  title: string;
  description: string;
  badgeLabel: string;
  badgeVariant: BadgeVariant;
}

export default function CategoryFeatureCard({
  icon: Icon,
  title,
  description,
  badgeLabel,
  badgeVariant
}: CategoryFeatureProps) {
  // Badge styling based on variant
  const getBadgeStyles = (variant: BadgeVariant) => {
    const baseClasses = "text-xs font-medium px-2.5 py-0.5 rounded-full";
    
    const variantClasses = {
      gray: "bg-muted text-foreground  ",
      blue: "bg-primary/10 text-primary  ",
      green: "bg-success/10 text-success  ",
      red: "bg-danger/10 text-danger  ", 
      orange: "bg-warning/10 text-warning  ",
      yellow: "bg-warning/10 text-warning  "
    };
    
    return cn(baseClasses, variantClasses[variant]);
  };
  
  return (
    <div className="relative p-5 rounded-lg bg-card dark:bg-muted border border-border shadow-sm min-h-[140px] flex flex-col">
      <div className="flex items-center gap-2 mb-2">
        <Icon className="h-5 w-5 text-foreground " />
        <h3 className="font-semibold text-lg text-foreground ">
          {title}
        </h3>
      </div>
      
      <div className="text-sm text-muted-foreground mb-3">
        {description}
      </div>
      
      <div className="mt-auto">
        <span className={getBadgeStyles(badgeVariant)}>
          {badgeLabel}
        </span>
      </div>
    </div>
  );
}
