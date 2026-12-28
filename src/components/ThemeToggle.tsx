
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSyncExternalStore } from "react";

// The class on <html> is the one truth (index.html sets it before the first paint: dark first, light only when the visitor
// chose it). Every switch on the page reads it, so the one in the header and the one in the phone menu never disagree.
const isDark = () => document.documentElement.classList.contains("dark");
const subscribe = (onChange: () => void) => {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
};

export default function ThemeToggle() {
  const dark = useSyncExternalStore(subscribe, isDark, () => true);

  const toggleTheme = () => {
    const next = isDark() ? "light" : "dark";
    document.documentElement.classList.toggle("dark", next === "dark");
    try {
      localStorage.setItem("theme", next);
    } catch {
      // private mode: the choice lasts for this visit
    }
  };

  return (
    <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label="Toggle theme">
      {dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
    </Button>
  );
}
