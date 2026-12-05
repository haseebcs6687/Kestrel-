import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config.ts";

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      include: ["src/live/**/*.live.test.ts"],
      environment: "jsdom",
      environmentOptions: {
        jsdom: {
          url: process.env.KESTREL_LIVE_BASE_URL || "http://127.0.0.1:5173",
        },
      },
      globals: false,
      testTimeout: 30_000,
    },
  }),
);
