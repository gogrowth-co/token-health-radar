import { AlertTriangle, Info } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { holderWarning } from "@/utils/holderWarning";

interface HolderWarningBannerProps {
  top10Pct: number | null;
  top10ExcludingKnownPct: number | null;
}

export default function HolderWarningBanner({ top10Pct, top10ExcludingKnownPct }: HolderWarningBannerProps) {
  const w = holderWarning(top10Pct, top10ExcludingKnownPct);
  if (!w) return null;
  const strong = w.tone === "warning";
  return (
    <Alert className={`mt-8 ${strong ? "border-red-500/50 bg-red-50 dark:bg-red-950/30" : "border-amber-500/50 bg-amber-50 dark:bg-amber-950/30"}`}>
      {strong ? <AlertTriangle className="h-4 w-4 !text-red-600 dark:!text-red-400" /> : <Info className="h-4 w-4 !text-amber-600 dark:!text-amber-400" />}
      <AlertTitle>{w.title}</AlertTitle>
      <AlertDescription>{w.detail}</AlertDescription>
    </Alert>
  );
}
