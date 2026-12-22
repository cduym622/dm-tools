/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { playerRelay } from "./server/vitePlugin.ts";

export default defineConfig({
  plugins: [react(), playerRelay()],
  // Listen on the network so Player Devices on the same Wi-Fi can join (docs/adr/0002).
  server: { host: true },
  preview: { host: true, port: 5173 },
  build: {
    rollupOptions: {
      input: {
        dm: resolve(import.meta.dirname, "index.html"),
        table: resolve(import.meta.dirname, "table.html"),
        player: resolve(import.meta.dirname, "player.html"),
      },
    },
  },
  test: {
    environment: "node",
  },
});
