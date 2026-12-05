import { useRef, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";

export type EventStatusFilter = "all" | "success" | "error";

const STATUS_OPTIONS: Array<{ value: EventStatusFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "success", label: "Success" },
  { value: "error", label: "Failed" },
];

interface EventStatusTabsProps {
  value: EventStatusFilter;
  onChange: (next: EventStatusFilter) => void;
}

export function EventStatusTabs({ value, onChange }: EventStatusTabsProps) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  function selectAt(index: number) {
    const item = STATUS_OPTIONS[index];
    if (!item) return;
    refs.current[index]?.focus();
    onChange(item.value);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      selectAt((index + 1) % STATUS_OPTIONS.length);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      selectAt((index - 1 + STATUS_OPTIONS.length) % STATUS_OPTIONS.length);
    } else if (event.key === "Home") {
      event.preventDefault();
      selectAt(0);
    } else if (event.key === "End") {
      event.preventDefault();
      selectAt(STATUS_OPTIONS.length - 1);
    }
  }

  return (
    <div
      role="tablist"
      aria-label="Filter recent requests by status"
      className="inline-flex rounded-md border border-border bg-muted p-0.5"
    >
      {STATUS_OPTIONS.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(e) => handleKeyDown(e, index)}
            className={cn(
              "rounded-sm px-2.5 py-1 text-xs font-medium transition-colors",
              selected
                ? "bg-card text-heading shadow-xs"
                : "text-muted-foreground hover:text-heading",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
