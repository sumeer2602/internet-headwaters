import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Dev server: forwards /api to a running backend (HEADWATERS_API, default the local one).
  server: { proxy: { "/api": process.env.HEADWATERS_API ?? "http://127.0.0.1:8100" } },
  build: { chunkSizeWarningLimit: 1500 },
  test: {
    environment: "jsdom",
    include: ["tests/unit/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/setup.ts"],
  },
});
