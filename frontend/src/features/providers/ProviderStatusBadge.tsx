import { Badge } from "@/components/ui/badge";
import type { ProviderHealthStatus, ProviderType } from "@/lib/types";

const PROVIDER_TYPE_LABELS: Record<ProviderType, string> = {
  openai_compatible: "OpenAI-compatible",
  gemini: "Google Gemini",
  ollama: "Ollama",
};

const HEALTH_BADGE_MAP: Record<
  ProviderHealthStatus,
  { label: string; variant: "success" | "warning" | "danger" | "neutral" }
> = {
  healthy: { label: "Healthy", variant: "success" },
  degraded: { label: "Degraded", variant: "warning" },
  unhealthy: { label: "Unhealthy", variant: "danger" },
  unchecked: { label: "Unchecked", variant: "neutral" },
};

export function formatProviderTypeLabel(type: ProviderType): string {
  return PROVIDER_TYPE_LABELS[type];
}

export function ProviderStatusBadge({ status }: { status: ProviderHealthStatus }) {
  const entry = HEALTH_BADGE_MAP[status];
  return <Badge variant={entry.variant}>{entry.label}</Badge>;
}
