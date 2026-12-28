
import { Lock, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";

interface BlurredCategoryOverlayProps {
  children: React.ReactNode;
  isBlurred: boolean;
}

export default function BlurredCategoryOverlay({ children, isBlurred }: BlurredCategoryOverlayProps) {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();

  if (!isBlurred) {
    return <>{children}</>;
  }

  return (
    <div className="relative max-h-80 overflow-hidden rounded-lg">
      <div className="filter blur-sm pointer-events-none">
        {children}
      </div>
      <div className="absolute inset-0 bg-gradient-to-b from-background/60 via-background/80 to-background/90 flex items-center justify-center">
        <div className="text-center space-y-4 p-6">
          <div className="flex flex-col items-center justify-center gap-2 text-base font-semibold text-foreground sm:flex-row">
            {!isAuthenticated ? (
              <><Lock className="h-5 w-5" /> Sign up or log in to view full results</>
            ) : (
              <><Zap className="h-5 w-5" /> Upgrade to Pro for detailed analysis</>
            )}
          </div>
          <Button 
            onClick={() => navigate(isAuthenticated ? '/pricing' : '/auth')}
            className="bg-primary hover:bg-primary/90"
          >
            {isAuthenticated ? 'Upgrade to Pro' : 'Create Free Account'}
          </Button>
        </div>
      </div>
    </div>
  );
}
