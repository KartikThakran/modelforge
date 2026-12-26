import { defineConfig } from "vite";
import tailwind from "@tailwindcss/vite";
export default defineConfig({
  plugins: [tailwind()],
  server: {
    proxy: {
      "/api": "http://localhost:3080",
      "/docs": "http://localhost:3080",
      "/openapi.json": "http://localhost:3080",
    },
  },
});
