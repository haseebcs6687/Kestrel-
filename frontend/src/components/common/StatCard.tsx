import { Sparkline } from "@/components/charts/Sparkline";
import {
  DeltaBadge,
  type DeltaDirection,
  type DeltaPolarity,
} from "@/components/common/DeltaBadge";
import { Skeleton } from "@/components/common/Skeleton";
import { Card, CardContent } from "@/components/ui/card";

interface StatCardProps {
  label: string;
  value: string;
  unit?: string;
  delta?: {
    value: string;
    direction: DeltaDirection;
    polarity: DeltaPolarity;
  };
  sparkline?: {
    data: number[];
    ariaLabel: string;
    tone?: "primary" | "success" | "danger";
  };
  loading?: boolean;
}

export function StatCard({ label, value, unit, delta, sparkline, loading = false }: StatCardProps) {
  return (
    <Card>
      <CardContent className="pt-5">
        {loading ? (
          <div className="space-y-3" data-testid="stat-card-skeleton">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-7 w-24" />
            <Skeleton className="h-11 w-full" />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-medium whitespace-normal break-words text-muted-foreground">
                {label}
              </p>
              {delta && (
                <DeltaBadge
                  value={delta.value}
                  direction={delta.direction}
                  polarity={delta.polarity}
                />
              )}
            </div>

            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-semibold tabular-nums text-heading">{value}</span>
              {unit && <span className="text-xs text-muted-foreground">{unit}</span>}
            </div>

            {sparkline && (
              <Sparkline
                data={sparkline.data}
                ariaLabel={sparkline.ariaLabel}
                tone={sparkline.tone}
              />
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
