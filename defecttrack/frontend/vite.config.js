import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// The backend address comes from frontend/.env.local (API_URL=...), default http://127.0.0.1:8000.
// 127.0.0.1 rather than "localhost" avoids Node resolving localhost to IPv6 (::1) on Windows.
export default defineConfig(({ mode }) => {
  const api = loadEnv(mode, process.cwd(), "").API_URL || "http://127.0.0.1:8000";
  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: { "/api": api, "/uploads": api },
    },
  };
});
