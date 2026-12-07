import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  build: {
    chunkSizeWarningLimit: 3000,
    reportCompressedSize: false,
    sourcemap: false,
    minify: 'esbuild',
  },
  server: {
    port: 5173,
    host: true,          // Listen on all interfaces (0.0.0.0) — needed for *.local subdomains
    allowedHosts: 'all', // Allow any hostname (xevyte.local, opsiq.local, etc.)
    proxy: {
      '/api': {
        target: process.env.VITE_DEV_BACKEND_URL || process.env.VITE_API_URL || process.env.VITE_PROXY_TARGET || "http://localhost:8000",
        changeOrigin: true,
      },
    },
  },
})

