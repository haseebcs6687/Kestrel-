import { Activity } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader } from "@/components/layout/PageHeader";

export function DashboardPage() {
  return (
    <div>
      <PageHeader
        title="Dashboard"
        breadcrumbs={[{ label: "Home", to: "/dashboard" }, { label: "Dashboard" }]}
      />
      <EmptyState
        icon={Activity}
        title="No telemetry events yet"
        description="No data yet. Telemetry appears here once your apps send events."
      />
    </div>
  );
}
