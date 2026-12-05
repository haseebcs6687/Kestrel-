import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/app/theme";
import { DeltaBadge } from "@/components/common/DeltaBadge";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { RangeTabs } from "@/components/common/RangeTabs";
import { StatCard } from "@/components/common/StatCard";
import { NotFoundPage } from "@/pages/NotFoundPage";

describe("Core design system components", () => {
  it("renders DeltaBadge tones and screen-reader semantics accurately", () => {
    const { rerender } = render(
      <DeltaBadge value="14.2%" direction="down" polarity="lower_is_better" />,
    );
    expect(screen.getByText("14.2%").closest("[data-delta-tone]")).toHaveAttribute(
      "data-delta-tone",
      "good",
    );
    expect(screen.getByText("Down 14.2%, improvement")).toBeInTheDocument();

    rerender(<DeltaBadge value="5.1%" direction="down" polarity="higher_is_better" />);
    expect(screen.getByText("5.1%").closest("[data-delta-tone]")).toHaveAttribute(
      "data-delta-tone",
      "bad",
    );
    expect(screen.getByText("Down 5.1%, regression")).toBeInTheDocument();

    rerender(<DeltaBadge value="0.0%" direction="flat" polarity="higher_is_better" />);
    expect(screen.getByText("0.0%").closest("[data-delta-tone]")).toHaveAttribute(
      "data-delta-tone",
      "neutral",
    );
    expect(screen.getByText("Flat 0.0%, no change")).toBeInTheDocument();
  });

  it("renders StatCard label without truncation, loading skeleton, and sparkline aria-label", async () => {
    const longLabel = "Very Long Workspace Metric Label That Must Wrap Cleanly Without Truncation";
    const { rerender } = render(
      <ThemeProvider>
        <StatCard
          label={longLabel}
          value="1,200"
          sparkline={{ data: [10, 20, 15, 25], ariaLabel: "Request volume trend" }}
        />
      </ThemeProvider>,
    );

    const labelEl = screen.getByText(longLabel);
    expect(labelEl.className).not.toContain("truncate");
    expect(labelEl.className).not.toContain("line-clamp");
    expect(labelEl.className).toContain("whitespace-normal");
    expect(
      await screen.findByRole("img", { name: "Request volume trend" }, { timeout: 8000 }),
    ).toBeInTheDocument();

    rerender(
      <ThemeProvider>
        <StatCard label={longLabel} value="0" loading />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("stat-card-skeleton")).toBeInTheDocument();
  }, 15_000);

  it("moves RangeTabs selection with arrow keys and invokes onChange", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<RangeTabs value="24h" onChange={onChange} />);

    const tab24h = screen.getByRole("tab", { name: "24h" });
    tab24h.focus();
    await user.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenCalledWith("7d");

    tab24h.focus();
    await user.keyboard("{ArrowLeft}");
    expect(onChange).toHaveBeenLastCalledWith("30d");
  });

  it("renders EmptyState and invokes ErrorState retry callback", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(
      <div>
        <EmptyState title="Empty title" description="Empty description" />
        <ErrorState message="Request timed out" onRetry={onRetry} />
      </div>,
    );

    expect(screen.getByText("Empty title")).toBeInTheDocument();
    expect(screen.getByText("Request timed out")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("renders NotFoundPage with link back to dashboard", () => {
    render(
      <MemoryRouter>
        <NotFoundPage />
      </MemoryRouter>,
    );
    expect(screen.getByText("Page not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Dashboard" })).toHaveAttribute(
      "href",
      "/dashboard",
    );
  });
});
