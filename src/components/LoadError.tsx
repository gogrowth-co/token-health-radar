import { CloudOff, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

interface LoadErrorProps {
  /** Completes "We couldn't load ...": "the token reports", "this article". */
  what: string;
  onRetry: () => void;
  /** One more sentence, such as what this does not mean. */
  note?: string;
  as?: "h1" | "h2";
  children?: React.ReactNode;
}

/** The data did not arrive. Neutral on purpose: red means a risk of the token on this site, and this is not one. */
export default function LoadError({ what, onRetry, note, as: Heading = "h2", children }: LoadErrorProps) {
  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center px-4 py-12 text-center">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-muted">
        <CloudOff className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
      </div>
      <Heading className="text-xl font-semibold">We couldn't load {what}</Heading>
      <p className="mt-2 text-muted-foreground">
        The data didn't arrive. It may be your connection or a problem on our side.{note ? ` ${note}` : ""}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Button onClick={onRetry}>
          <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
          Try again
        </Button>
        {children}
      </div>
    </div>
  );
}
