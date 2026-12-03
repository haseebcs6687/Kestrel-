import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import viteConfig from "../../vite.config.ts";

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function parseTokenBlock(css: string, selectorRegex: RegExp): Record<string, string> {
  const match = css.match(selectorRegex);
  if (!match?.[1]) {
    throw new Error(`Token block not found for ${selectorRegex}`);
  }
  const tokens: Record<string, string> = {};
  for (const line of match[1].split("\n")) {
    const varMatch = line.match(/(--[a-z0-9-]+)\s*:\s*([^;]+);/i);
    if (varMatch?.[1] && varMatch[2]) {
      tokens[varMatch[1]] = varMatch[2].trim();
    }
  }
  return tokens;
}

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath));
    } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

describe("Design tokens, WCAG contrast, hex guard, and Vite proxy config", () => {
  const srcRoot = path.resolve(import.meta.dirname, "..");

  it("contains zero hard-coded hex colors under src/ outside tokens.css and test files", () => {
    const files = collectSourceFiles(srcRoot);
    const hexPattern = /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;
    const violations: string[] = [];

    for (const file of files) {
      const normalized = file.replace(/\\/g, "/");
      if (normalized.endsWith("/styles/tokens.css") || /\.test\.(ts|tsx)$/.test(normalized)) {
        continue;
      }
      const content = fs.readFileSync(file, "utf8");
      const matches = content.match(hexPattern);
      if (matches) {
        violations.push(`${path.relative(srcRoot, file)}: ${matches.join(", ")}`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("passes WCAG AA contrast ratios in both light and dark themes", () => {
    const tokensCss = fs.readFileSync(path.join(srcRoot, "styles", "tokens.css"), "utf8");
    const light = parseTokenBlock(tokensCss, /:root\s*\{([\s\S]*?)\}/);
    const dark = parseTokenBlock(tokensCss, /\.dark\s*\{([\s\S]*?)\}/);

    for (const [themeName, tokens] of [
      ["light", light],
      ["dark", dark],
    ] as const) {
      const req = (key: string): string => {
        const val = tokens[key];
        if (!val || !val.startsWith("#")) {
          throw new Error(`Expected hex token ${key} in ${themeName}, got ${val}`);
        }
        return val;
      };

      expect(contrastRatio(req("--foreground"), req("--background"))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(req("--card-foreground"), req("--card"))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(req("--muted-foreground"), req("--card"))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(req("--primary-foreground"), req("--primary"))).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrastRatio(req("--success-fg"), req("--success-bg"))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(req("--danger-fg"), req("--danger-bg"))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(req("--warning-fg"), req("--warning-bg"))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(req("--ring"), req("--background"))).toBeGreaterThanOrEqual(3.0);
    }
  });

  it("configures Vite dev server and /api proxy to backend port 8000", () => {
    const resolved = viteConfig as {
      server?: {
        host?: string;
        port?: number;
        strictPort?: boolean;
        proxy?: Record<string, { target?: string; changeOrigin?: boolean }>;
      };
    };
    expect(resolved.server?.host).toBe("127.0.0.1");
    expect(resolved.server?.port).toBe(5173);
    expect(resolved.server?.strictPort).toBe(true);
    expect(resolved.server?.proxy?.["/api"]?.target).toBe("http://127.0.0.1:8000");
  });
});
