import { defineConfig } from "vitest/config";
import path from "node:path";

// Integration tests hit a real PostgreSQL database (TEST_DATABASE_URL).
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    include: ["tests/integration/**/*.test.ts"],
    environment: "node",
    globalSetup: ["tests/integration/global-setup.ts"],
    fileParallelism: false,
    testTimeout: 30000,
  },
});
