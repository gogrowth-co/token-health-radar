
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import ThemeToggle from "./ThemeToggle";
import { Search, Shield } from "lucide-react";
import { AuthButton } from "./auth/AuthButton";
import MobileNav from "./MobileNav";

export default function Navbar() {
  return (
    <header className="sticky top-0 z-40 w-full border-b border-border/60 bg-background/70 backdrop-blur-xl">
      <div className="container flex h-16 items-center justify-between px-4 md:px-6">
        <div className="flex items-center gap-4 sm:gap-6">
          <Link to="/" className="flex min-h-[44px] items-center space-x-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary shadow-[0_0_24px_hsl(var(--primary)/0.6)]">
              <Search className="h-4 w-4 text-white" />
            </div>
            <span className="text-base font-semibold tracking-tight">
              <span className="hidden sm:inline">TokenHealthScan</span>
              <span className="sm:hidden">THS</span>
            </span>
          </Link>
          
          {/* Desktop navigation */}
          <nav className="hidden lg:flex gap-4 xl:gap-6">
            <Link to="/" className="flex min-h-[44px] items-center text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
              Home
            </Link>
            <Link to="/copilot" className="flex min-h-[44px] items-center text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
              Copilot
            </Link>
            <Link to="/ai-agents" className="flex min-h-[44px] items-center text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
              AI Agents
            </Link>
            <Link to="/agent-scan" className="flex min-h-[44px] items-center gap-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
              <Shield className="h-4 w-4" /> Agent Scan
            </Link>
            <Link to="/token" className="flex min-h-[44px] items-center text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
              Token Reports
            </Link>
            <Link to="/publications" className="flex min-h-[44px] items-center text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
              Publications
            </Link>
            <Link to="/pricing" className="flex min-h-[44px] items-center text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
              Pricing
            </Link>
          </nav>
        </div>
        
        <div className="flex items-center gap-1 sm:gap-2">
          <ThemeToggle />
          {/* Desktop scan CTA */}
          <Button asChild size="sm" className="hidden lg:inline-flex">
            <Link to="/">Scan Your Token →</Link>
          </Button>
          {/* Desktop auth button */}
          <div className="hidden lg:block">
            <AuthButton />
          </div>
          {/* Mobile navigation */}
          <MobileNav />
        </div>
      </div>
    </header>
  );
}
