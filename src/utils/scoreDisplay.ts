// A score is a number or it is not there (2026-12-26). An empty score used to fall through every `score >= n` test and read
// "/100, High Risk" in red; the directory added it up as 0. Every screen that shows a score goes through these helpers.
export type MaybeScore = number | null | undefined;

export const isScore = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export const scoreLabel = (v: MaybeScore, empty = "Not measured"): string => (isScore(v) ? `${v}/100` : empty);

export const scoreBand = (v: MaybeScore): "good" | "medium" | "bad" | "none" =>
  !isScore(v) ? "none" : v >= 80 ? "good" : v >= 60 ? "medium" : "bad";

/** Why a category has no score, from the report's own sentence ("X is not scored in this scan (reason). ..."). */
export const notScoredReason = (section: unknown): string | null => {
  const text = typeof section === "string" ? section : (section as { summary?: string } | null)?.summary;
  const m = typeof text === "string" ? text.match(/is not scored in this scan \((.+?)\)\. /) : null;
  return m ? m[1] : null;
};
