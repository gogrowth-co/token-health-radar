// One place for what a score looks like: the band word and the tone that lights the screen.
// Thresholds and words are the ones the product already used (70 and 40; Excellent, Good, Needs Improvement).
export type ScoreTone = "healthy" | "risk" | "critical" | "none";

export function scoreTone(score: number | null | undefined): ScoreTone {
  if (typeof score !== "number" || Number.isNaN(score)) return "none";
  if (score >= 70) return "healthy";
  if (score >= 40) return "risk";
  return "critical";
}

export function scoreBand(score: number | null | undefined): string {
  const tone = scoreTone(score);
  if (tone === "healthy") return "Excellent";
  if (tone === "risk") return "Good";
  if (tone === "critical") return "Needs Improvement";
  return "Not scored";
}

export const toneClass = (tone: ScoreTone | "brand") => `tone-${tone}`;
