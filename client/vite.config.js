import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5000',
        configure(proxy) {
          proxy.on('error', (_error, _req, res) => {
            if (res && !res.headersSent && typeof res.writeHead === 'function') {
              res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
            }
            res?.end?.(JSON.stringify({ error: 'The Gatherly API is not reachable. Please try again in a moment.' }));
          });
        },
      },
    },
  },
})
