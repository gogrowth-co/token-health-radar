// One place for what a score looks like on every page: where the bands start, the word, and the tone that lights the screen.
// Before 2026-12-27 the scan result cut at 70 and 40 (Excellent, Good, Needs Improvement), the token report at 80 and 60
// (Excellent, Moderate, High Risk) and the AI agent tokens list at 75 and 50, so one token could read "Excellent" on one page
// and "Moderate" on the next. Every token score now reads the same everywhere. The stricter pair is used; change BANDS to move it.
export type ScoreTone = "healthy" | "risk" | "critical" | "none";

export const BANDS = [
  { min: 80, tone: "healthy", word: "Excellent" },
  { min: 60, tone: "risk", word: "Moderate" },
  { min: 0, tone: "critical", word: "High Risk" },
] as const;

const isScore = (v: unknown): v is number => typeof v === "number" && !Number.isNaN(v);

export function scoreTone(score: number | null | undefined): ScoreTone {
  if (!isScore(score)) return "none";
  return (BANDS.find((b) => score >= b.min) ?? BANDS[BANDS.length - 1]).tone;
}

export function scoreBand(score: number | null | undefined, empty = "Not scored"): string {
  if (!isScore(score)) return empty;
  return (BANDS.find((b) => score >= b.min) ?? BANDS[BANDS.length - 1]).word;
}

export const toneClass = (tone: ScoreTone | "brand") => `tone-${tone}`;
/** For inline styles and SVG `style`: the colour of a score in the current theme. */
export const toneColor = (tone: ScoreTone) =>
  `hsl(var(--score-${tone === "healthy" ? "healthy" : tone === "risk" ? "risk" : tone === "critical" ? "critical" : "none"}))`;
