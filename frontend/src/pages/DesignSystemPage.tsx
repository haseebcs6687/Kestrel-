import { useMemo, useState, useSyncExternalStore } from "react";
import { ChartCard } from "@/components/charts/ChartCard";
import { DeltaBadge } from "@/components/common/DeltaBadge";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { ProgressBarList } from "@/components/common/ProgressBarList";
import { RangeTabs, type RangeOption } from "@/components/common/RangeTabs";
import { SimpleTable, type TableColumn } from "@/components/common/SimpleTable";
import { StatCard } from "@/components/common/StatCard";
import { StatusDot } from "@/components/common/StatusDot";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface SampleEndpointRow {
  id: string;
  provider: string;
  model: string;
  requests: string;
  p95Ms: string;
  status: "healthy" | "warning";
}

const SAMPLE_ROWS: SampleEndpointRow[] = [
  {
    id: "1",
    provider: "OpenAI",
    model: "gpt-4o-mini",
    requests: "18,420",
    p95Ms: "412 ms",
    status: "healthy",
  },
  {
    id: "2",
    provider: "Groq",
    model: "llama-3.1-8b-instant",
    requests: "9,105",
    p95Ms: "188 ms",
    status: "healthy",
  },
  {
    id: "3",
    provider: "Gemini",
    model: "gemini-2.5-flash",
    requests: "3,290",
    p95Ms: "790 ms",
    status: "warning",
  },
];

const TABLE_COLUMNS: Array<TableColumn<SampleEndpointRow>> = [
  { key: "provider", header: "Provider", cell: (r) => r.provider },
  { key: "model", header: "Model", cell: (r) => <code className="text-xs">{r.model}</code> },
  { key: "requests", header: "Requests", align: "right", cell: (r) => r.requests },
  { key: "p95", header: "p95 Latency", align: "right", cell: (r) => r.p95Ms },
  {
    key: "status",
    header: "Health",
    cell: (r) => (
      <StatusDot status={r.status} label={r.status === "healthy" ? "Nominal" : "Elevated"} />
    ),
  },
];

const SERIES_BY_RANGE: Record<
  RangeOption,
  { labels: string[]; success: number[]; errors: number[]; spend: number[] }
> = {
  "24h": {
    labels: ["00:00", "04:00", "08:00", "12:00", "16:00", "20:00"],
    success: [140, 120, 310, 480, 420, 390],
    errors: [2, 1, 4, 6, 3, 2],
    spend: [1.2, 0.9, 2.4, 3.8, 3.1, 2.9],
  },
  "7d": {
    labels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    success: [2100, 2450, 2320, 2890, 3120, 1840, 1950],
    errors: [18, 22, 14, 29, 21, 9, 11],
    spend: [14.2, 16.8, 15.9, 19.4, 21.0, 12.1, 13.0],
  },
  "30d": {
    labels: ["Wk 1", "Wk 2", "Wk 3", "Wk 4"],
    success: [11400, 13200, 14800, 16670],
    errors: [92, 84, 71, 64],
    spend: [78.4, 89.2, 95.1, 104.6],
  },
};

interface TokenSwatchMeta {
  token: string;
  label: string;
  swatchClass: string;
  lightRatio: string;
  darkRatio: string;
}

const TOKEN_SWATCHES: TokenSwatchMeta[] = [
  {
    token: "--primary",
    label: "Primary / Primary FG",
    swatchClass: "bg-primary text-primary-foreground",
    lightRatio: "6.13:1",
    darkRatio: "6.13:1",
  },
  {
    token: "--background / --foreground",
    label: "Body Surface / Text",
    swatchClass: "bg-background text-foreground border border-border",
    lightRatio: "12.44:1",
    darkRatio: "6.00:1",
  },
  {
    token: "--card / --muted-foreground",
    label: "Card / Muted Text",
    swatchClass: "bg-card text-muted-foreground border border-border",
    lightRatio: "6.05:1",
    darkRatio: "5.05:1",
  },
  {
    token: "--success-bg / --success-fg",
    label: "Success Soft Badge",
    swatchClass: "bg-success-bg text-success-fg",
    lightRatio: "5.28:1",
    darkRatio: "8.35:1",
  },
  {
    token: "--warning-bg / --warning-fg",
    label: "Warning Soft Badge",
    swatchClass: "bg-warning-bg text-warning-fg",
    lightRatio: "5.88:1",
    darkRatio: "8.97:1",
  },
  {
    token: "--danger-bg / --danger-fg",
    label: "Danger Soft Badge",
    swatchClass: "bg-danger-bg text-danger-fg",
    lightRatio: "5.75:1",
    darkRatio: "7.56:1",
  },
];

function subscribeHtmlClass(callback: () => void): () => void {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") {
    return () => {};
  }
  const observer = new MutationObserver(callback);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
  return () => observer.disconnect();
}

function getHtmlClassSnapshot(): string {
  return typeof document !== "undefined" ? document.documentElement.className : "";
}

export default function DesignSystemPage() {
  const htmlClass = useSyncExternalStore(subscribeHtmlClass, getHtmlClassSnapshot, () => "");
  const [range, setRange] = useState<RangeOption>("7d");
  const [retryCount, setRetryCount] = useState(0);

  const computedColors = useMemo(() => {
    void htmlClass;
    if (typeof window === "undefined") return {};
    const styles = window.getComputedStyle(document.documentElement);
    const next: Record<string, string> = {};
    for (const item of TOKEN_SWATCHES) {
      const firstVar = item.token.split(" / ")[0]?.trim() ?? item.token;
      next[item.token] = styles.getPropertyValue(firstVar).trim();
    }
    return next;
  }, [htmlClass]);

  const activeSeries = SERIES_BY_RANGE[range];

  return (
    <div className="space-y-8">
      <div
        role="region"
        aria-label="Design review notice"
        className="rounded-md border border-warning bg-warning-bg px-4 py-3 text-sm font-medium text-warning-fg"
      >
        Sample data — design review only (visible in development builds exclusively)
      </div>

      <PageHeader
        title="Design System"
        description="Kestrel component catalog, state patterns, chart conventions, and WCAG AA tokens."
        breadcrumbs={[{ label: "Home", to: "/dashboard" }, { label: "Design System" }]}
      />

      {/* KPI StatCards */}
      <section aria-label="KPI stat cards" className="space-y-3">
        <h2 className="text-base font-semibold text-heading">
          Stat Cards (Responsive 1 / 2 / 4 Cols)
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Total Workspace LLM Requests Across Production Apps"
            value="30,815"
            delta={{ value: "12.4%", direction: "up", polarity: "higher_is_better" }}
            sparkline={{
              data: activeSeries.success,
              ariaLabel: "Total requests sparkline",
              tone: "primary",
            }}
          />
          <StatCard
            label="Median End-to-End Inference Latency"
            value="342"
            unit="ms"
            delta={{ value: "14.2%", direction: "down", polarity: "lower_is_better" }}
            sparkline={{
              data: [440, 415, 390, 368, 355, 342],
              ariaLabel: "Latency trend sparkline",
              tone: "success",
            }}
          />
          <StatCard
            label="Estimated Monthly Provider Spend"
            value="$462.90"
            delta={{ value: "9.8%", direction: "up", polarity: "lower_is_better" }}
            sparkline={{
              data: activeSeries.spend,
              ariaLabel: "Monthly spend sparkline",
              tone: "danger",
            }}
          />
          <StatCard label="Failed Requests Loading Preview" value="0" loading />
        </div>
      </section>

      {/* Buttons, Badges, DeltaBadges, StatusDots */}
      <section aria-label="Buttons and badges" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Buttons &amp; Sizes</CardTitle>
            <CardDescription>
              Semantic action hierarchy with accessible focus rings.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary">Primary</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="destructive">Destructive</Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm">Small</Button>
              <Button size="md">Medium</Button>
              <Button size="lg">Large</Button>
              <Button disabled>Disabled</Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Badges, Status Dots &amp; Delta Polarity</CardTitle>
            <CardDescription>
              Lower-is-better drops show green; higher-is-better drops or cost spikes show red.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="default">Default</Badge>
              <Badge variant="neutral">Neutral</Badge>
              <Badge variant="success">Success</Badge>
              <Badge variant="info">Info</Badge>
              <Badge variant="warning">Warning</Badge>
              <Badge variant="danger">Danger</Badge>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <StatusDot status="healthy" label="Healthy" />
              <StatusDot status="warning" label="Degraded" />
              <StatusDot status="error" label="Unavailable" />
              <StatusDot status="inactive" label="Disabled" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <DeltaBadge value="14.2%" direction="down" polarity="lower_is_better" />
              <DeltaBadge value="9.8%" direction="up" polarity="lower_is_better" />
              <DeltaBadge value="12.4%" direction="up" polarity="higher_is_better" />
              <DeltaBadge value="5.1%" direction="down" polarity="higher_is_better" />
              <DeltaBadge value="0.0%" direction="flat" polarity="higher_is_better" />
            </div>
          </CardContent>
        </Card>
      </section>

      {/* Charts + RangeTabs */}
      <section aria-label="Charts" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-heading">Charts &amp; Range Tabs</h2>
          <RangeTabs value={range} onChange={setRange} />
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ChartCard
            title="Request Throughput by Outcome"
            description="Indigo primary traffic vs semantic error status"
            type="line"
            categories={activeSeries.labels}
            series={[
              { name: "Succeeded", values: activeSeries.success, role: "primary" },
              { name: "Errors", values: activeSeries.errors, role: "danger" },
            ]}
            xAxisLabel="Interval"
            yAxisLabel="Requests"
            ariaLabel={`Line chart of request throughput over ${range}`}
            range={range}
            onRangeChange={setRange}
          />
          <ChartCard
            title="Estimated Spend by Interval"
            description="Indigo family bar chart for cost trends"
            type="bar"
            categories={activeSeries.labels}
            series={[{ name: "USD", values: activeSeries.spend, role: "primary" }]}
            xAxisLabel="Interval"
            yAxisLabel="USD"
            ariaLabel={`Bar chart of estimated spend over ${range}`}
          />
        </div>
      </section>

      {/* Chart states + ProgressBarList */}
      <section
        aria-label="State patterns and breakdowns"
        className="grid grid-cols-1 gap-4 lg:grid-cols-2"
      >
        <Card>
          <CardHeader>
            <CardTitle>Token Consumption Share</CardTitle>
            <CardDescription>Horizontal proportion bars with accessible values.</CardDescription>
          </CardHeader>
          <CardContent>
            <ProgressBarList
              items={[
                {
                  id: "gpt4o",
                  label: "gpt-4o-mini",
                  formattedValue: "58%",
                  percentage: 58,
                  tone: "primary",
                },
                {
                  id: "llama",
                  label: "llama-3.1-8b-instant",
                  formattedValue: "29%",
                  percentage: 29,
                  tone: "success",
                },
                {
                  id: "gemini",
                  label: "gemini-2.5-flash",
                  formattedValue: "13%",
                  percentage: 13,
                  tone: "warning",
                },
              ]}
            />
          </CardContent>
        </Card>

        <div className="space-y-4">
          <EmptyState
            title="Empty chart / list state"
            description="Displayed cleanly when zero matching records exist."
          />
          <ErrorState
            message={`Sample recoverable API error state (retries clicked: ${retryCount}).`}
            onRetry={() => setRetryCount((n) => n + 1)}
          />
        </div>
      </section>

      {/* SimpleTable */}
      <section aria-label="Sample data table" className="space-y-3">
        <h2 className="text-base font-semibold text-heading">SimpleTable</h2>
        <SimpleTable
          caption="Sample model endpoint latency summary"
          columns={TABLE_COLUMNS}
          rows={SAMPLE_ROWS}
          rowKey={(r) => r.id}
        />
      </section>

      {/* Token Swatches */}
      <section aria-label="Design tokens" className="space-y-3">
        <h2 className="text-base font-semibold text-heading">
          Token Swatches &amp; Verified Contrast Ratios
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {TOKEN_SWATCHES.map((item) => (
            <div key={item.token} className={`rounded-md p-4 ${item.swatchClass}`}>
              <p className="text-sm font-semibold">{item.label}</p>
              <p className="mt-1 text-xs opacity-90">
                <code>{item.token}</code> ({computedColors[item.token] || "var"})
              </p>
              <p className="mt-1 text-xs font-medium">
                Contrast — Light {item.lightRatio} | Dark {item.darkRatio}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
