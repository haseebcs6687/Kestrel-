import { Suspense, lazy, type ReactNode } from "react";
import {
  DeltaBadge,
  type DeltaDirection,
  type DeltaPolarity,
} from "@/components/common/DeltaBadge";
import { Skeleton } from "@/components/common/Skeleton";
import { Card, CardContent } from "@/components/ui/card";

const LazySparkline = lazy(() =>
  import("@/components/charts/Sparkline").then((m) => ({ default: m.Sparkline })),
);

interface StatCardProps {
  label: string;
  value: string;
  valueTitle?: string;
  unit?: string;
  badge?: ReactNode;
  delta?: {
    value: string;
    direction: DeltaDirection;
    polarity: DeltaPolarity;
  };
  deltaExtra?: ReactNode;
  subText?: ReactNode;
  footnote?: ReactNode;
  sparkline?: {
    data: number[];
    ariaLabel: string;
    tone?: "primary" | "success" | "danger";
  };
  loading?: boolean;
}

export function StatCard({
  label,
  value,
  valueTitle,
  unit,
  badge,
  delta,
  deltaExtra,
  subText,
  footnote,
  sparkline,
  loading = false,
}: StatCardProps) {
  return (
    <Card className="h-full">
      <CardContent className="flex h-full flex-col pt-5">
        {loading ? (
          <div className="space-y-3" data-testid="stat-card-skeleton" aria-busy="true">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-7 w-24" />
            <Skeleton className="h-11 w-full" />
          </div>
        ) : (
          <div className="flex h-full flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                <p className="text-xs font-medium whitespace-normal break-words text-muted-foreground">
                  {label}
                </p>
                {badge}
              </div>
              <div className="shrink-0">
                {delta ? (
                  <DeltaBadge
                    value={delta.value}
                    direction={delta.direction}
                    polarity={delta.polarity}
                  />
                ) : (
                  deltaExtra
                )}
              </div>
            </div>

            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-semibold tabular-nums text-heading" title={valueTitle}>
                {value}
              </span>
              {unit && <span className="text-xs text-muted-foreground">{unit}</span>}
            </div>

            {subText && <div className="text-xs text-muted-foreground">{subText}</div>}

            {footnote && <div className="text-xs text-muted-foreground">{footnote}</div>}

            <div className="mt-auto h-11 w-full">
              {sparkline && (
                <Suspense fallback={<Skeleton className="h-11 w-full" />}>
                  <LazySparkline
                    data={sparkline.data}
                    ariaLabel={sparkline.ariaLabel}
                    tone={sparkline.tone}
                  />
                </Suspense>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
