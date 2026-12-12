import "dotenv/config";
import { defineConfig } from "vitest/config";
import path from "node:path";

// Integration tests hit a real PostgreSQL database (TEST_DATABASE_URL), never the dev DB.
const testUrl =
  process.env.TEST_DATABASE_URL ??
  "postgresql://postgres:postgres@localhost:5432/mailbox_orders_test?schema=public";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["tests/integration/**/*.test.ts"],
    environment: "node",
    globalSetup: ["tests/integration/global-setup.ts"],
    fileParallelism: false,
    testTimeout: 30000,
    env: {
      NODE_ENV: "test",
      DATABASE_URL: testUrl,
      TEST_DATABASE_URL: testUrl,
      SESSION_SECRET: "integration-test-secret-integration-test-secret",
    },
  },
});
