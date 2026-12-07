import { useState } from "react";
import { CheckCircle2, DollarSign, Plus, RefreshCw } from "lucide-react";
import { useOptionalAuth } from "@/app/auth";
import { useDocumentTitle } from "@/app/useDocumentTitle";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { SimpleTable, type TableColumn } from "@/components/common/SimpleTable";
import { Skeleton } from "@/components/common/Skeleton";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getSafeDashboardErrorMessage } from "@/features/dashboard/errors";
import { BackfillDialog } from "@/features/pricing/BackfillDialog";
import { CreatePriceDialog } from "@/features/pricing/CreatePriceDialog";
import { useBackfillPrices, useCreatePrice, usePrices, useUnpricedModels } from "@/lib/api/pricing";
import { formatInteger, formatPricePer1M, formatUtcDateTime } from "@/lib/format";
import type {
  BackfillResponse,
  CreatePriceRequest,
  PriceRead,
  UnpricedModelRead,
} from "@/lib/types";
import { extractSafeHttpHostname } from "@/lib/validation/setupForms";

const PRICES_PAGE_LIMIT = 100;

export function PricingPage() {
  useDocumentTitle("Pricing · Kestrel");
  const auth = useOptionalAuth();
  const isAdmin = auth?.user?.role === "admin";

  const pricesQuery = usePrices({ limit: PRICES_PAGE_LIMIT });
  const unpricedQuery = useUnpricedModels(90);
  const createPriceMutation = useCreatePrice();
  const backfillMutation = useBackfillPrices();

  const [priceDialogOpen, setPriceDialogOpen] = useState(false);
  const [prefillProvider, setPrefillProvider] = useState("");
  const [prefillModel, setPrefillModel] = useState("");
  const [backfillOpen, setBackfillOpen] = useState(false);
  const [backfillError, setBackfillError] = useState<string | null>(null);
  const [backfillResult, setBackfillResult] = useState<BackfillResponse | null>(null);

  function openAddPrice(provider = "", model = "") {
    setPrefillProvider(provider);
    setPrefillModel(model);
    setPriceDialogOpen(true);
  }

  async function handleCreatePrice(payload: CreatePriceRequest) {
    await createPriceMutation.mutateAsync(payload);
    setPriceDialogOpen(false);
  }

  async function handleConfirmBackfill() {
    setBackfillError(null);
    try {
      const result = await backfillMutation.mutateAsync({});
      setBackfillResult(result);
      setBackfillOpen(false);
    } catch (err) {
      setBackfillError(getSafeDashboardErrorMessage(err));
    }
  }

  const priceColumns: Array<TableColumn<PriceRead>> = [
    {
      key: "provider",
      header: "Provider",
      cell: (row) => (
        <span className="font-medium text-heading break-words [overflow-wrap:anywhere]">
          {row.provider}
        </span>
      ),
    },
    {
      key: "model",
      header: "Model",
      cell: (row) => <span className="break-words [overflow-wrap:anywhere]">{row.model}</span>,
    },
    {
      key: "input_rate",
      header: "Input / 1M",
      align: "right",
      cell: (row) => (
        <span className="whitespace-nowrap">{formatPricePer1M(row.input_per_1m_usd)}</span>
      ),
    },
    {
      key: "output_rate",
      header: "Output / 1M",
      align: "right",
      cell: (row) => (
        <span className="whitespace-nowrap">{formatPricePer1M(row.output_per_1m_usd)}</span>
      ),
    },
    {
      key: "effective_from",
      header: "Effective from",
      cell: (row) => <span className="whitespace-nowrap">{row.effective_from}</span>,
    },
    {
      key: "source",
      header: "Source",
      cell: (row) => {
        const hostname = extractSafeHttpHostname(row.source_url);
        if (hostname) {
          return (
            <a
              href={row.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline underline-offset-2 hover:opacity-80"
            >
              {hostname}
            </a>
          );
        }
        return (
          <span className="text-muted-foreground break-words [overflow-wrap:anywhere]">
            {row.source_url}
          </span>
        );
      },
    },
  ];

  const baseUnpricedColumns: Array<TableColumn<UnpricedModelRead>> = [
    {
      key: "provider",
      header: "Provider",
      cell: (row) => (
        <span className="font-medium text-heading break-words [overflow-wrap:anywhere]">
          {row.provider}
        </span>
      ),
    },
    {
      key: "model",
      header: "Model",
      cell: (row) => <span className="break-words [overflow-wrap:anywhere]">{row.model}</span>,
    },
    {
      key: "events",
      header: "Events",
      align: "right",
      cell: (row) => <span className="whitespace-nowrap">{formatInteger(row.event_count)}</span>,
    },
    {
      key: "first_seen",
      header: "First seen (UTC)",
      cell: (row) => (
        <span className="whitespace-nowrap">{formatUtcDateTime(row.first_seen_at)}</span>
      ),
    },
    {
      key: "last_seen",
      header: "Last seen (UTC)",
      cell: (row) => (
        <span className="whitespace-nowrap">{formatUtcDateTime(row.last_seen_at)}</span>
      ),
    },
  ];

  const unpricedColumns: Array<TableColumn<UnpricedModelRead>> = isAdmin
    ? [
        ...baseUnpricedColumns,
        {
          key: "action",
          header: "Action",
          align: "right",
          cell: (row) => (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => openAddPrice(row.provider, row.model)}
            >
              Add price
            </Button>
          ),
        },
      ]
    : baseUnpricedColumns;

  const prices = pricesQuery.data ?? [];
  const pricesEmpty = !pricesQuery.isPending && !pricesQuery.error && prices.length === 0;
  const unpriced = unpricedQuery.data ?? [];
  const unpricedEmpty = !unpricedQuery.isPending && !unpricedQuery.error && unpriced.length === 0;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: "Home", to: "/dashboard" }, { label: "Pricing" }]}
        title="Pricing"
        description="View workspace model list rates (USD per 1M tokens) and backfill unpriced telemetry"
        actions={
          isAdmin ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setBackfillError(null);
                  setBackfillOpen(true);
                }}
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                <span>Backfill costs</span>
              </Button>
              <Button type="button" variant="primary" size="sm" onClick={() => openAddPrice()}>
                <Plus className="size-4" aria-hidden="true" />
                <span>Add price</span>
              </Button>
            </div>
          ) : undefined
        }
      />

      {backfillResult && (
        <div
          role="status"
          aria-live="polite"
          data-testid="backfill-result-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-success-bg px-4 py-2.5 text-sm text-success-fg"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
            <span>
              Backfill complete: {formatInteger(backfillResult.updated)} updated,{" "}
              {formatInteger(backfillResult.skipped)} skipped.
              {backfillResult.more_available
                ? " More unpriced events remain — run Backfill costs again to continue."
                : ""}
            </span>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={() => setBackfillResult(null)}>
            Dismiss
          </Button>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Model prices</CardTitle>
          <CardDescription>
            Rates match exact (provider, model) pairs effective on the event UTC date
          </CardDescription>
        </CardHeader>
        <CardContent>
          {pricesQuery.isPending && (
            <div className="space-y-3" aria-busy="true" data-testid="prices-skeleton">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          )}

          {!pricesQuery.isPending && Boolean(pricesQuery.error) && (
            <ErrorState
              message={getSafeDashboardErrorMessage(pricesQuery.error)}
              onRetry={() => void pricesQuery.refetch()}
            />
          )}

          {pricesEmpty && (
            <EmptyState
              icon={DollarSign}
              headingAs="h3"
              title="No model prices configured"
              description={
                isAdmin
                  ? "Add a pricing rule to compute list-price cost estimates for incoming events."
                  : "Ask a workspace administrator to add model pricing rules."
              }
              action={
                isAdmin ? (
                  <Button type="button" variant="primary" size="sm" onClick={() => openAddPrice()}>
                    Add price
                  </Button>
                ) : undefined
              }
            />
          )}

          {!pricesQuery.isPending && !pricesQuery.error && !pricesEmpty && (
            <>
              <SimpleTable
                caption="Model prices"
                columns={priceColumns}
                rows={prices}
                rowKey={(row) => row.id}
              />
              {prices.length >= PRICES_PAGE_LIMIT && (
                <p className="mt-3 text-xs text-muted-foreground">Showing the first 100 prices.</p>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Unpriced models</CardTitle>
          <CardDescription>
            Models seen in the last 90 days with no matching list price snapshot
          </CardDescription>
        </CardHeader>
        <CardContent>
          {unpricedQuery.isPending && (
            <div className="space-y-3" aria-busy="true" data-testid="unpriced-skeleton">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          )}

          {!unpricedQuery.isPending && Boolean(unpricedQuery.error) && (
            <ErrorState
              message={getSafeDashboardErrorMessage(unpricedQuery.error)}
              onRetry={() => void unpricedQuery.refetch()}
            />
          )}

          {unpricedEmpty && (
            <EmptyState
              headingAs="h3"
              title="No unpriced models"
              description="All telemetry from the last 90 days has matching pricing coverage."
            />
          )}

          {!unpricedQuery.isPending && !unpricedQuery.error && !unpricedEmpty && (
            <SimpleTable
              caption="Unpriced models"
              columns={unpricedColumns}
              rows={unpriced}
              rowKey={(row) => `${row.provider}:${row.model}`}
            />
          )}
        </CardContent>
      </Card>

      {isAdmin && (
        <>
          <CreatePriceDialog
            open={priceDialogOpen}
            initialProvider={prefillProvider}
            initialModel={prefillModel}
            submitting={createPriceMutation.isPending}
            onOpenChange={setPriceDialogOpen}
            onSubmit={handleCreatePrice}
          />
          <BackfillDialog
            open={backfillOpen}
            running={backfillMutation.isPending}
            errorMessage={backfillError}
            onCancel={() => {
              setBackfillError(null);
              setBackfillOpen(false);
            }}
            onConfirm={handleConfirmBackfill}
          />
        </>
      )}
    </div>
  );
}
