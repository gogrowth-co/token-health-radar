import { AlertTriangle, Info } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { SCOPE_LINE, hasDanger, isLabelled, limitSources, limitSummary, networkNote, noOverallText, type V3Score } from "../../supabase/functions/_shared/scoreText";

/**
 * What holds the overall score down, right under it (scoring 3.x). One message, three cases: a stablecoin or wrapped token gets its
 * label, a token without enough data says what is missing and still lists the dangers we found, a scored token names its limits.
 */
export default function ScoreFindings({ scoring }: { scoring: V3Score }) {
  const labelled = isLabelled(scoring);
  const found = limitSummary(scoring);
  const noOverall = typeof scoring.overall !== "number";

  if (labelled || noOverall || found) {
    const danger = hasDanger(scoring);
    return (
      <Alert className={danger ? "border-red-500/50 bg-red-50 dark:bg-red-950/30" : "border-border bg-muted/40"} data-score-findings={labelled ? "label" : noOverall ? "no-overall" : "limit"}>
        {danger ? <AlertTriangle className="h-4 w-4 !text-red-600 dark:!text-red-400" /> : <Info className="h-4 w-4" />}
        <AlertTitle className="leading-snug">
          {labelled ? scoring.token_class!.label : noOverall ? "Not enough data" : found!.headline}
        </AlertTitle>
        <AlertDescription className="space-y-2">
          {noOverall && <p>{noOverallText(scoring)}</p>}
          {noOverall && found && (
            <div>
              <p className="font-medium">What we did find:</p>
              <ul className="list-disc pl-5">{[found.headline, ...found.others].map((t) => <li key={t}>{t}</li>)}</ul>
            </div>
          )}
          {!noOverall && !!found?.others.length && (
            <div>
              <p className="font-medium">Also found:</p>
              <ul className="list-disc pl-5">{found.others.map((t) => <li key={t}>{t}</li>)}</ul>
            </div>
          )}
          {!noOverall && found?.held && <p>The five scores alone would average {scoring.average}. This finding sets the maximum.</p>}
          {limitSources(scoring).length > 0 && (
            <p data-score-sources>
              {limitSources(scoring).length > 1 ? "Sources: " : "Source: "}
              {limitSources(scoring).map((x, i) => (
                <span key={x.url}>{i > 0 ? ", " : ""}<a href={x.url} target="_blank" rel="noopener noreferrer nofollow" className="underline">{x.site}</a></span>
              ))}
            </p>
          )}
          {networkNote(scoring) && <p>{networkNote(scoring)}</p>}
          {!labelled && <p className="text-muted-foreground">{SCOPE_LINE}</p>}
        </AlertDescription>
      </Alert>
    );
  }
  return <p className="text-center text-sm text-muted-foreground">{networkNote(scoring) ? `${networkNote(scoring)} ` : ""}{SCOPE_LINE}</p>;
}
