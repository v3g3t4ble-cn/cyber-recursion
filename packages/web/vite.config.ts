import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const target = process.env.OPENCODE_WEB_SERVER || "http://127.0.0.1:4096"

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: { manualChunks: { react: ["react", "react-dom", "react-dom/client"] } },
    },
  },
  server: {
    host: "127.0.0.1",
    proxy: {
      "/api/": { target, changeOrigin: true },
      "/auth/": { target, changeOrigin: true },
    },
  },
})
