import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  headingAs?: "h2" | "h3";
}

export function ErrorState({
  title = "Unable to load data",
  message,
  onRetry,
  headingAs = "h2",
}: ErrorStateProps) {
  const Heading = headingAs;
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-md border border-border bg-card px-6 py-8 text-center"
    >
      <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-danger-bg text-danger-fg">
        <AlertCircle className="size-5" aria-hidden="true" />
      </div>
      <Heading className="text-sm font-semibold text-heading">{title}</Heading>
      <p className="mt-1 max-w-md text-sm text-muted-foreground">{message}</p>
      {onRetry && (
        <Button type="button" variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}
