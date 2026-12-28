
import { useEffect, useState } from "react";
import { Menu } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import ThemeToggle from "./ThemeToggle";
import { AuthButton } from "./auth/AuthButton";

const LINKS = [
  ["/", "Home"],
  ["/copilot", "Copilot"],
  ["/ai-agents", "AI Agents"],
  ["/agent-scan", "Agent Scan"],
  ["/token", "Token Reports"],
  ["/publications", "Publications"],
  ["/pricing", "Pricing"],
] as const;

/** The menu below 1280 px. A dialog: focus moves in and comes back, Escape closes it, the page behind stands still. */
export default function MobileNav() {
  const [isOpen, setIsOpen] = useState(false);

  // the full menu takes over from 1280 px
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 1280px)");
    const close = () => wide.matches && setIsOpen(false);
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);

  return (
    <Sheet open={isOpen} onOpenChange={setIsOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="xl:hidden" aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </Button>
      </SheetTrigger>
      <SheetContent
        aria-describedby={undefined}
        // focus starts on the panel itself, so a tap does not light up the close button; the next Tab goes to the first control
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus();
        }}
        className="outline-none focus-visible:outline-none flex w-64 flex-col gap-0 p-0"
        // any link closes the menu, the sign up button included
        onClick={(e) => (e.target as HTMLElement).closest("a") && setIsOpen(false)}
      >
        <SheetTitle className="flex min-h-[56px] shrink-0 items-center border-b px-7 text-base">Menu</SheetTitle>
        {/* only the links scroll: the title and the close button stay in sight on a phone held sideways */}
        <nav className="flex min-h-0 flex-1 flex-col space-y-1 overflow-y-auto overscroll-contain p-4 [&>*]:shrink-0">
          {LINKS.map(([to, label]) => (
            <Link key={to} to={to} className="flex min-h-[44px] items-center rounded px-3 py-3 text-base font-medium hover:bg-accent">
              {label}
            </Link>
          ))}
          <div className="flex items-center justify-between px-3 sm:hidden">
            <span className="text-base font-medium">Light or dark</span>
            <ThemeToggle />
          </div>
          <div className="border-t px-3 pt-4">
            <AuthButton showLogin />
          </div>
        </nav>
      </SheetContent>
    </Sheet>
  );
}
