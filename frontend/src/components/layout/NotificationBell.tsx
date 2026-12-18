import { Bell } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { useAlertSummary } from "@/lib/api/alerts";

export function NotificationBell() {
  const summaryQuery = useAlertSummary(true);
  const unackCount = summaryQuery.data?.unacknowledged_firing_count ?? 0;

  const ariaLabel =
    unackCount > 0
      ? `Alerts (${unackCount} unacknowledged firing)`
      : "Alerts (no unacknowledged firing alerts)";

  return (
    <Button asChild variant="ghost" size="icon" className="relative" aria-label={ariaLabel}>
      <Link to="/alerts" data-testid="notification-bell-link">
        <Bell className="size-4" aria-hidden="true" />
        {unackCount > 0 && (
          <span
            data-testid="notification-bell-badge"
            className="absolute -top-1 -right-1 inline-flex min-w-4 items-center justify-center rounded-full bg-danger-bg px-1 text-[10px] font-semibold leading-4 text-danger-fg"
          >
            {unackCount > 99 ? "99+" : String(unackCount)}
          </span>
        )}
      </Link>
    </Button>
  );
}
