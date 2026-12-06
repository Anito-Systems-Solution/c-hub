// The web app's build (M0-07b): React, bundled into dist/public with hashed asset names the server caches for a year.
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  build: { outDir: "dist/public", emptyOutDir: true },
});
