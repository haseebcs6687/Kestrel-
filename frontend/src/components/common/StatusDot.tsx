import { cn } from "@/lib/utils";

export type StatusTone = "healthy" | "warning" | "error" | "inactive";

interface StatusDotProps {
  status: StatusTone;
  label: string;
  className?: string;
}

const dotColorClass: Record<StatusTone, string> = {
  healthy: "bg-success",
  warning: "bg-warning",
  error: "bg-danger",
  inactive: "bg-muted-foreground",
};

export function StatusDot({ status, label, className }: StatusDotProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 text-xs font-medium text-foreground",
        className,
      )}
    >
      <span
        className={cn("size-2 shrink-0 rounded-full", dotColorClass[status])}
        aria-hidden="true"
      />
      <span>{label}</span>
    </span>
  );
}
