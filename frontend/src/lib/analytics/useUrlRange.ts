import { useSearchParams } from "react-router";
import { parseRange, type Range } from "@/lib/analytics/range";

/** Read and update `?range=24h|7d|30d` in URL search params consistently across analytics pages. */
export function useUrlRange(): [Range, (next: Range) => void] {
  const [searchParams, setSearchParams] = useSearchParams();
  const range = parseRange(searchParams.get("range"));

  function setRange(nextRange: Range) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("range", nextRange);
      return next;
    });
  }

  return [range, setRange];
}
