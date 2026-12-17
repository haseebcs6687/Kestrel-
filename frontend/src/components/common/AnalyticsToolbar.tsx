import { RefreshCw } from "lucide-react";
import { RangeTabs, type RangeOption } from "@/components/common/RangeTabs";
import { Button } from "@/components/ui/button";
import { formatUtcTime } from "@/lib/format";

interface RefreshMetaControlsProps {
  latestUpdatedAt: number;
  isFetching: boolean;
  liveAnnouncement: string;
  onRefresh: () => void;
}

export function RefreshMetaControls({
  latestUpdatedAt,
  isFetching,
  liveAnnouncement,
  onRefresh,
}: RefreshMetaControlsProps) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-xs text-muted-foreground tabular-nums">
        {latestUpdatedAt > 0
          ? `Last updated ${formatUtcTime(latestUpdatedAt)}`
          : "Loading UTC metrics..."}
      </span>
      <Button type="button" variant="secondary" size="sm" onClick={onRefresh} disabled={isFetching}>
        <RefreshCw
          className={isFetching ? "size-3.5 animate-spin" : "size-3.5"}
          aria-hidden="true"
        />
        <span>Refresh</span>
      </Button>
      <div role="status" aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>
    </div>
  );
}

interface AnalyticsRangeToolbarProps {
  range: RangeOption;
  onRangeChange: (next: RangeOption) => void;
  latestUpdatedAt: number;
  isFetching: boolean;
  liveAnnouncement: string;
  onRefresh: () => void;
}

export function AnalyticsRangeToolbar({
  range,
  onRangeChange,
  latestUpdatedAt,
  isFetching,
  liveAnnouncement,
  onRefresh,
}: AnalyticsRangeToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <RangeTabs value={range} onChange={onRangeChange} />
      <RefreshMetaControls
        latestUpdatedAt={latestUpdatedAt}
        isFetching={isFetching}
        liveAnnouncement={liveAnnouncement}
        onRefresh={onRefresh}
      />
    </div>
  );
}

export function DemoWorkspaceBanner({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <div
      role="status"
      className="rounded-md border border-border bg-info-bg px-4 py-2.5 text-sm font-medium text-info-fg"
    >
      Sample data — this is a demo workspace
    </div>
  );
}
