import { useRef, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";

export type RangeOption = "24h" | "7d" | "30d";

const DEFAULT_OPTIONS: RangeOption[] = ["24h", "7d", "30d"];

interface RangeTabsProps {
  value: RangeOption;
  onChange: (value: RangeOption) => void;
  options?: RangeOption[];
  ariaLabel?: string;
}

export function RangeTabs({
  value,
  onChange,
  options = DEFAULT_OPTIONS,
  ariaLabel = "Time range",
}: RangeTabsProps) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function focusAndSelect(index: number) {
    const option = options[index];
    if (!option) return;
    tabRefs.current[index]?.focus();
    onChange(option);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (options.length === 0) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      focusAndSelect((index + 1) % options.length);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      focusAndSelect((index - 1 + options.length) % options.length);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusAndSelect(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusAndSelect(options.length - 1);
    }
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex rounded-md border border-border bg-muted p-0.5"
    >
      {options.map((option, index) => {
        const selected = option === value;
        return (
          <button
            key={option}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option)}
            onKeyDown={(e) => handleKeyDown(e, index)}
            className={cn(
              "rounded-sm px-2.5 py-1 text-xs font-medium transition-colors",
              selected
                ? "bg-card text-heading shadow-xs"
                : "text-muted-foreground hover:text-heading",
            )}
          >
            {option}
          </button>
        );
      })}
    </div>
  );
}
