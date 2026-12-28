// How a score looks on a screen: its tone (the light and the colour) and its word.
// The words are not decided here. A 3.x scan takes them from supabase/functions/_shared/scoreText.ts, the one place every
// surface reads (page, PDF, API, MCP); a 2.x scan keeps the words the page always had. This file only maps them to a tone.
import { dimensionLevel, isLabelled, limitSummary, lowerFirst, noOverallText, noPublicCode, notScoredText, partialNotes, verdictText, type V3Score } from "../../supabase/functions/_shared/scoreText";

export type ScoreTone = "healthy" | "risk" | "critical" | "none";

// 2.x scans: the cut-offs and words the scan page had before 3.0 (70 and 40)
const LEGACY = [
  { min: 70, tone: "healthy", word: "Excellent" },
  { min: 40, tone: "risk", word: "Good" },
  { min: 0, tone: "critical", word: "Needs Improvement" },
] as const;

const isScore = (v: unknown): v is number => typeof v === "number" && !Number.isNaN(v);

export function scoreTone(score: number | null | undefined): ScoreTone {
  if (!isScore(score)) return "none";
  return (LEGACY.find((b) => score >= b.min) ?? LEGACY[LEGACY.length - 1]).tone;
}

export function scoreBand(score: number | null | undefined, empty = "Not scored"): string {
  if (!isScore(score)) return empty;
  return (LEGACY.find((b) => score >= b.min) ?? LEGACY[LEGACY.length - 1]).word;
}

export const toneClass = (tone: ScoreTone | "brand") => `tone-${tone}`;
/** For inline styles and SVG `style`: the colour of a tone in the current theme. */
export const toneColor = (tone: ScoreTone) => `hsl(var(--score-${tone}))`;

const LEVEL_TONE = { high: "healthy", medium: "risk", low: "critical", none: "none" } as const;

export interface AngleLook { tone: ScoreTone; word: string; finding?: string; notes: string[] }
/** One of the five angles. 3.x: the word follows the finding that holds the score down, and says what was missing. */
export function angleLook(key: string, score: number | null, scoring: V3Score | null | undefined): AngleLook {
  const d = scoring?.dimensions[key];
  if (!scoring || !d) return { tone: scoreTone(score), word: scoreBand(score), notes: [] };
  const { level, word } = dimensionLevel(key, d);
  return {
    tone: LEVEL_TONE[level],
    word,
    finding: d.limit?.text ?? (noPublicCode(d) ? "No public code found" : undefined),
    notes: d.score === null ? [notScoredText(d)] : partialNotes(d).map((t) => `Partial: ${lowerFirst(t)}`),
  };
}

/** A finding is a danger only when it holds the score down. A maximum of 100 (selling is costly here) is told, but it is not a verdict. */
const isDanger = (s: V3Score) => (s.limits ?? []).some((l) => l.max < 100);

export interface OverallLook {
  kind: "scored" | "labelled" | "no-data" | "none";
  tone: ScoreTone;
  /** the verdict word, or what stands in for the number when there is none */
  word: string;
  /** scored: the finding that holds the score down. no number: why there is none. */
  detail?: string;
  /** no number, but a danger was found: it is what makes the light red, so the hero says it */
  finding?: string;
}
const VERDICT_TONE: Record<string, ScoreTone> = { "Healthy": "healthy", "Moderate risk": "risk", "Elevated risk": "risk", "High risk": "critical" };
/** The overall score. 3.x: the same verdict word the API and the MCP tool give (verdictText), never a second rule here. */
export function overallLook(score: number | null | undefined, scoring: V3Score | null | undefined): OverallLook {
  if (!scoring) return isScore(score) ? { kind: "scored", tone: scoreTone(score), word: scoreBand(score) } : { kind: "none", tone: "none", word: "Not scored" };
  if (isLabelled(scoring)) {
    // a stablecoin or wrapped token has no scores, but a danger found on it ("cannot be sold", "issuer failed") must still show
    const danger = limitSummary(scoring)?.headline;
    return { kind: "labelled", tone: isDanger(scoring) ? "critical" : "none", word: scoring.token_class!.label, detail: scoring.token_class!.note, finding: danger };
  }
  if (!isScore(scoring.overall)) return { kind: "no-data", tone: isDanger(scoring) ? "critical" : "none", word: "Not enough data", detail: noOverallText(scoring), finding: limitSummary(scoring)?.headline };
  const word = verdictText(scoring).match(/(Healthy|Moderate risk|Elevated risk|High risk) token/)?.[1] ?? scoreBand(score);
  return { kind: "scored", tone: VERDICT_TONE[word] ?? scoreTone(score), word, detail: limitSummary(scoring)?.headline };
}

/** A token report knows its overall score and whether a finding limits it, not the whole result: the same 3.x verdict from those two. */
export function reportLook(score: number | null | undefined, limited: boolean): OverallLook {
  return overallLook(score, { scoring_version: "3", overall: isScore(score) ? score : null, limits: limited ? [{ code: "report", max: 0, text: "" }] : [], dimensions: {} });
}
