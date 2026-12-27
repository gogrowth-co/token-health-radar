// "A few wallets own most of this token": shown on every scan result, also when Tokenomics is not scored
// (AWARE, 2026-12-27: 10 wallets held 71% and the page said nothing, because the circulating-supply sources disagreed).
export interface HolderWarning {
  tone: "warning" | "notice";
  title: string;
  detail: string;
}

// Same line as the lowest top-10 band in scanner/scoring.ts. At 50% it would fire on most large tokens (USDT, UNI, CRV).
export const TOP10_WARNING_PCT = 70;

// 99.9% must not read as "100%"
const pct = (v: number): string => (v >= 99.5 ? "over 99%" : `${v.toFixed(0)}%`);

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * @param raw   share of the 10 largest wallets, whoever they are
 * @param known the same share leaving out wallets identified as exchanges, pools, locks or project wallets; null when no
 *              wallet could be identified
 */
export function holderWarning(raw: unknown, known: unknown): HolderWarning | null {
  const adjusted = num(known);
  const all = num(raw);
  if (adjusted !== null) {
    if (adjusted < TOP10_WARNING_PCT) return null;
    return {
      tone: "warning",
      title: `10 wallets hold ${pct(adjusted)} of this token`,
      detail: "If a few of them sell, the price can fall fast. Exchange, pool and locked wallets are left out where we could identify them.",
    };
  }
  if (all === null || all < TOP10_WARNING_PCT) return null;
  return {
    tone: "notice",
    title: `The 10 largest wallets hold ${pct(all)} of this token`,
    detail: "Some of them may be exchanges, pools or locked contracts, which we could not identify. Check who they are before you buy.",
  };
}
