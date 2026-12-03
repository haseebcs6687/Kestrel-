import { cn } from "@/lib/utils";

export interface ProgressBarItem {
  id: string;
  label: string;
  formattedValue: string;
  percentage: number;
  tone?: "primary" | "success" | "warning" | "danger";
}

interface ProgressBarListProps {
  items: ProgressBarItem[];
}

const fillToneClass: Record<NonNullable<ProgressBarItem["tone"]>, string> = {
  primary: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
};

export function ProgressBarList({ items }: ProgressBarListProps) {
  return (
    <ul className="space-y-4">
      {items.map((item) => {
        const clamped = Math.max(0, Math.min(100, item.percentage));
        const tone = item.tone ?? "primary";
        return (
          <li key={item.id} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span className="font-medium text-heading">{item.label}</span>
              <span className="tabular-nums text-muted-foreground">{item.formattedValue}</span>
            </div>
            <div
              role="progressbar"
              aria-label={item.label}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(clamped)}
              className="h-2 w-full overflow-hidden rounded-full bg-muted"
            >
              <div
                className={cn(
                  "h-full rounded-full transition-[width] duration-200",
                  fillToneClass[tone],
                )}
                style={{ width: `${clamped}%` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
