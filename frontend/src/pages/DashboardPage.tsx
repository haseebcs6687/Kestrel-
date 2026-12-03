import { Activity } from "lucide-react";
import { useOptionalAuth } from "@/app/auth";
import { useDocumentTitle } from "@/app/useDocumentTitle";
import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader } from "@/components/layout/PageHeader";

export function DashboardPage() {
  useDocumentTitle("Dashboard · Kestrel");
  const auth = useOptionalAuth();
  const user = auth?.user ?? null;
  const workspace = auth?.workspace ?? null;

  const description =
    user && workspace
      ? `Welcome, ${user.email} — ${workspace.name}`
      : user
        ? `Welcome, ${user.email}`
        : undefined;

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description={description}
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
