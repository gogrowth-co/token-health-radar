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
    <Alert className={`mt-8 ${strong ? "border-danger/50 bg-danger/10 " : "border-warning/50 bg-warning/10 "}`}>
      {strong ? <AlertTriangle className="h-4 w-4 !text-danger dark:!text-danger" /> : <Info className="h-4 w-4 !text-warning dark:!text-warning" />}
      <AlertTitle>{w.title}</AlertTitle>
      <AlertDescription>{w.detail}</AlertDescription>
    </Alert>
  );
}
