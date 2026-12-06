import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@photobooth/template-schema": path.resolve(__dirname, "../template-schema/src/index.ts"),
    },
  },
});
