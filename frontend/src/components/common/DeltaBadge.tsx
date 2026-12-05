import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export type DeltaDirection = "up" | "down" | "flat";
export type DeltaPolarity = "higher_is_better" | "lower_is_better" | "neutral";
export type DeltaTone = "good" | "bad" | "neutral";

interface DeltaBadgeProps {
  value: string;
  direction: DeltaDirection;
  polarity: DeltaPolarity;
}

export function resolveDeltaTone(direction: DeltaDirection, polarity: DeltaPolarity): DeltaTone {
  if (polarity === "neutral" || direction === "flat") return "neutral";
  const isGood =
    (direction === "up" && polarity === "higher_is_better") ||
    (direction === "down" && polarity === "lower_is_better");
  return isGood ? "good" : "bad";
}

export function DeltaBadge({ value, direction, polarity }: DeltaBadgeProps) {
  const tone = resolveDeltaTone(direction, polarity);

  const badgeVariant = tone === "good" ? "success" : tone === "bad" ? "danger" : "neutral";
  const directionLabel = direction === "up" ? "Up" : direction === "down" ? "Down" : "Flat";
  const qualityLabel =
    polarity === "neutral"
      ? null
      : tone === "good"
        ? "improvement"
        : tone === "bad"
          ? "regression"
          : "no change";

  return (
    <Badge variant={badgeVariant} data-delta-tone={tone}>
      {direction === "up" && <ArrowUp className="size-3" aria-hidden="true" />}
      {direction === "down" && <ArrowDown className="size-3" aria-hidden="true" />}
      {direction === "flat" && <Minus className="size-3" aria-hidden="true" />}
      <span className="tabular-nums">{value}</span>
      <span className="sr-only">
        {qualityLabel
          ? `${directionLabel} ${value}, ${qualityLabel}`
          : `${directionLabel} ${value}`}
      </span>
    </Badge>
  );
}
